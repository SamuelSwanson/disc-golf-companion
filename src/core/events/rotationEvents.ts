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
 *
 * SIDE VIEW ("rotation-width-side-v1", backhand only, pelvis only, confidence always "low"): a
 * side-on backhand thrower's hip line starts roughly ALONG the target line, which runs across the
 * picture, so it looks wide; as the hips open toward the target it turns toward the camera and
 * looks narrower. So from the side "hips fire" = the start of the fastest NARROWING of the hip line.
 * Only tried when the hip line looks clearly wide before/at plant (≥ sideMinHipWidthBH body
 * heights); otherwise the hips were already edge-on and nothing can be seen. A left/right hip
 * label swap does not change a width, but the far hip is mostly hidden and partly guessed by the
 * pose model, so this is a rough hint. The torso (shoulder line) is not estimated from the side.
 */
import { derivative } from "../signal/series";
import type { DetectedEvent, ThrowEventType } from "./types";
import type { DetectContext } from "./context";
import { argMax, fpsConfidence, frameIntervalMs, meanVisibility, minConfidence, notDetected, visibilityConfidence } from "./common";
import { LM } from "../pose/types";

export const ROTATION_VERSION = "rotation-width-v1";
export const SIDE_ROTATION_VERSION = "rotation-width-side-v1";

export const ROTATION_PARAMS = {
  startFraction: 0.2,
  /** Minimum width-change rate to count as rotation (body-heights/s). */
  minRateBHps: 0.3,
  beforePlantMs: 300,
  beforeWristPeakMs: 600,
  /** Side view: the hip line must look at least this wide (body heights) before/at plant. */
  sideMinHipWidthBH: 0.08,
} as const;

/** Apparent width of the line between two landmarks (body heights) per frame, from smoothed points. */
function lineWidth(ctx: DetectContext, a: number, b: number): (number | null)[] {
  const sa = ctx.smoothed(a), sb = ctx.smoothed(b);
  const body = ctx.body as NonNullable<DetectContext["body"]>;
  return ctx.frames.map((_, i) => {
    const ax = sa.x[i], ay = sa.y[i], bx = sb.x[i], by = sb.y[i];
    if (ax == null || ay == null || bx == null || by == null) return null;
    return Math.hypot((ax - bx) * ctx.aspect, ay - by) / body.value;
  });
}

function widthRate(ctx: DetectContext, a: number, b: number): (number | null)[] {
  return derivative(lineWidth(ctx, a, b), ctx.smoothed(a).timeMs, ctx.fps).map((v) => (v === null ? null : Math.abs(v)));
}

function median(v: number[]): number | null {
  if (v.length === 0) return null;
  const s = [...v].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/** Side view: hips-fire estimate from the hip line narrowing (backhand only). Always low confidence. */
function detectSideHipRotation(ctx: DetectContext, plantIdx: number | null): DetectedEvent[] {
  const { fps, frames, setup } = ctx;
  const torso = notDetected("torso-rotation-start", fps, "Not estimated from the side view: the shoulder lines overlap. Use a rear or front-oblique camera view.", SIDE_ROTATION_VERSION);
  const both = (note: string) => [
    notDetected("pelvis-rotation-start", fps, note, SIDE_ROTATION_VERSION),
    notDetected("pelvis-rotation-peak", fps, note, SIDE_ROTATION_VERSION),
    torso,
  ];
  const better = " A rear or front-oblique view shows hip rotation much better; you can also mark it yourself.";
  if (setup.style !== "backhand") return both("Not estimated: from the side, hip firing is only estimated for backhands." + better);
  if (!ctx.body) return both("Not estimated: the body could not be measured (nose and ankles not reliably visible)." + better);
  if (ctx.wristPeak === null) return both("Not estimated: the throwing wrist was not tracked, so the throw could not be located in the clip." + better);
  if (plantIdx === null) return both("Not estimated from the side without a plant-foot contact (automatic or marked)." + better);
  const from = Math.max(0, plantIdx - Math.round((ROTATION_PARAMS.beforePlantMs * fps) / 1000));
  const to = ctx.wristPeak;
  if (to - from < 3) return both("Not estimated: the throw is too short in this clip to see the hips turn." + better);
  const width = lineWidth(ctx, LM.leftHip, LM.rightHip);
  const before = median(width.slice(from, plantIdx + 1).filter((v): v is number => v !== null));
  if (before === null || before < ROTATION_PARAMS.sideMinHipWidthBH)
    return both("Not estimated: from this side view the hip line already looked edge-on (narrow) at plant, so its turn can't be seen." + better);
  const narrowing = derivative(width, ctx.smoothed(LM.leftHip).timeMs, fps).map((v) => (v === null ? null : -v));
  const peak = argMax(narrowing, from, to);
  if (peak === null || (narrowing[peak] as number) < ROTATION_PARAMS.minRateBHps)
    return both("Not estimated: the hip line didn't clearly narrow (open) between plant and the arm's fastest moment." + better);
  const startIdx = onsetBefore(narrowing, peak, from, ROTATION_PARAMS.startFraction);
  const uncertaintyMs = Math.max(3 * frameIntervalMs(fps), 25);
  const caveat =
    "Side-view estimate: from the side the hip line looks narrower as the hips open toward the target. The far hip is mostly hidden and partly guessed by the pose model, so this is a rough hint (low confidence)." +
    better;
  const pf = frames[peak];
  const sf = startIdx !== null ? frames[startIdx] : undefined;
  return [
    sf
      ? { type: "pelvis-rotation-start", status: "estimated", frame: sf.frameIndex, timeMs: sf.timeMs, uncertaintyMs, confidence: "low", note: `Estimated: your hip line began narrowing quickly (rate passed ${ROTATION_PARAMS.startFraction * 100}% of its peak) — the hips firing. ${caveat}`, detectorVersion: SIDE_ROTATION_VERSION }
      : notDetected("pelvis-rotation-start", fps, "Not estimated: the hips were already turning at the start of the search window, or tracking was lost." + better, SIDE_ROTATION_VERSION),
    pf
      ? { type: "pelvis-rotation-peak", status: "estimated", frame: pf.frameIndex, timeMs: pf.timeMs, uncertaintyMs, confidence: "low", note: `Estimated: fastest narrowing of your hip line. ${caveat}`, detectorVersion: SIDE_ROTATION_VERSION }
      : notDetected("pelvis-rotation-peak", fps, "Not estimated.", SIDE_ROTATION_VERSION),
    torso,
  ];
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
  if (setup.view === "side") return detectSideHipRotation(ctx, plantIdx);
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
