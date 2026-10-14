/**
 * Hip-fire timing: do the hips start to turn at (or just after) the plant, rather than before it
 * ("spinning out", brace lost) or well after it (arm-led)?
 *
 * Owner's sequence: plant → hips fire ≈ full reach-back (about the same moment, just after plant)
 * → power pocket → release → follow-through.
 *
 * Rear or front camera only. value = hips-fire time − plant time (ms); negative = hips first.
 * The detectors live in events.ts; scripts use the generic `gap` check (plant → hip-turn-start),
 * which picks the plant-foot landing closest to the hip turn. This function keeps the original
 * "first landing in the window" definition and is used by tests and diagnostics.
 */
import { footLandings, frameRateProblem, turnStart, windowScale, type TimedFrame } from "./events";
import { hipWidthBh } from "./metrics";
import type { LiveContext, MetricValue } from "./types";

export type { TimedFrame } from "./events";
export { EVENT_PARAMS as HIP_TIMING_PARAMS } from "./events";

export interface HipTimingDetail extends MetricValue {
  plantMs?: number;
  hipStartMs?: number;
}

export function hipFireTiming(frames: readonly TimedFrame[], ctx: LiveContext): HipTimingDetail {
  if (ctx.view !== "rear" && ctx.view !== "front") return { value: null, reason: "wrong-view" };
  const fr = frameRateProblem(frames);
  if (fr) return { value: null, reason: fr };
  const bh = windowScale(frames, ctx);
  if (!bh) return { value: null, reason: "no-scale" };
  const c: LiveContext = { ...ctx, bodyHeight: bh };
  const land = footLandings(frames, c, "plant");
  if ("reason" in land) return { value: null, reason: land.reason };
  if (land.length === 0) return { value: null, reason: "no-plant" };
  const plantMs = land[0]!;
  const turn = turnStart(frames, c, "hip", "widen");
  if ("reason" in turn) return { value: null, reason: turn.reason, plantMs };
  return { value: turn.t - plantMs, plantMs, hipStartMs: turn.t };
}

/** Convenience for tests and the UI: hip-width series of a frame list. */
export function hipWidthSeries(frames: readonly TimedFrame[], ctx: LiveContext): (number | null)[] {
  return frames.map((f) => hipWidthBh(f.landmarks, ctx));
}
