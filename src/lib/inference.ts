import { pipeline } from "@huggingface/transformers";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
type LocalGenerator = (input: string | ChatMessage[], options?: Record<string, unknown>) => Promise<unknown>;
let activePipeline: LocalGenerator | null = null;
let activeModelId: string | null = null;
let loadingPromise: Promise<LocalGenerator> | null = null;

export type LoadProgress = { status?: string; progress?: number; file?: string };
export type RuntimeInfo = { device: "webgpu" | "wasm"; dtype: "q4" | "q8" };

export function getRuntimeInfo(): RuntimeInfo {
  const hasWebGPU = typeof navigator !== "undefined" && "gpu" in navigator;
  return hasWebGPU ? { device: "webgpu", dtype: "q4" } : { device: "wasm", dtype: "q8" };
}

export async function loadLocalModel(
  modelId: string,
  onProgress?: (progress: LoadProgress) => void,
): Promise<void> {
  if (activePipeline && activeModelId === modelId) return;
  if (loadingPromise) await loadingPromise;
  if (activePipeline && activeModelId === modelId) return;

  activePipeline = null;
  activeModelId = null;
  const runtime = getRuntimeInfo();
  onProgress?.({ status: runtime.device === "webgpu" ? "Preparing WebGPU…" : "WebGPU unavailable; preparing CPU/WASM…" });

  loadingPromise = pipeline("text-generation", modelId, {
    device: runtime.device,
    dtype: runtime.dtype,
    progress_callback: (event: LoadProgress) => onProgress?.(event),
  }) as unknown as Promise<LocalGenerator>;

  try {
    activePipeline = await loadingPromise;
    activeModelId = modelId;
  } finally {
    loadingPromise = null;
  }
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
}

export function getActiveModelId(): string | null {
  return activeModelId;
}
