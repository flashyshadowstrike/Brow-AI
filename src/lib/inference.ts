import { pipeline } from "@huggingface/transformers";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
type LocalGenerator = (input: string | ChatMessage[], options?: Record<string, unknown>) => Promise<unknown>;

export type RuntimeKind = "webgpu" | "wasm";
export type RuntimePreference = "auto" | RuntimeKind;
export type LoadProgress = { status?: string; progress?: number; file?: string };
export type RuntimeInfo = {
  device: RuntimeKind;
  dtype: "q4" | "q8";
  label: string;
  fallbackUsed: boolean;
};

type RuntimeAdapter = {
  kind: RuntimeKind;
  label: string;
  dtype: "q4" | "q8";
  available: () => boolean;
};

const adapters: Record<RuntimeKind, RuntimeAdapter> = {
  webgpu: {
    kind: "webgpu",
    label: "WebGPU · GPU acceleration",
    dtype: "q4",
    available: () => typeof navigator !== "undefined" && "gpu" in navigator,
  },
  wasm: {
    kind: "wasm",
    label: "WASM · CPU fallback",
    dtype: "q8",
    available: () => typeof WebAssembly !== "undefined",
  },
};

let activePipeline: LocalGenerator | null = null;
let activeModelId: string | null = null;
let activeRuntime: RuntimeInfo | null = null;
let loadingPromise: Promise<RuntimeInfo> | null = null;

export function getAvailableRuntimes(): RuntimeKind[] {
  return (Object.keys(adapters) as RuntimeKind[]).filter((kind) => adapters[kind].available());
}

export function getRuntimeInfo(): RuntimeInfo | null {
  return activeRuntime;
}

export function getActiveModelId(): string | null {
  return activeModelId;
}

export function getActiveRuntime(): RuntimeInfo | null {
  return activeRuntime;
}

async function createPipeline(
  modelId: string,
  adapter: RuntimeAdapter,
  onProgress?: (progress: LoadProgress) => void,
): Promise<LocalGenerator> {
  onProgress?.({ status: `Starting ${adapter.label}…` });
  const result = await pipeline("text-generation", modelId, {
    device: adapter.kind,
    dtype: adapter.dtype,
    progress_callback: (event: LoadProgress) => onProgress?.(event),
  });
  return result as unknown as LocalGenerator;
}

/**
 * Load a Transformers.js checkpoint using the selected local backend.
 * Auto prefers WebGPU and falls back to WASM if GPU initialization/model
 * execution setup fails. Both paths stay entirely in this browser.
 */
export async function loadLocalModel(
  modelId: string,
  onProgress?: (progress: LoadProgress) => void,
  preference: RuntimePreference = "auto",
): Promise<RuntimeInfo> {
  if (activePipeline && activeModelId === modelId) {
    if (preference === "auto" || activeRuntime?.device === preference) return activeRuntime!;
    unloadLocalModel();
  }
  if (loadingPromise) {
    await loadingPromise;
    if (activePipeline && activeModelId === modelId) return activeRuntime!;
  }

  activePipeline = null;
  activeModelId = null;
  activeRuntime = null;

  const order: RuntimeKind[] = preference === "auto"
    ? (adapters.webgpu.available() ? ["webgpu", "wasm"] : ["wasm"])
    : [preference];

  const failures: string[] = [];
  for (const kind of order) {
    const adapter = adapters[kind];
    if (!adapter.available()) {
      failures.push(`${adapter.label} is unavailable in this browser.`);
      continue;
    }
    const task = createPipeline(modelId, adapter, onProgress).then((generator) => {
      activePipeline = generator;
      activeModelId = modelId;
      activeRuntime = {
        device: kind,
        dtype: adapter.dtype,
        label: adapter.label,
        fallbackUsed: preference === "auto" && kind === "wasm" && adapters.webgpu.available(),
      };
      return activeRuntime;
    });
    loadingPromise = task;
    try {
      return await task;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      failures.push(`${adapter.label}: ${reason}`);
      activePipeline = null;
      activeModelId = null;
      activeRuntime = null;
      if (preference !== "auto") break;
      onProgress?.({ status: `${adapter.label} failed; trying the next local runtime…` });
    } finally {
      loadingPromise = null;
    }
  }
  throw new Error(failures.join("\n") || "No compatible local inference runtime is available.");
}

export async function generateLocalText(
  messages: ChatMessage[],
  options: { max_new_tokens?: number; temperature?: number } = {},
): Promise<string> {
  if (!activePipeline) throw new Error("Load a local model first.");
  const output = await activePipeline(messages, {
    max_new_tokens: options.max_new_tokens ?? 350,
    temperature: options.temperature ?? 0.85,
    do_sample: true,
    return_full_text: false,
  });

  const first = Array.isArray(output) ? output[0] : output;
  if (!first || typeof first !== "object" || !("generated_text" in first)) {
    throw new Error("The model returned an unexpected response format.");
  }
  const generated = (first as { generated_text?: unknown }).generated_text;
  if (typeof generated === "string") return generated.trim();
  if (Array.isArray(generated)) {
    const last = generated[generated.length - 1];
    if (last && typeof last === "object" && "content" in last) {
      return String((last as { content: unknown }).content ?? "").trim();
    }
  }
  throw new Error("The model did not return any generated text.");
}

export function unloadLocalModel(): void {
  activePipeline = null;
  activeModelId = null;
  activeRuntime = null;
}

