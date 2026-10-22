/**
 * Rotation events: hips fire (pelvis-rotation-start), peak pelvis rotation, torso rotation start.
 *
 * MAIN METHOD ("rotation-angle-v1"; rear, front-oblique and side views): the hip and shoulder
 * lines' opening toward the target is followed frame by frame (signal/rotation.ts, from x and the
 * pose model's depth z). On the opening SPEED (deg/s, + = opening):
 *  - peak = the fastest opening in the search window (plant − 250 ms, or wrist peak − 600 ms
 *    without a plant, → wrist peak + 80 ms); it must reach minPeakDps and the line must open by at
 *    least minTurnDeg in that burst;
 *  - start = scanning back from the peak, the speed must stay above onsetFraction (20%) of the peak
 *    for a SUSTAINED run of frames (≥ minSustainMs) — one jumpy frame can't start it; then we step
 *    back further while the speed keeps falling toward startFraction (5%) of the peak, to where the
 *    opening really began (a fixed 20% crossing alone sits about 0.13 × the turn's duration late).
 * The start may come BEFORE the plant: that is reported, not hidden (hips opening before the foot
 * lands = spinning out), with lower confidence when only a few degrees were turned by plant.
 * Confidence: never above moderate (rear / front-oblique), always low from the side. Torso start
 * uses the shoulder line the same way.
 *
 * FALLBACK (when the pose model gave no usable depth): the older 2D-width methods below.
 *
 * Why the old width method put hips fire BEFORE plant on synthetic throws (issue #6): the
 * synthetic hips used to "turn" along a logistic curve centred 30 ms after plant with a 40 ms
 * scale. A logistic has no start — its speed already passes 20% of the peak about 0.1 s before
 * its centre — so the cartoon hips really were opening ~90 ms before plant and the 20% rule
 * faithfully found that (smoothing moved it by at most a frame). The generator now opens the hips with a smooth turn that starts at a known frame.
 *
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
import type { BodyTurn } from "../signal/rotation";
import type { DetectedEvent, EventConfidence, ThrowEventType } from "./types";
import type { DetectContext } from "./context";
import { argMax, fpsConfidence, frameIntervalMs, meanVisibility, minConfidence, notDetected, visibilityConfidence } from "./common";
import { LM, type PoseFrame } from "../pose/types";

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

/** The older 2D-width estimates (rotation-width-v1 / rotation-width-side-v1): the fallback when depth is unusable. */
function detectRotationWidthEvents(ctx: DetectContext, plantIdx: number | null): DetectedEvent[] {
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

// --- main method: the turn followed frame by frame ----------------------------------------------

export const ROTATION_ANGLE_VERSION = "rotation-angle-v1";

/** Placeholder tuning (synthetic throws only; to be checked on labelled clips). */
export const ROTATION_ANGLE_PARAMS = {
  beforePlantMs: 250,
  beforeWristPeakMs: 600,
  /** The fastest hip turn may come a little after the arm's fastest moment. */
  afterWristPeakMs: 80,
  /** The fastest opening must reach this (deg/s)… */
  minPeakDps: 250,
  /** …and the line must open at least this much in that burst (deg). */
  minTurnDeg: 20,
  onsetFraction: 0.2,
  startFraction: 0.05,
  /** The speed must stay above onsetFraction × peak for at least this long before the peak. */
  minSustainMs: 25,
  /** Mean per-frame turn quality around the start below this → low confidence. */
  minQuality: 0.6,
  /** Hips that started before plant must have opened at least this much by plant to keep their confidence. */
  spinOutMinDeg: 10,
} as const;

export interface TurnBurst {
  /** Array indices: where the opening began, where its speed first stayed above 20% of the peak, and the peak. */
  start: number;
  crossing: number;
  peak: number;
  peakDps: number;
  /** Degrees opened from the start to where the burst slows below 20% of its peak again. */
  turnDeg: number;
}

/**
 * The main opening burst of a turn curve in [from, to] (array indices), or a reason it wasn't found.
 * `startLimit`: the start may not be later than this index (e.g. the wrist peak).
 */
export function findTurnBurst(
  deg: (number | null)[],
  vel: (number | null)[],
  from: number,
  to: number,
  fps: number,
): { burst: TurnBurst } | { reason: "no-turn" | "too-small" | "already-turning" | "lost" | "not-sustained" } {
  const P = ROTATION_ANGLE_PARAMS;
  const peak = argMax(vel, from, to);
  if (peak === null || (vel[peak] as number) < P.minPeakDps) return { reason: "no-turn" };
  const peakDps = vel[peak] as number;
  const thr = P.onsetFraction * peakDps;
  let crossing = peak;
  while (crossing - 1 >= from) {
    const v = vel[crossing - 1];
    if (v === null || v === undefined) return { reason: "lost" };
    if (v < thr) break;
    crossing--;
  }
  if (crossing - 1 < from) return { reason: "already-turning" };
  if (((peak - crossing + 1) * 1000) / fps < P.minSustainMs && peak - crossing + 1 < 2) return { reason: "not-sustained" };
  // Step back to where the opening really began: while the speed keeps falling (going back in time)
  // and is still above the small start fraction.
  let start = crossing;
  const low = P.startFraction * peakDps;
  while (start - 1 >= from) {
    const v = vel[start - 1], here = vel[start];
    if (v === null || v === undefined || here === null || here === undefined) break;
    if (v < low || v > here) break;
    start--;
  }
  let end = peak;
  while (end + 1 < vel.length && (vel[end + 1] ?? -Infinity) >= thr) end++;
  const d0 = deg[start], d1 = deg[end];
  const turnDeg = d0 != null && d1 != null ? d1 - d0 : 0;
  if (turnDeg < P.minTurnDeg) return { reason: "too-small" };
  return { burst: { start, crossing, peak, peakDps, turnDeg } };
}

function meanQuality(q: (number | null)[], from: number, to: number): number {
  let s = 0, n = 0;
  for (let i = Math.max(0, from); i <= Math.min(q.length - 1, to); i++) {
    s += q[i] ?? 0;
    n++;
  }
  return n ? s / n : 0;
}

const TURN_REASON_NOTE: Record<"no-turn" | "too-small" | "already-turning" | "lost" | "not-sustained", string> = {
  "no-turn": "your {line} didn't clearly turn toward the target between the plant and the arm's fastest moment.",
  "too-small": "your {line} only turned a little, not enough to place a clear start.",
  "already-turning": "your {line} were already turning at the start of the search window, or tracking was lost.",
  lost: "tracking of your {line} was lost just before they turned.",
  "not-sustained": "the {line} turn was too brief (one jumpy frame or two) to count.",
};

/** Hips fire / peak pelvis rotation / torso start from the angle curves. */
function detectRotationAngleEvents(ctx: DetectContext, plantIdx: number | null, turn: BodyTurn): DetectedEvent[] {
  const { fps, frames, setup } = ctx;
  const P = ROTATION_ANGLE_PARAMS;
  const V = ROTATION_ANGLE_VERSION;
  const wristPeak = ctx.wristPeak as number;
  const from = Math.max(
    0,
    plantIdx !== null ? plantIdx - Math.round((P.beforePlantMs * fps) / 1000) : wristPeak - Math.round((P.beforeWristPeakMs * fps) / 1000),
  );
  const to = Math.min(frames.length - 1, wristPeak + Math.round((P.afterWristPeakMs * fps) / 1000));
  const side = setup.view === "side";
  const uncertaintyMs = Math.max(2 * frameIntervalMs(fps), 20);
  const how = side
    ? "From the side this is a rough hint (low confidence): the turn comes mostly from the pose model's depth guess and the far hip is partly hidden. A rear or front-oblique view is better; you can also mark it yourself."
    : "Followed frame by frame from the picture and the pose model's depth guess, so it may be a frame or two off.";
  const anchorNote = plantIdx === null ? " No plant-foot anchor was available, so the search window is less certain." : "";
  const conf = (lms: number[], q: (number | null)[], idx: number): EventConfidence => {
    if (side) return "low";
    return minConfidence(
      "moderate",
      turn.reliability === "good" ? "moderate" : "low",
      fpsConfidence(fps),
      visibilityConfidence(meanVisibility(frames, lms, idx - 2, idx + 2)),
      meanQuality(q, idx - 2, idx + 2) >= P.minQuality ? "moderate" : "low",
      plantIdx === null ? "low" : "moderate",
    );
  };
  const at = (type: ThrowEventType, idx: number, confidence: EventConfidence, note: string): DetectedEvent => {
    const f = frames[idx] as PoseFrame;
    return { type, status: "estimated", frame: f.frameIndex, timeMs: f.timeMs, uncertaintyMs, confidence, note, detectorVersion: V };
  };
  const hips = [LM.leftHip, LM.rightHip], shoulders = [LM.leftShoulder, LM.rightShoulder];
  const out: DetectedEvent[] = [];

  const hipRes = findTurnBurst(turn.pelvis.deg, turn.pelvis.velocityDps, from, to, fps);
  if ("reason" in hipRes) {
    const better = side ? " A rear or front-oblique view shows hip rotation much better; you can also mark it yourself." : "";
    const why = `Not estimated: ${TURN_REASON_NOTE[hipRes.reason].replace("{line}", "hips")}${better}`;
    out.push(notDetected("pelvis-rotation-start", fps, why, V), notDetected("pelvis-rotation-peak", fps, why, V));
  } else {
    const b = hipRes.burst;
    let c = conf(hips, turn.pelvis.quality, b.start);
    let timing = "";
    if (b.start > wristPeak) {
      // Reported, not hidden: hips that only start after the arm's fastest moment mean an arm-led throw.
      c = "low";
      timing = " Your hips only started turning around or after your arm's fastest moment — the arm led the throw.";
    } else if (plantIdx !== null) {
      const ms = (frames[b.start] as PoseFrame).timeMs - (frames[plantIdx] as PoseFrame).timeMs;
      if (ms < -uncertaintyMs) {
        const atPlant = turn.pelvis.deg[plantIdx], atStart = turn.pelvis.deg[b.start];
        const opened = atPlant != null && atStart != null ? atPlant - atStart : null;
        timing = ` Your hips started opening about ${Math.round(-ms)} ms before the plant foot landed — that can mean spinning out (the brace is lost).`;
        if (opened === null || opened < P.spinOutMinDeg) {
          c = "low";
          timing += ` They had only turned about ${Math.round(Math.max(0, opened ?? 0))}° by the plant, so this is uncertain.`;
        } else timing += ` They had already turned about ${Math.round(opened)}° by the plant.`;
      }
    }
    out.push(
      at(
        "pelvis-rotation-start",
        b.start,
        c,
        `Estimated: your hips started opening toward the target here (their turning speed then rose steadily to about ${Math.round(b.peakDps)}°/s).${timing} ${how}${anchorNote}`,
      ),
    );
    out.push(at("pelvis-rotation-peak", b.peak, conf(hips, turn.pelvis.quality, b.peak), `Estimated: your hips were opening fastest here (about ${Math.round(b.peakDps)}°/s). ${how}${anchorNote}`));
  }

  if (side) {
    out.push(notDetected("torso-rotation-start", fps, "Not estimated from the side view: the shoulder lines overlap. Use a rear or front-oblique camera view.", V));
    return out;
  }
  const shRes = findTurnBurst(turn.torso.deg, turn.torso.velocityDps, from, to, fps);
  if ("reason" in shRes) {
    out.push(notDetected("torso-rotation-start", fps, `Not estimated: ${TURN_REASON_NOTE[shRes.reason].replace("{line}", "shoulders")}`, V));
  } else {
    out.push(at("torso-rotation-start", shRes.burst.start, shRes.burst.start > wristPeak ? "low" : conf(shoulders, turn.torso.quality, shRes.burst.start), `Estimated: your shoulders started opening toward the target here. ${how}${anchorNote}`));
  }
  return out;
}

export function detectRotationEvents(ctx: DetectContext, plantIdx: number | null): DetectedEvent[] {
  const { setup, fps } = ctx;
  const usableView = setup.view === "rear" || setup.view === "front-oblique" || setup.view === "side";
  if (!usableView || !ctx.body || ctx.wristPeak === null) return detectRotationWidthEvents(ctx, plantIdx);
  const turn = ctx.turn();
  if (turn && turn.reliability !== "none") {
    if (setup.view === "side" && plantIdx === null) {
      const note = "Not estimated from the side without a plant-foot contact (automatic or marked). A rear or front-oblique view shows hip rotation much better; you can also mark it yourself.";
      return (["pelvis-rotation-start", "pelvis-rotation-peak", "torso-rotation-start"] as const).map((t) => notDetected(t, fps, note, ROTATION_ANGLE_VERSION));
    }
    return detectRotationAngleEvents(ctx, plantIdx, turn);
  }
  // No usable depth: the older width method, saying why.
  const why = turn?.reasons[0] ?? "The pose model gave no usable depth for the hips.";
  return detectRotationWidthEvents(ctx, plantIdx).map((e) => ({ ...e, note: `${e.note} (${why} The older hip-width method was used.)` }));
}
