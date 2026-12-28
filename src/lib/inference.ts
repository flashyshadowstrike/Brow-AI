import { pipeline, type TextGenerationPipeline } from "@huggingface/transformers";

let activePipeline: TextGenerationPipeline | null = null;
let activeModelId: string | null = null;
let loadingPromise: Promise<TextGenerationPipeline> | null = null;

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
  }) as Promise<TextGenerationPipeline>;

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
  return String(first?.generated_text ?? "").trim();
}

export function unloadLocalModel(): void {
  activePipeline = null;
  activeModelId = null;
}

export function getActiveModelId(): string | null {
  return activeModelId;
}