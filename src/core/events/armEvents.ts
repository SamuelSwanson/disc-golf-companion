/**
 * Estimated arm events (status "estimated" at most, confidence capped at "moderate").
 *
 * arm-acceleration ("arm-accel-wrist-v1"): between plant and the throwing-wrist speed peak, the
 *   frame where wrist speed rises through ARM_PARAMS.onsetFraction (30%) of its peak, scanning
 *   back from the peak. This is a WRIST-speed proxy for upper-arm acceleration.
 * elbow-extension ("elbow-ext-rate-v1"): frame of the fastest increase of the projected (2D)
 *   throwing-elbow angle between plant and shortly after the wrist peak.
 *
 * Both need a plant-foot anchor (manual preferred, else automatic) so that wind-up and
 * reach-back motion are not mistaken for the throw. Thresholds are untuned first guesses.
 */
import { jointAngleDeg } from "../geometry/angles";
import { derivative } from "../signal/series";
import type { DetectedEvent, EventConfidence } from "./types";
import type { DetectContext } from "./context";
import { argMax, fpsConfidence, frameIntervalMs, meanVisibility, minConfidence, notDetected, visibilityConfidence } from "./common";

export const ARM_ACCEL_VERSION = "arm-accel-wrist-v1";
export const ELBOW_EXT_VERSION = "elbow-ext-rate-v1";

export const ARM_PARAMS = {
  /** Wrist peak speed must exceed this to count as a throw (body-heights/s). */
  minPeakBHps: 3,
  onsetFraction: 0.3,
  /** Elbow extension rate must exceed this (deg/s). */
  minElbowRateDegps: 200,
  /** Elbow search continues this long after the wrist peak. */
  elbowAfterPeakMs: 50,
} as const;

function estimatedUncertainty(fps: number): number {
  return Math.max(2 * frameIntervalMs(fps), 20);
}

export function detectArmAcceleration(ctx: DetectContext, plantIdx: number | null): DetectedEvent {
  const { fps, frames, wristSpeed, wristPeak, lm } = ctx;
  const nd = (note: string) => notDetected("arm-acceleration", fps, note, ARM_ACCEL_VERSION);
  if (plantIdx === null) return nd("Not estimated: needs plant-foot contact (automatic or marked manually) as a starting point.");
  if (wristPeak === null || wristPeak <= plantIdx) return nd("Not estimated: the throwing wrist's speed peak was not tracked after plant-foot contact.");
  const peak = wristSpeed[wristPeak] as number;
  if (peak < ARM_PARAMS.minPeakBHps) return nd("Not estimated: the throwing wrist never moved fast enough to identify the pull.");
  const thr = ARM_PARAMS.onsetFraction * peak;
  let onset: number | null = null;
  for (let j = wristPeak; j >= plantIdx; j--) {
    const v = wristSpeed[j];
    if (v === null || v === undefined) return nd("Not estimated: the throwing wrist was lost between plant and its speed peak.");
    if (v <= thr) { onset = j + 1; break; }
  }
  if (onset === null) return nd("Not estimated: the wrist was already moving fast at plant-foot contact, so the start of the pull can't be separated.");
  const f = frames[onset];
  if (!f) return nd("Not estimated.");
  const vis = meanVisibility(frames, [lm.arm.wrist, lm.arm.elbow], onset - 2, onset + 2);
  const confidence = minConfidence("moderate", fpsConfidence(fps), visibilityConfidence(vis));
  return {
    type: "arm-acceleration",
    status: "estimated",
    frame: f.frameIndex,
    timeMs: f.timeMs,
    uncertaintyMs: estimatedUncertainty(fps),
    confidence,
    note:
      `Estimated from the throwing WRIST: the frame where its speed rose past ${ARM_PARAMS.onsetFraction * 100}% of its peak after plant. ` +
      "The upper arm itself is not measured directly, and motion blur near release can distort wrist tracking. Untuned threshold — verify visually.",
    detectorVersion: ARM_ACCEL_VERSION,
  };
}

export function detectElbowExtension(ctx: DetectContext, plantIdx: number | null): DetectedEvent {
  const { fps, frames, wristPeak, lm, aspect, setup } = ctx;
  const nd = (note: string) => notDetected("elbow-extension", fps, note, ELBOW_EXT_VERSION);
  if (plantIdx === null) return nd("Not estimated: needs plant-foot contact (automatic or marked manually) as a starting point.");
  if (wristPeak === null || wristPeak <= plantIdx) return nd("Not estimated: the throwing wrist's speed peak was not tracked after plant-foot contact.");
  const s = ctx.smoothed(lm.arm.shoulder), e = ctx.smoothed(lm.arm.elbow), w = ctx.smoothed(lm.arm.wrist);
  const angle: (number | null)[] = frames.map((_, i) => {
    const sx = s.x[i], sy = s.y[i], ex = e.x[i], ey = e.y[i], wx = w.x[i], wy = w.y[i];
    if (sx == null || sy == null || ex == null || ey == null || wx == null || wy == null) return null;
    const a = jointAngleDeg({ x: sx, y: sy }, { x: ex, y: ey }, { x: wx, y: wy }, aspect);
    return Number.isFinite(a) ? a : null;
  });
  const rate = derivative(angle, s.timeMs, fps);
  const end = Math.min(frames.length - 1, wristPeak + Math.round((ARM_PARAMS.elbowAfterPeakMs * fps) / 1000));
  const best = argMax(rate, plantIdx, end);
  if (best === null) return nd("Not estimated: the throwing arm (shoulder, elbow, wrist) was not reliably visible after plant.");
  const r = rate[best] as number;
  if (r < ARM_PARAMS.minElbowRateDegps) return nd("Not estimated: no clear elbow extension was seen between plant and the wrist speed peak.");
  const f = frames[best];
  if (!f) return nd("Not estimated.");
  const vis = meanVisibility(frames, [lm.arm.shoulder, lm.arm.elbow, lm.arm.wrist], best - 2, best + 2);
  const viewConf: EventConfidence = setup.view === "side" || setup.view === "front-oblique" ? "moderate" : "low";
  const confidence = minConfidence("moderate", fpsConfidence(fps), visibilityConfidence(vis), viewConf);
  return {
    type: "elbow-extension",
    status: "estimated",
    frame: f.frameIndex,
    timeMs: f.timeMs,
    uncertaintyMs: estimatedUncertainty(fps),
    confidence,
    note:
      `Estimated: the frame where the throwing elbow's angle (as seen in the 2D image) opened fastest (${r.toFixed(0)}°/s). ` +
      "The projected angle changes with camera angle and the arm is often blurred here. Verify visually.",
    detectorVersion: ELBOW_EXT_VERSION,
  };
}
