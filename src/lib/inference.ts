import wllamaWasmUrl from "@wllama/wllama/esm/wasm/wllama.wasm?url";
type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
type MLCGenerator = {
  chat: {
    completions: {
      create: (options: {
        messages: ChatMessage[];
        max_tokens: number;
        temperature: number;
      }) => Promise<{ choices?: Array<{ message?: { content?: string | null } }> }>;
    };
  };
};
type TransformerWorkerResponse =
  | { id: number; type: "progress"; progress: LoadProgress }
  | { id: number; type: "result"; result?: unknown }
  | { id: number; type: "error"; error: string };
type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: LoadProgress) => void;
};

export type RuntimeKind = "webgpu" | "wasm" | "mlc" | "gguf";
export type RuntimePreference = "auto" | "webgpu" | "wasm" | "mlc";
export type LoadProgress = { status?: string; progress?: number; file?: string };
export type RuntimeInfo = {
  device: RuntimeKind;
  dtype: "q4" | "q8" | "gguf";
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
    label: "Transformers.js · WebGPU · Worker",
    dtype: "q4",
    available: () => typeof navigator !== "undefined" && "gpu" in navigator,
  },
  wasm: {
    kind: "wasm",
    label: "Transformers.js · WASM CPU · Worker",
    dtype: "q8",
    available: () => typeof WebAssembly !== "undefined",
  },
};

let activeMLCEngine: MLCGenerator | null = null;
type GGUFEngine = { loadModelFromUrl: (url: string, options?: { progressCallback?: (p: { loaded: number; total: number }) => void }) => Promise<void>; createChatCompletion: (o: { messages: ChatMessage[]; max_tokens: number; temperature: number; stream?: false }) => Promise<{ choices?: Array<{ message?: { content?: string | null } }> }>; exit: () => Promise<void> };
let activeGGUFEngine: GGUFEngine | null = null;
let activeTransformerWorker: Worker | null = null;
let activeMLCWorker: Worker | null = null;
let activeModelId: string | null = null;
let activeRuntime: RuntimeInfo | null = null;
let loadingPromise: Promise<RuntimeInfo> | null = null;
let requestCounter = 0;
const pendingRequests = new Map<number, PendingRequest>();

export function getAvailableRuntimes(): RuntimeKind[] {
  const available: RuntimeKind[] = (Object.keys(adapters) as Array<"webgpu" | "wasm">)
    .filter((kind) => adapters[kind].available());
  if (typeof navigator !== "undefined" && "gpu" in navigator) available.unshift("mlc");
  return available;
}

export function getRuntimeInfo(): RuntimeInfo | null { return activeRuntime; }
export function getActiveModelId(): string | null { return activeModelId; }
export function getActiveRuntime(): RuntimeInfo | null { return activeRuntime; }

function createTransformerWorker(): Worker {
  const worker = new Worker(new URL("./transformers.worker.ts", import.meta.url), {
    type: "module",
    name: "brow-transformers-inference",
  });
  worker.onmessage = (event: MessageEvent<TransformerWorkerResponse>) => {
    const message = event.data;
    const pending = pendingRequests.get(message.id);
    if (!pending) return;
    if (message.type === "progress") {
      pending.onProgress?.(message.progress);
      return;
    }
    pendingRequests.delete(message.id);
    if (message.type === "error") pending.reject(new Error(message.error));
    else pending.resolve(message.result);
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || "The local inference worker stopped unexpectedly.");
    for (const pending of pendingRequests.values()) pending.reject(error);
    pendingRequests.clear();
    if (activeTransformerWorker === worker) {
      activeTransformerWorker = null;
      activeModelId = null;
      activeRuntime = null;
    }
    worker.terminate();
  };
  return worker;
}

function transformerRequest(
  worker: Worker,
  type: "load" | "generate",
  payload: Record<string, unknown>,
  onProgress?: (progress: LoadProgress) => void,
): Promise<unknown> {
  const id = ++requestCounter;
  return new Promise((resolve, reject) => {
    pendingRequests.set(id, { resolve, reject, onProgress });
    worker.postMessage({ id, type, ...payload });
  });
}

async function createTransformerRuntime(
  modelId: string,
  adapter: RuntimeAdapter,
  onProgress?: (progress: LoadProgress) => void,
): Promise<RuntimeInfo> {
  onProgress?.({ status: "Starting " + adapter.label + "…" });
  const worker = createTransformerWorker();
  activeTransformerWorker = worker;
  try {
    await transformerRequest(worker, "load", {
      modelId,
      device: adapter.kind,
      dtype: adapter.dtype,
    }, onProgress);
    activeModelId = modelId;
    activeRuntime = { device: adapter.kind, dtype: adapter.dtype, label: adapter.label, fallbackUsed: false };
    return activeRuntime;
  } catch (error) {
    worker.terminate();
    if (activeTransformerWorker === worker) activeTransformerWorker = null;
    throw error;
  }
}

async function createMLCRuntime(
  modelId: string,
  onProgress?: (progress: LoadProgress) => void,
): Promise<RuntimeInfo> {
  if (typeof navigator === "undefined" || !("gpu" in navigator)) {
    throw new Error("MLC WebLLM requires WebGPU. Select Transformers WASM for a CPU fallback.");
  }
  onProgress?.({ status: "Starting MLC WebLLM worker · WebGPU…" });
  const { CreateWebWorkerMLCEngine } = await import("@mlc-ai/web-llm");
  const worker = new Worker(new URL("./mlc.worker.ts", import.meta.url), {
    type: "module",
    name: "brow-mlc-inference",
  });
  try {
    const engine = await CreateWebWorkerMLCEngine(worker, modelId, {
      initProgressCallback: (report: { text?: string; progress?: number }) => {
        const progress = typeof report.progress === "number"
          ? Math.round(report.progress <= 1 ? report.progress * 100 : report.progress)
          : undefined;
        onProgress?.({ status: report.text ?? "Downloading and compiling MLC model…", progress });
      },
    });
    activeMLCWorker = worker;
    activeMLCEngine = engine as unknown as MLCGenerator;
    activeModelId = modelId;
    activeRuntime = { device: "mlc", dtype: "q4", label: "MLC WebLLM · WebGPU · Worker", fallbackUsed: false };
    return activeRuntime;
  } catch (error) {
    worker.terminate();
    throw error;
  }
}

/** Both inference engines run in dedicated workers, keeping heavy work off the UI thread. */
export async function loadGGUFModelFromUrl(url: string, displayName: string, onProgress?: (progress: LoadProgress) => void): Promise<RuntimeInfo> {
  const cleanUrl = url.trim();
  if (!/^https:\/\//i.test(cleanUrl) || !/\.gguf(?:[?#].*)?$/i.test(cleanUrl)) throw new Error("Enter a direct HTTPS URL ending in .gguf.");
  unloadLocalModel();
  onProgress?.({ status: "Starting local GGUF runtime…" });
  const { Wllama } = await import("@wllama/wllama");
  const engine = new Wllama({ default: wllamaWasmUrl }) as unknown as GGUFEngine;
  try {
    await engine.loadModelFromUrl(cleanUrl, { progressCallback: ({ loaded, total }) => onProgress?.({ status: "Downloading model directly to this browser…", progress: total > 0 ? Math.round(loaded / total * 100) : undefined }) });
    activeGGUFEngine = engine;
    activeModelId = displayName || cleanUrl;
    activeRuntime = { device: "gguf", dtype: "gguf", label: "llama.cpp · GGUF · local WebGPU/WASM", fallbackUsed: false };
    return activeRuntime;
  } catch (error) { await engine.exit().catch(() => {}); throw error; }
}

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
  if (preference === "mlc") {
    const task = createMLCRuntime(modelId, onProgress);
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
      failures.push(adapter.label + " is unavailable in this browser.");
      continue;
    }
    const task = createTransformerRuntime(modelId, adapter, onProgress).then((runtime) => {
      if (preference === "auto" && kind === "wasm" && adapters.webgpu.available()) {
        activeRuntime = { ...runtime, fallbackUsed: true };
      }
      return activeRuntime!;
    });
    loadingPromise = task;
    try {
      return await task;
    } catch (error) {
      failures.push(adapter.label + ": " + (error instanceof Error ? error.message : String(error)));
      activeModelId = null;
      activeRuntime = null;
      if (preference !== "auto") break;
      onProgress?.({ status: adapter.label + " failed; trying the next local runtime…" });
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
  if (activeGGUFEngine) {
    const output = await activeGGUFEngine.createChatCompletion({ messages, max_tokens: options.max_new_tokens ?? 350, temperature: options.temperature ?? 0.85, stream: false });
    const content = output.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new Error("The GGUF model returned an empty response.");
    return content.trim();
  }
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
  if (!activeTransformerWorker || !activeModelId) throw new Error("Load a local model first.");
  const output = await transformerRequest(activeTransformerWorker, "generate", {
    messages,
    options: { max_new_tokens: options.max_new_tokens ?? 350, temperature: options.temperature ?? 0.85 },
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
  if (activeGGUFEngine) void activeGGUFEngine.exit().catch(() => {});
  activeGGUFEngine = null;
  activeMLCWorker?.terminate();
  activeTransformerWorker?.terminate();
  activeMLCWorker = null;
  activeTransformerWorker = null;
  activeMLCEngine = null;
  activeModelId = null;
  activeRuntime = null;
  for (const pending of pendingRequests.values()) {
    pending.reject(new Error("The model was unloaded before the operation finished."));
  }
  pendingRequests.clear();
}
