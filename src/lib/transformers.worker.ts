import { pipeline } from "@huggingface/transformers";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
type RequestMessage = {
  id: number;
  type: "load" | "generate";
  modelId?: string;
  device?: "webgpu" | "wasm";
  dtype?: "q4" | "q8";
  messages?: ChatMessage[];
  options?: { max_new_tokens?: number; temperature?: number };
};
type ProgressMessage = { status?: string; progress?: number; file?: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<RequestMessage>) => void) | null;
  postMessage: (message: unknown) => void;
};
type Generator = (input: ChatMessage[], options?: Record<string, unknown>) => Promise<unknown>;
let generator: Generator | null = null;
let loadedModel: string | null = null;
let busy = false;

function send(id: number, type: "progress" | "result" | "error", value: unknown): void {
  if (type === "progress") scope.postMessage({ id, type, progress: value });
  else if (type === "error") scope.postMessage({ id, type, error: String(value) });
  else scope.postMessage({ id, type, result: value });
}

scope.onmessage = async (event) => {
  const request = event.data;
  if (!request || typeof request.id !== "number") return;
  if (busy) {
    send(request.id, "error", "The inference worker is busy. Please wait for the current operation.");
    return;
  }
  busy = true;
  try {
    if (request.type === "load") {
      if (!request.modelId || !request.device || !request.dtype) throw new Error("Model load request is incomplete.");
      generator = null;
      loadedModel = null;
      send(request.id, "progress", { status: "Initializing Transformers.js " + request.device.toUpperCase() + " worker…" });
      const result = await pipeline("text-generation", request.modelId, {
        device: request.device,
        dtype: request.dtype,
        progress_callback: (progress: ProgressMessage) => send(request.id, "progress", progress),
      });
      generator = result as unknown as Generator;
      loadedModel = request.modelId;
      send(request.id, "result", { modelId: loadedModel });
    } else if (request.type === "generate") {
      if (!generator || !loadedModel) throw new Error("Load a Transformers.js model first.");
      if (!request.messages?.length) throw new Error("Generation needs at least one message.");
      const output = await generator(request.messages, {
        max_new_tokens: request.options?.max_new_tokens ?? 350,
        temperature: request.options?.temperature ?? 0.85,
        do_sample: true,
        return_full_text: false,
      });
      send(request.id, "result", output);
    }
  } catch (error) {
    send(request.id, "error", error instanceof Error ? error.message : String(error));
  } finally {
    busy = false;
  }
};
