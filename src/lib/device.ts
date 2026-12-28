export type DeviceProfile = {
  deviceClass: "mobile" | "desktop";
  memoryGb: number | null;
  memoryBudgetGb: number;
  cores: number | null;
  webGpu: boolean;
  adapterMaxBufferGb: number | null;
  tier: "constrained" | "balanced" | "capable";
  explanation: string;
};

const round = (value: number) => Math.round(value * 10) / 10;

/**
 * Browser APIs intentionally expose only rough hardware hints. This is a
 * conservative application budget, not a reading of free physical RAM.
 */
export async function getDeviceProfile(): Promise<DeviceProfile> {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);
  const reportedMemory = typeof nav.deviceMemory === "number" ? nav.deviceMemory : null;
  const cores = typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : null;
  let webGpu = false;
  let adapterMaxBufferGb: number | null = null;

  if (typeof navigator !== "undefined" && "gpu" in navigator) {
    try {
      const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<{ limits?: { maxBufferSize?: number } } | null> } }).gpu;
      const adapter = await gpu?.requestAdapter();
      if (adapter) {
        webGpu = true;
        const bytes = adapter.limits?.maxBufferSize;
        if (typeof bytes === "number") adapterMaxBufferGb = round(bytes / (1024 ** 3));
      }
    } catch {
      webGpu = false;
    }
  }

  // deviceMemory is rounded and may be absent. Use conservative fallbacks.
  const assumedMemory = reportedMemory ?? (mobile ? 3 : 8);
  const fraction = mobile ? 0.18 : 0.28;
  const ceiling = mobile ? 1.5 : 4;
  const floor = mobile ? 0.35 : 0.65;
  let budget = Math.min(ceiling, Math.max(floor, assumedMemory * fraction));
  if (!webGpu) budget = Math.min(budget, mobile ? 0.65 : 1.5);
  if (cores !== null && cores <= 4) budget = Math.min(budget, mobile ? 0.55 : 1.1);

  const tier = budget < 0.8 ? "constrained" : budget < 1.8 ? "balanced" : "capable";
  const explanation = reportedMemory === null
    ? "This browser hides its device-memory estimate. Brow AI is using a conservative device-class fallback."
    : "Based on the browser's coarse device-memory hint, processor concurrency, and WebGPU availability. The adapter buffer limit is not total VRAM.";
  return {
    deviceClass: mobile ? "mobile" : "desktop",
    memoryGb: reportedMemory,
    memoryBudgetGb: round(budget),
    cores,
    webGpu,
    adapterMaxBufferGb,
    tier,
    explanation,
  };
}

/** Approximate peak RAM/VRAM pressure for a quantized ONNX model plus runtime. */
export function estimateModelMemory(params: string): number {
  const match = params.match(/([0-9.]+)\s*(B|M)/i);
  if (!match) return Number.POSITIVE_INFINITY;
  const billions = Number(match[1]) / (match[2].toUpperCase() === "M" ? 1000 : 1);
  // Quantized weights, graph/runtime copies, and a modest context/KV allowance.
  return round(billions * 0.48 + 0.28);
}

export function canLoadModel(params: string, profile: DeviceProfile, overrideGb?: number): boolean {
  return (overrideGb ?? estimateModelMemory(params)) <= profile.memoryBudgetGb;
}
