import { pipeline } from "@huggingface/transformers";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
type LocalGenerator = (input: string | ChatMessage[], options?: Record<string, unknown>) => Promise<unknown>;
type MLCGenerator = {
  chat: { completions: { create: (options: {
    messages: ChatMessage[];
    max_tokens: number;
    temperature: number;
  }) => Promise<{ choices?: Array<{ message?: { content?: string | null } }> }> } };
  unload?: () => Promise<void> | void;
};

export type RuntimeKind = "webgpu" | "wasm" | "mlc";
export type RuntimePreference = "auto" | RuntimeKind;
export type LoadProgress = { status?: string; progress?: number; file?: string };
export type RuntimeInfo = {
  device: RuntimeKind;
  dtype: "q4" | "q8";
  label: string;
  fallbackUsed: boolean;
};

type RuntimeAdapter = {
  kind: "webgpu" | "wasm";
  label: string;
  dtype: "q4" | "q8";
  available: () => boolean;
};

const adapters: Record<"webgpu" | "wasm", RuntimeAdapter> = {
  webgpu: {
    kind: "webgpu",
    label: "Transformers.js · WebGPU",
    dtype: "q4",
    available: () => typeof navigator !== "undefined" && "gpu" in navigator,
  },
  wasm: {
    kind: "wasm",
    label: "Transformers.js · WASM CPU",
    dtype: "q8",
    available: () => typeof WebAssembly !== "undefined",
  },
};

let activePipeline: LocalGenerator | null = null;
let activeMLCEngine: MLCGenerator | null = null;
let activeModelId: string | null = null;
let activeRuntime: RuntimeInfo | null = null;
let loadingPromise: Promise<RuntimeInfo> | null = null;

export function getAvailableRuntimes(): RuntimeKind[] {
  const available: RuntimeKind[] = (Object.keys(adapters) as Array<"webgpu" | "wasm">)
    .filter((kind) => adapters[kind].available());
  if (typeof navigator !== "undefined" && "gpu" in navigator) available.unshift("mlc");
  return available;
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

async function createTransformersPipeline(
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

async function createMLCEngine(
  modelId: string,
  onProgress?: (progress: LoadProgress) => void,
): Promise<MLCGenerator> {
  if (typeof navigator === "undefined" || !("gpu" in navigator)) {
    throw new Error("MLC WebLLM requires WebGPU. Select Transformers WASM for a CPU fallback.");
  }
  onProgress?.({ status: "Starting MLC WebLLM · WebGPU…" });
  const { CreateMLCEngine } = await import("@mlc-ai/web-llm");
  const engine = await CreateMLCEngine(modelId, {
    initProgressCallback: (report: { text?: string; progress?: number }) => {
      const progress = typeof report.progress === "number"
        ? Math.round(report.progress <= 1 ? report.progress * 100 : report.progress)
        : undefined;
      onProgress?.({ status: report.text ?? "Downloading and compiling MLC model…", progress });
    },
  });
  return engine as unknown as MLCGenerator;
}

/**
 * Loads one local model through either MLC WebLLM or Transformers.js.
 * Auto is for Transformers checkpoints: WebGPU first, then WASM fallback.
 * MLC checkpoints use their own MLC-compiled model IDs and WebGPU engine.
 */
export async function loadLocalModel(
  modelId: string,
  onProgress?: (progress: LoadProgress) => void,
  preference: RuntimePreference = "auto",
): Promise<RuntimeInfo> {
  if (activeModelId === modelId && activeRuntime) {
    if (preference === "auto" || activeRuntime.device === preference) return activeRuntime;
    unloadLocalModel();
  }
  if (loadingPromise) {
    await loadingPromise;
    if (activeModelId === modelId && activeRuntime) return activeRuntime;
  }

  unloadLocalModel();
  const loadMLC = async (): Promise<RuntimeInfo> => {
    const engine = await createMLCEngine(modelId, onProgress);
    activeMLCEngine = engine;
    activeModelId = modelId;
    activeRuntime = { device: "mlc", dtype: "q4", label: "MLC WebLLM · WebGPU", fallbackUsed: false };
    return activeRuntime;
  };

  if (preference === "mlc") {
    const task = loadMLC();
    loadingPromise = task;
    try { return await task; } finally { loadingPromise = null; }
  }

  const order: Array<"webgpu" | "wasm"> = preference === "auto"
    ? (adapters.webgpu.available() ? ["webgpu", "wasm"] : ["wasm"])
    : [preference];

  const failures: string[] = [];
  for (const kind of order) {
    const adapter = adapters[kind];
    if (!adapter.available()) {
      failures.push(`${adapter.label} is unavailable in this browser.`);
      continue;
    }
    const task = createTransformersPipeline(modelId, adapter, onProgress).then((generator) => {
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
  if (activeMLCEngine) {
    const output = await activeMLCEngine.chat.completions.create({
      messages,
      max_tokens: options.max_new_tokens ?? 350,
      temperature: options.temperature ?? 0.85,
    });
    const content = output.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("The MLC model returned an empty or unexpected response.");
    }
    return content.trim();
  }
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
  const oldEngine = activeMLCEngine;
  activeMLCEngine = null;
  activePipeline = null;
  activeModelId = null;
  activeRuntime = null;
  if (oldEngine?.unload) void oldEngine.unload();
}
