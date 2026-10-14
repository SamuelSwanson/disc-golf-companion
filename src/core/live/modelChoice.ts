/**
 * Picks the pose model for live tracking and steps down when the device is too slow.
 * lite ≈ 5.5 MiB, faster, a little less precise; full ≈ 9 MiB, the one used for video analysis.
 */
export type LiveModel = "lite" | "full";

export interface DeviceHints {
  hardwareConcurrency?: number;
  /** navigator.deviceMemory (GB, Chrome only; rounded). */
  deviceMemoryGb?: number;
  mobile: boolean;
}

/** Placeholder tuning (untested on real devices). */
export const MODEL_PARAMS = {
  /** Below this achieved rate on "full", switch to "lite". */
  fullMinFps: 15,
  /** Below this on "lite", warn that cues may lag (and timing checks will refuse). */
  liteWarnFps: 10,
  /** Measure for this long before deciding. */
  settleMs: 3000,
} as const;

export function initialLiveModel(d: DeviceHints): LiveModel {
  if (d.mobile) return "lite";
  const cores = d.hardwareConcurrency ?? 4;
  if (cores < 6) return "lite";
  if (d.deviceMemoryGb !== undefined && d.deviceMemoryGb < 4) return "lite";
  return "full";
}

/** Rolling frames-per-second of completed pose results over the last `windowMs`. */
export class FpsMeter {
  private times: number[] = [];
  constructor(private readonly windowMs = 2000) {}
  tick(t: number): void {
    this.times.push(t);
    while (this.times.length && this.times[0]! < t - this.windowMs) this.times.shift();
  }
  fps(): number | null {
    if (this.times.length < 5) return null;
    const span = this.times[this.times.length - 1]! - this.times[0]!;
    return span > 0 ? ((this.times.length - 1) * 1000) / span : null;
  }
  reset(): void {
    this.times = [];
  }
}

export type ModelAdvice = { action: "keep" } | { action: "step-down"; to: LiveModel } | { action: "warn-slow" };

export function adviseModel(model: LiveModel, fps: number | null, runningMs: number, auto: boolean): ModelAdvice {
  if (fps === null || runningMs < MODEL_PARAMS.settleMs) return { action: "keep" };
  if (model === "full" && fps < MODEL_PARAMS.fullMinFps && auto) return { action: "step-down", to: "lite" };
  if (fps < (model === "full" ? MODEL_PARAMS.fullMinFps : MODEL_PARAMS.liteWarnFps)) return { action: "warn-slow" };
  return { action: "keep" };
}
