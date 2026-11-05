/**
 * Angles at the key positions (issue #61), for the "Your angles" card: the throwing arm, shoulder
 * turn and hip turn at full reach-back, hips vs shoulders at plant, and the front leg at the finish.
 * Plain-language version: docs/MEASUREMENTS.md §3 ("Angles at the key positions").
 *
 * - Turns reuse the per-frame hip and shoulder turn (signal/rotation.ts, "body-turn-v1", issue #44):
 *   0° = the line side-on (along the target line), 90° = square to the target, − = coiled past
 *   side-on. They are estimates (a flat picture plus the pose model's depth guess): never above
 *   moderate, low when the turn curves are rough (side view, jumpy depth), insufficient when depth
 *   is unusable.
 * - Full reach-back: the max-reach-back event (a hand mark wins) — else, because it is never
 *   estimated from behind, the MOST-COILED moment (smallest shoulder turn) in the same search window
 *   around plant as reach-back-max-v1. A cleared full reach-back is respected (no value).
 * - Finish: a marked follow-through, else 0.25 s after release, else 0.25 s after the throwing
 *   wrist's fastest moment (an estimate: release is never automatic).
 * Every value is the median of the moment's frame and its two neighbours, like the other
 * single-moment measurements, with the same quality rules (ctx.ts Builder).
 */
import { reachBackWindow } from "../events/reachBack";
import { leanFromVerticalDeg } from "../geometry/angles";
import { LM } from "../pose/types";
import { bodyTurnSeries, type BodyTurn } from "../signal/rotation";
import { extractLandmarkSeries, smoothSeries, speedSeries } from "../signal/series";
import { MEASUREMENT_CATALOG, type MeasurementId } from "./catalog";
import { Builder, frameNo, joint, medianOf, midAvailable, reliable, sampleAround, type Ctx } from "./ctx";
import { applyEventCap } from "./quality";
import type { Measurement, Quality } from "./types";
import { rollingMedian3, WINDOW_PARAMS } from "./windows";

/** Method ids documented in docs/MEASUREMENTS.md §3. (The elbow and knee use elbow-angle-2d-v1 / knee-angle-2d-v1.) */
export const KEY_ANGLE_METHOD_IDS = {
  turnAtMoment: "body-turn-at-moment-v1",
  hipsOverFoot: "hips-over-foot-2d-v1",
} as const;

const ELBOW_METHOD = "elbow-angle-2d-v1";
const KNEE_METHOD = "knee-angle-2d-v1";

/** Placeholder tuning (synthetic throws only). */
export const KEY_ANGLE_PARAMS = {
  /** Without a marked follow-through, the finish is read this long after release (or the wrist's fastest moment), s. */
  finishAfterS: WINDOW_PARAMS.followStartS,
  /** Mean per-frame turn quality (body-turn-v1, 0–1) around the moment below this caps the value at low. */
  minTurnQuality: 0.5,
} as const;

const TURN_ESTIMATE_REASON = "A turn read from a flat picture plus the pose model's depth guess, so it is never rated above moderate.";
const REACH_BACK_CLEARED = "Full reach-back was cleared.";

/** Median of a per-frame series over idx−1..idx+1; needs ≥ 2 values (or all, at the clip edges). */
export function seriesAround(series: readonly (number | null | undefined)[], idx: number): number | null {
  const vals: number[] = [];
  let size = 0;
  for (let i = idx - 1; i <= idx + 1; i++) {
    if (i < 0 || i >= series.length) continue;
    size++;
    const v = series[i];
    if (v !== null && v !== undefined && Number.isFinite(v)) vals.push(v);
  }
  return vals.length > 0 && vals.length >= Math.min(2, size) ? medianOf(vals) : null;
}

function meanAround(series: readonly (number | null)[], idx: number): number {
  let s = 0, n = 0;
  for (let i = Math.max(0, idx - 1); i <= Math.min(series.length - 1, idx + 1); i++) {
    s += series[i] ?? 0;
    n++;
  }
  return n ? s / n : 0;
}

/** Caps for a value read from the turn curves (and false when they can't be used at all). */
function turnUsable(b: Builder, turn: BodyTurn | null): turn is BodyTurn {
  if (!turn) {
    b.q.cap("insufficient", "The hip and shoulder turn can't be followed in this camera view (or the frame rate / aspect ratio is unknown).");
    return false;
  }
  for (const r of turn.reasons) b.q.note(r);
  if (turn.reliability === "none") {
    b.q.cap("insufficient", "The hip and shoulder turn couldn't be followed frame by frame in this clip.");
    return false;
  }
  b.q.cap("moderate", TURN_ESTIMATE_REASON);
  if (turn.reliability === "rough") b.q.cap("low", "The hip and shoulder turn curves are rough in this clip (see the notes).");
  return true;
}

/**
 * The full reach-back moment (array index): the max-reach-back event, else the most-coiled moment
 * (smallest shoulder turn) in the reach-back search window around plant. `standIn` = the quality cap
 * when the most-coiled moment stands in for a reach-back that wasn't found.
 */
function reachBackMoment(ctx: Ctx, b: Builder, turn: () => BodyTurn | null, standIn: Quality): number | null {
  if (ctx.cleared.has("max-reach-back")) {
    b.q.cap("insufficient", REACH_BACK_CLEARED);
    b.q.note("Set it again, or reset it to automatic, to get this value.");
    return null;
  }
  const e = ctx.events.get("max-reach-back");
  if (e) {
    applyEventCap(b.q, e.event);
    return e.idx;
  }
  const p = ctx.events.get("plant-foot-contact");
  const t = turn();
  if (!p || !t || t.reliability === "none") {
    b.q.cap("insufficient", "Full reach-back is not marked — mark it to get this value.");
    return null;
  }
  const win = reachBackWindow(ctx.frames.length, ctx.fps, p.idx, ctx.events.get("arm-acceleration")?.idx ?? null, ctx.events.get("release")?.idx ?? null);
  const coil = rollingMedian3(t.torso.deg);
  let best: number | null = null;
  for (let i = win?.from ?? 0; win && i <= win.to; i++) {
    const v = coil[i];
    if (v !== null && v !== undefined && (best === null || v < (coil[best] as number))) best = i;
  }
  if (best === null || !win) {
    b.q.cap("insufficient", "Full reach-back is not marked, and the shoulders weren't followed near the plant — mark full reach-back to get this value.");
    return null;
  }
  applyEventCap(b.q, p.event);
  b.q.cap(standIn, "Full reach-back wasn't found (it isn't estimated from this view), so the moment the shoulders were most coiled near the plant was used instead.");
  if (best === win.from || best === win.to) b.q.cap("low", "The most-coiled moment was on the edge of the search window around the plant, so the real one may be outside it.");
  return best;
}

function elbowAtReachBack(ctx: Ctx, turn: () => BodyTurn | null): Measurement {
  const b = new Builder(ctx, "elbow-angle-at-reach-back", "measured-2d", ELBOW_METHOD).geometry().slowPhase();
  const idx = reachBackMoment(ctx, b, turn, "low");
  if (idx !== null) {
    const { arm } = ctx.lm;
    const s = b.sample(sampleAround(ctx, idx, joint(ctx, arm.shoulder, arm.elbow, arm.wrist)), "Throwing arm");
    if (s) { b.value = s.value; b.frameRange = [frameNo(ctx, idx), frameNo(ctx, idx)]; }
    b.q.note("Angle at the throwing elbow as the camera sees it; 180° = a straight arm.");
  }
  return b.build();
}

function turnAtReachBack(ctx: Ctx, id: "shoulder-turn-at-reach-back" | "hip-turn-at-reach-back", turn: () => BodyTurn | null): Measurement {
  const b = new Builder(ctx, id, "estimate", KEY_ANGLE_METHOD_IDS.turnAtMoment).geometry().slowPhase();
  const t = turn();
  if (!turnUsable(b, t)) return b.build();
  // The most-coiled moment IS the shoulders' furthest turn, so it costs the shoulder value nothing extra.
  const idx = reachBackMoment(ctx, b, turn, id === "shoulder-turn-at-reach-back" ? "moderate" : "low");
  if (idx !== null) {
    const line = id === "shoulder-turn-at-reach-back" ? t.torso : t.pelvis;
    const v = seriesAround(line.deg, idx);
    if (v === null) b.q.cap("insufficient", `${id === "shoulder-turn-at-reach-back" ? "Both shoulders" : "Both hips"} not reliably visible around this frame.`);
    else {
      b.value = v;
      b.frameRange = [frameNo(ctx, idx), frameNo(ctx, idx)];
      if (meanAround(line.quality, idx) < KEY_ANGLE_PARAMS.minTurnQuality) b.q.cap("low", "The line was hard to see, or its depth guess jumpy, around this frame.");
    }
  }
  b.q.note("0° = side-on (the line along the target line), 90° = square to the target, negative = coiled past side-on (back turned toward the target).");
  return b.build();
}

function separationAtPlant(ctx: Ctx, turn: () => BodyTurn | null): Measurement {
  const b = new Builder(ctx, "hip-shoulder-separation-at-plant", "estimate", KEY_ANGLE_METHOD_IDS.turnAtMoment).geometry().slowPhase();
  const t = turn();
  const p = b.needEvent("plant-foot-contact");
  if (turnUsable(b, t) && p) {
    const v = seriesAround(t.separationDeg, p.idx);
    if (v === null) b.q.cap("insufficient", "Both hips and both shoulders not reliably visible around plant.");
    else {
      b.value = v;
      b.frameRange = [frameNo(ctx, p.idx), frameNo(ctx, p.idx)];
      const q = Math.min(meanAround(t.pelvis.quality, p.idx), meanAround(t.torso.quality, p.idx));
      if (q < KEY_ANGLE_PARAMS.minTurnQuality) b.q.cap("low", "The hip or shoulder line was hard to see, or its depth guess jumpy, around plant.");
    }
  }
  b.q.note("Hip turn minus shoulder turn: + = the hips are more open toward the target than the shoulders (the stretch the throw unwinds); negative = the shoulders are ahead.");
  return b.build();
}

/** Array index of the throwing wrist's fastest moment, or null. */
function wristPeak(ctx: Ctx): number | null {
  const speed = speedSeries(smoothSeries(extractLandmarkSeries(ctx.frames, ctx.lm.arm.wrist), ctx.fps), ctx.fps, ctx.aspect);
  let best: number | null = null;
  speed.forEach((v, i) => {
    if (v !== null && (best === null || v > (speed[best] as number))) best = i;
  });
  return best;
}

/** The finish moment (array index): a marked follow-through, else after release, else after the wrist's fastest moment. */
function finishMoment(ctx: Ctx, b: Builder): number | null {
  const ft = ctx.events.get("follow-through");
  if (ft) {
    applyEventCap(b.q, ft.event);
    b.q.note("Read at the marked follow-through.");
    return ft.idx;
  }
  if (!(ctx.fps > 0)) return null;
  const s = KEY_ANGLE_PARAMS.finishAfterS;
  const n = Math.round(s * ctx.fps);
  const rel = ctx.events.get("release");
  let idx: number;
  if (rel) {
    applyEventCap(b.q, rel.event);
    idx = rel.idx + n;
    b.q.note(`Read ${s} s after release (mark the follow-through to choose the moment yourself).`);
  } else {
    const peak = wristPeak(ctx);
    if (peak === null) {
      b.q.cap("insufficient", "Neither the follow-through nor release is marked, and the throwing arm's fastest moment couldn't be found.");
      return null;
    }
    idx = peak + n;
    b.q.cap("low", `Neither the follow-through nor release is marked, so the finish was taken ${s} s after the throwing arm's fastest moment (an estimate).`);
  }
  if (idx > ctx.frames.length - 1) {
    b.q.cap("insufficient", "The clip ends before the finish — keep filming for a moment after the throw.");
    return null;
  }
  return idx;
}

function kneeAtFinish(ctx: Ctx): Measurement {
  const b = new Builder(ctx, "plant-knee-angle-at-finish", "measured-2d", KNEE_METHOD).geometry().slowPhase();
  const idx = finishMoment(ctx, b);
  if (idx !== null) {
    const { plant } = ctx.lm;
    const s = b.sample(sampleAround(ctx, idx, joint(ctx, plant.hip, plant.knee, plant.ankle)), "Plant leg");
    if (s) { b.value = s.value; b.frameRange = [frameNo(ctx, idx), frameNo(ctx, idx)]; }
  }
  return b.build();
}

function hipsOverFoot(ctx: Ctx): Measurement {
  const b = new Builder(ctx, "hips-over-plant-foot-at-finish", "measured-2d", KEY_ANGLE_METHOD_IDS.hipsOverFoot).geometry().slowPhase();
  const dir = b.needDirection();
  const idx = dir === null ? null : finishMoment(ctx, b);
  if (idx !== null && dir !== null) {
    const ankleIdx = ctx.lm.plant.ankle;
    const s = b.sample(
      sampleAround(ctx, idx, (l) => {
        const ankle = l[ankleIdx], hip = midAvailable(l, LM.leftHip, LM.rightHip);
        if (!reliable(ankle) || !hip) return null;
        return { value: dir * leanFromVerticalDeg(ankle, hip, ctx.aspect), vis: (ankle.visibility + hip.vis) / 2 };
      }),
      "Plant ankle and hips",
    );
    if (s) { b.value = s.value; b.frameRange = [frameNo(ctx, idx), frameNo(ctx, idx)]; }
  }
  b.q.note("Lean of the line from the plant ankle up to the middle of the hips: 0° = hips straight over the foot, + = past it toward the target, − = still behind it.");
  return b.build();
}

/** The key-position angles that apply to the clip's view (ids not in the view are omitted). */
export function computeKeyAngleMeasurements(ctx: Ctx): Measurement[] {
  const applies = (id: MeasurementId) => (MEASUREMENT_CATALOG[id].views as readonly string[]).includes(ctx.setup.view);
  let cached: BodyTurn | null | undefined;
  const turn = () => {
    if (cached === undefined) cached = ctx.fps > 0 ? bodyTurnSeries(ctx.frames, ctx.setup, ctx.fps, ctx.aspect) : null;
    return cached;
  };
  const out: Measurement[] = [];
  if (applies("elbow-angle-at-reach-back")) out.push(elbowAtReachBack(ctx, turn));
  if (applies("shoulder-turn-at-reach-back")) out.push(turnAtReachBack(ctx, "shoulder-turn-at-reach-back", turn));
  if (applies("hip-turn-at-reach-back")) out.push(turnAtReachBack(ctx, "hip-turn-at-reach-back", turn));
  if (applies("hip-shoulder-separation-at-plant")) out.push(separationAtPlant(ctx, turn));
  if (applies("plant-knee-angle-at-finish")) out.push(kneeAtFinish(ctx));
  if (applies("hips-over-plant-foot-at-finish")) out.push(hipsOverFoot(ctx));
  return out;
}
