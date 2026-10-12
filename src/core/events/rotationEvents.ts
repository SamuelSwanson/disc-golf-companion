/**
 * Rotation estimates ("rotation-width-v1") — REAR and FRONT-OBLIQUE views only.
 *
 * Proxy: the apparent (2D) width of the hip line (left hip ↔ right hip) and shoulder line,
 * divided by the body-height proxy. As the pelvis/torso turns, the line's foreshortening changes,
 * so its apparent width changes. We use the RATE OF CHANGE of that width (absolute value, because a
 * 2D width cannot tell clockwise from counter-clockwise or tell "opening" from "closing" in every
 * camera alignment).
 *  - pelvis-rotation-peak: frame of the fastest hip-width change in the search window.
 *  - pelvis-rotation-start / torso-rotation-start: scanning back from the fastest change of the
 *    hip / shoulder width, the frame where the rate rises through startFraction (20%) of that peak.
 * Search window: from plant − 300 ms (or wrist peak − 600 ms without a plant anchor) to the
 * throwing-wrist speed peak. Status "estimated", confidence never above "moderate".
 */
import { derivative } from "../signal/series";
import type { DetectedEvent, ThrowEventType } from "./types";
import type { DetectContext } from "./context";
import { argMax, fpsConfidence, frameIntervalMs, meanVisibility, minConfidence, notDetected, visibilityConfidence } from "./common";
import { LM } from "../pose/types";

export const ROTATION_VERSION = "rotation-width-v1";

export const ROTATION_PARAMS = {
  startFraction: 0.2,
  /** Minimum width-change rate to count as rotation (body-heights/s). */
  minRateBHps: 0.3,
  beforePlantMs: 300,
  beforeWristPeakMs: 600,
} as const;

function widthRate(ctx: DetectContext, a: number, b: number): (number | null)[] {
  const sa = ctx.smoothed(a), sb = ctx.smoothed(b);
  const body = ctx.body as NonNullable<DetectContext["body"]>;
  const width = ctx.frames.map((_, i) => {
    const ax = sa.x[i], ay = sa.y[i], bx = sb.x[i], by = sb.y[i];
    if (ax == null || ay == null || bx == null || by == null) return null;
    return Math.hypot((ax - bx) * ctx.aspect, ay - by) / body.value;
  });
  return derivative(width, sa.timeMs, ctx.fps).map((v) => (v === null ? null : Math.abs(v)));
}

function onsetBefore(rate: (number | null)[], peakIdx: number, from: number, fraction: number): number | null {
  const thr = fraction * (rate[peakIdx] as number);
  for (let j = peakIdx; j >= from; j--) {
    const v = rate[j];
    if (v === null || v === undefined) return null;
    if (v <= thr) return j + 1;
  }
  return null;
}

export function detectRotationEvents(ctx: DetectContext, plantIdx: number | null): DetectedEvent[] {
  const { fps, frames, setup } = ctx;
  const types: ThrowEventType[] = ["pelvis-rotation-start", "pelvis-rotation-peak", "torso-rotation-start"];
  const all = (note: string) => types.map((t) => notDetected(t, fps, note, ROTATION_VERSION));
  if (setup.view !== "rear" && setup.view !== "front-oblique") {
    return all(`Not estimated: rotation timing needs a rear or front-oblique camera view (this clip is ${setup.view} view, where hip and shoulder lines overlap).`);
  }
  if (!ctx.body) return all("Not estimated: the body could not be measured (nose and ankles not reliably visible).");
  if (ctx.wristPeak === null) return all("Not estimated: the throwing wrist was not tracked, so the throw could not be located in the clip.");
  const from = Math.max(
    0,
    plantIdx !== null
      ? plantIdx - Math.round((ROTATION_PARAMS.beforePlantMs * fps) / 1000)
      : ctx.wristPeak - Math.round((ROTATION_PARAMS.beforeWristPeakMs * fps) / 1000),
  );
  const to = ctx.wristPeak;
  const hipRate = widthRate(ctx, LM.leftHip, LM.rightHip);
  const shRate = widthRate(ctx, LM.leftShoulder, LM.rightShoulder);
  const uncertaintyMs = Math.max(3 * frameIntervalMs(fps), 25);
  const anchorNote = plantIdx === null ? " No plant-foot anchor was available, so the search window is less certain." : "";
  const base = (lms: number[], idx: number) =>
    minConfidence("moderate", fpsConfidence(fps), visibilityConfidence(meanVisibility(frames, lms, idx - 2, idx + 2)), plantIdx === null ? "low" : "moderate");
  const caveat = "Rotation is inferred from how wide the line looks in 2D (foreshortening); it depends on camera placement and cannot tell rotation direction.";

  const out: DetectedEvent[] = [];
  const hipPeak = argMax(hipRate, from, to);
  const hips = [LM.leftHip, LM.rightHip];
  if (hipPeak === null || (hipRate[hipPeak] as number) < ROTATION_PARAMS.minRateBHps) {
    out.push(notDetected("pelvis-rotation-start", fps, "Not estimated: no clear change in apparent hip width was seen.", ROTATION_VERSION));
    out.push(notDetected("pelvis-rotation-peak", fps, "Not estimated: no clear change in apparent hip width was seen.", ROTATION_VERSION));
  } else {
    const pf = frames[hipPeak];
    const startIdx = onsetBefore(hipRate, hipPeak, from, ROTATION_PARAMS.startFraction);
    const sf = startIdx !== null ? frames[startIdx] : undefined;
    out.push(
      sf && startIdx !== null
        ? { type: "pelvis-rotation-start", status: "estimated", frame: sf.frameIndex, timeMs: sf.timeMs, uncertaintyMs, confidence: base(hips, startIdx), note: `Estimated: apparent hip width began changing quickly (rate passed ${ROTATION_PARAMS.startFraction * 100}% of its peak). ${caveat}${anchorNote}`, detectorVersion: ROTATION_VERSION }
        : notDetected("pelvis-rotation-start", fps, "Not estimated: the hips were already turning at the start of the search window, or tracking was lost.", ROTATION_VERSION),
    );
    out.push(
      pf
        ? { type: "pelvis-rotation-peak", status: "estimated", frame: pf.frameIndex, timeMs: pf.timeMs, uncertaintyMs, confidence: base(hips, hipPeak), note: `Estimated: fastest change in apparent hip width. ${caveat}${anchorNote}`, detectorVersion: ROTATION_VERSION }
        : notDetected("pelvis-rotation-peak", fps, "Not estimated.", ROTATION_VERSION),
    );
  }
  const shPeak = argMax(shRate, from, to);
  const shoulders = [LM.leftShoulder, LM.rightShoulder];
  const shStart = shPeak !== null && (shRate[shPeak] as number) >= ROTATION_PARAMS.minRateBHps ? onsetBefore(shRate, shPeak, from, ROTATION_PARAMS.startFraction) : null;
  const tf = shStart !== null ? frames[shStart] : undefined;
  out.push(
    tf && shStart !== null
      ? { type: "torso-rotation-start", status: "estimated", frame: tf.frameIndex, timeMs: tf.timeMs, uncertaintyMs, confidence: base(shoulders, shStart), note: `Estimated: apparent shoulder width began changing quickly. ${caveat}${anchorNote}`, detectorVersion: ROTATION_VERSION }
      : notDetected("torso-rotation-start", fps, "Not estimated: no clear start of shoulder-line change was seen.", ROTATION_VERSION),
  );
  return out;
}
