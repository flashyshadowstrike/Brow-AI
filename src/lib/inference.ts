import { pipeline } from "@huggingface/transformers";

type LocalGenerator = (prompt: string, options?: Record<string, unknown>) => Promise<unknown>;
let activePipeline: LocalGenerator | null = null;
let activeModelId: string | null = null;
let loadingPromise: Promise<LocalGenerator> | null = null;

export type LoadProgress = { status?: string; progress?: number; file?: string };

export async function loadLocalModel(
  modelId: string,
  onProgress?: (progress: LoadProgress) => void,
): Promise<void> {
  if (activePipeline && activeModelId === modelId) return;
  if (loadingPromise) await loadingPromise;
  activePipeline = null;
  activeModelId = null;

  loadingPromise = pipeline("text-generation", modelId, {
    device: "webgpu",
    dtype: "q4",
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
  prompt: string,
  options: { max_new_tokens?: number; temperature?: number } = {},
): Promise<string> {
  if (!activePipeline) throw new Error("Load a local model first.");
  const output = await activePipeline(prompt, {
    max_new_tokens: options.max_new_tokens ?? 350,
    temperature: options.temperature ?? 0.85,
    do_sample: true,
    return_full_text: false,
  });
  const first = Array.isArray(output) ? output[0] : output;
  if (!first || typeof first !== "object" || !("generated_text" in first)) return "";
  return String((first as { generated_text?: unknown }).generated_text ?? "").trim();
}

export function unloadLocalModel(): void {
  activePipeline = null;
  activeModelId = null;
}

export function getActiveModelId(): string | null {
  return activeModelId;
}