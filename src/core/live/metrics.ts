/**
 * Per-frame live measurements and rep signals. Pure functions of one frame's landmarks.
 *
 * All angles are 2D (in the picture), aspect-corrected, using the body sides from the
 * style × handedness table (core/pose/sides.ts). They are ESTIMATES of 3D angles; each metric
 * refuses to give a number (returns a BlockReason) when the camera view can't show it reliably,
 * instead of producing a number that would only be noise.
 */
import { jointAngleDeg, leanFromVerticalDeg, type Point2 } from "../geometry/angles";
import { FOOT_ANGLE_PARAMS, footAngleFrame, rearToeSide } from "../measurements/footAngle";
import { getThrowSides, sideLandmarks } from "../pose/sides";
import { LM, MIN_RELIABLE_VISIBILITY, type Landmark } from "../pose/types";
import { resolveRole } from "./framing";
import {
  isAngleSource,
  SOURCE_VIEWS,
  type Framing,
  type JointRole,
  type LiveContext,
  type LiveMetricId,
  type LiveSignalId,
  type MetricValue,
  type SourceRef,
} from "./types";

/** Placeholder tuning (untested on real clips). */
export const LIVE_METRIC_PARAMS = {
  /** Shoulder line must look at least this wide (body-heights) for the arm angles. */
  minShoulderWidthBh: 0.12,
  /** …and at least this fraction of the widest seen while facing the camera. */
  minShoulderWidthFraction: 0.6,
  /** Upper arm must look at least this long (body-heights); shorter = pointing at the camera. */
  minUpperArmBh: 0.07,
  /** Foot length assumption shared with the offline method (plant-foot-angle-v1). */
  footLengthBodyHeights: FOOT_ANGLE_PARAMS.footLengthBodyHeights,
  /** Rear/front foot direction: if toward/away can't be told and the angle is further than this from 90°, give up. */
  footUnclearMaxOffDeg: 20,
  /** Ankles must be at least this far apart (body-heights) for the knee-width ratio. */
  minAnkleSpreadBh: 0.06,
} as const;

type Pt = Landmark;

export function reliable(l: Landmark[] | null | undefined, i: number, minVis = MIN_RELIABLE_VISIBILITY): Pt | null {
  const p = l?.[i];
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  return p.visibility >= minVis ? p : null;
}

function mid(a: Point2, b: Point2): Point2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Nose → ankle-midpoint distance in image heights, aspect-corrected (one frame). */
export function frameBodyHeight(l: Landmark[] | null, aspect: number): number | null {
  const n = reliable(l, LM.nose), la = reliable(l, LM.leftAnkle), ra = reliable(l, LM.rightAnkle);
  if (!n || !la || !ra) return null;
  const m = mid(la, ra);
  const d = Math.hypot((n.x - m.x) * aspect, n.y - m.y);
  return d > 0 ? d : null;
}

/**
 * Body-size proportions used when the head or feet are out of the picture. All "bh" numbers in
 * the live coach are in nose-to-ankle units, so the other estimates are converted to that unit.
 * Rough adult averages (shoulder-to-hip ≈ 0.34 of nose-to-ankle; hip→knee + knee→ankle ≈ 0.55).
 * Placeholders, not measured on our own clips.
 */
export const BODY_SCALE_PARAMS = {
  torsoBh: 0.34,
  legBh: 0.55,
} as const;

/**
 * Torso length (shoulder midpoint → hip midpoint), converted to body-heights. Unlike shoulder
 * width it barely changes when the body turns about its long axis, and it needs no feet.
 * Side-on, one shoulder or hip may be hidden: the visible one is used.
 */
export function frameTorsoScale(l: Landmark[] | null, aspect: number): number | null {
  if (!l) return null;
  const sh = pairMid(l, LM.leftShoulder, LM.rightShoulder), hp = pairMid(l, LM.leftHip, LM.rightHip);
  if (!sh || !hp) return null;
  const d = Math.hypot((sh.x - hp.x) * aspect, sh.y - hp.y);
  return d > 0 ? d / BODY_SCALE_PARAMS.torsoBh : null;
}

/**
 * Leg length (hip→knee + knee→ankle, the longer-looking leg), converted to body-heights. Summing
 * the two segments makes it independent of how much the knee is bent.
 */
export function frameLegScale(l: Landmark[] | null, aspect: number): number | null {
  if (!l) return null;
  let best = 0;
  for (const s of ["left", "right"] as const) {
    const sl = sideLandmarks(s);
    const H = reliable(l, sl.hip), K = reliable(l, sl.knee), A = reliable(l, sl.ankle);
    if (!H || !K || !A) continue;
    const len = Math.hypot((H.x - K.x) * aspect, H.y - K.y) + Math.hypot((K.x - A.x) * aspect, K.y - A.y);
    best = Math.max(best, len);
  }
  return best > 0 ? best / BODY_SCALE_PARAMS.legBh : null;
}

/**
 * Body-height proxy for one frame using only what the framing shows:
 * - full-body: nose → ankles (falls back to legs, then torso),
 * - upper-body: torso length (never the ankles),
 * - lower-body: leg length.
 */
export function frameBodyScale(l: Landmark[] | null, aspect: number, framing: Framing): number | null {
  switch (framing) {
    case "full-body":
      return frameBodyHeight(l, aspect) ?? frameLegScale(l, aspect) ?? frameTorsoScale(l, aspect);
    case "upper-body":
      return frameTorsoScale(l, aspect);
    case "lower-body":
      return frameLegScale(l, aspect);
  }
}

function bodyHeight(l: Landmark[] | null, ctx: LiveContext): number | null {
  return ctx.bodyHeight ?? frameBodyScale(l, ctx.aspect, ctx.framing ?? "full-body");
}

/** Apparent shoulder-line width in body-heights (horizontal extent only). */
export function shoulderWidthBh(l: Landmark[] | null, ctx: LiveContext): number | null {
  const ls = reliable(l, LM.leftShoulder), rs = reliable(l, LM.rightShoulder);
  const bh = bodyHeight(l, ctx);
  if (!ls || !rs || !bh) return null;
  return (Math.abs(ls.x - rs.x) * ctx.aspect) / bh;
}

/** Apparent hip-line width in body-heights (horizontal extent only). */
export function hipWidthBh(l: Landmark[] | null, ctx: LiveContext): number | null {
  const lh = reliable(l, LM.leftHip), rh = reliable(l, LM.rightHip);
  const bh = bodyHeight(l, ctx);
  if (!lh || !rh || !bh) return null;
  return (Math.abs(lh.x - rh.x) * ctx.aspect) / bh;
}

function sides(ctx: LiveContext) {
  const s = getThrowSides(ctx.style, ctx.handedness);
  const other = (x: "left" | "right") => (x === "left" ? "right" : "left");
  return {
    arm: sideLandmarks(s.throwingArm),
    offArm: sideLandmarks(other(s.throwingArm)),
    plant: sideLandmarks(s.plantFoot),
    trail: sideLandmarks(other(s.plantFoot)),
  };
}

/**
 * Gate for the two arm angles: the chest line must face the camera enough to be seen at close to
 * its real length, and the upper arm must not point at the camera. Otherwise the 2D angle says
 * little about the real one.
 */
function armGate(l: Landmark[], ctx: LiveContext, S: Pt, E: Pt, bh: number): MetricValue | null {
  const sw = shoulderWidthBh(l, ctx);
  if (sw === null) return { value: null, reason: "not-visible" };
  const P = LIVE_METRIC_PARAMS;
  if (sw < P.minShoulderWidthBh) return { value: null, reason: "turned" };
  if (ctx.maxShoulderWidth && sw < P.minShoulderWidthFraction * ctx.maxShoulderWidth) return { value: null, reason: "turned" };
  const upper = Math.hypot((E.x - S.x) * ctx.aspect, E.y - S.y) / bh;
  if (upper < P.minUpperArmBh) return { value: null, reason: "arm-toward-camera" };
  return null;
}

/** One live metric for one frame. */
export function computeMetric(id: LiveMetricId, l: Landmark[] | null, ctx: LiveContext): MetricValue {
  if (!l) return { value: null, reason: "not-visible" };
  if (!SOURCE_VIEWS[id].includes(ctx.view)) return { value: null, reason: "wrong-view" };
  const sd = sides(ctx);
  const bh = bodyHeight(l, ctx);
  const a = ctx.aspect;
  switch (id) {
    case "shoulder-arm-angle":
    case "arm-torso-angle": {
      const S = reliable(l, sd.arm.shoulder), E = reliable(l, sd.arm.elbow);
      const third = id === "shoulder-arm-angle" ? reliable(l, sd.offArm.shoulder) : reliable(l, sd.arm.hip);
      if (!S || !E || !third) return { value: null, reason: "not-visible" };
      if (!bh) return { value: null, reason: "no-scale" };
      const blocked = armGate(l, ctx, S, E, bh);
      if (blocked) return blocked;
      return { value: jointAngleDeg(third, S, E, a) };
    }
    case "plant-foot-direction": {
      const heel = reliable(l, sd.plant.heel), toe = reliable(l, sd.plant.toe);
      if (!heel || !toe) return { value: null, reason: "not-visible" };
      if (!bh) return { value: null, reason: "no-scale" };
      const toeSide = rearToeSide(ctx.style, ctx.handedness);
      const r = footAngleFrame(heel, toe, {
        view: ctx.view === "rear" ? "rear" : "front-oblique",
        dir: null,
        depthUp: ctx.view === "rear" ? 1 : -1,
        toeSide: ctx.view === "rear" ? toeSide : ((-toeSide) as 1 | -1),
        aspect: a,
        footLength: LIVE_METRIC_PARAMS.footLengthBodyHeights * bh,
      });
      if (!r) return { value: null, reason: "not-visible" };
      if (r.wrongSide) return { value: null, reason: "direction-unclear" };
      if (r.signUnclear && Math.abs(r.value - 90) > LIVE_METRIC_PARAMS.footUnclearMaxOffDeg) return { value: null, reason: "direction-unclear" };
      return { value: r.value };
    }
    case "plant-knee-angle": {
      const H = reliable(l, sd.plant.hip), K = reliable(l, sd.plant.knee), A = reliable(l, sd.plant.ankle);
      if (!H || !K || !A) return { value: null, reason: "not-visible" };
      return { value: jointAngleDeg(H, K, A, a) };
    }
    case "plant-knee-ahead": {
      if (ctx.targetDir === null) return { value: null, reason: "no-target" };
      const K = reliable(l, sd.plant.knee), A = reliable(l, sd.plant.ankle);
      if (!K || !A) return { value: null, reason: "not-visible" };
      if (!bh) return { value: null, reason: "no-scale" };
      return { value: ((K.x - A.x) * a * ctx.targetDir) / bh };
    }
    case "knee-angle":
      return kneeAngle(l, a);
    case "trunk-lean": {
      const sh = pairMid(l, LM.leftShoulder, LM.rightShoulder), hp = pairMid(l, LM.leftHip, LM.rightHip);
      if (!sh || !hp) return { value: null, reason: "not-visible" };
      return { value: Math.abs(leanFromVerticalDeg(hp, sh, a)) };
    }
    case "knee-width-ratio": {
      const lk = reliable(l, LM.leftKnee), rk = reliable(l, LM.rightKnee), la = reliable(l, LM.leftAnkle), ra = reliable(l, LM.rightAnkle);
      if (!lk || !rk || !la || !ra) return { value: null, reason: "not-visible" };
      if (!bh) return { value: null, reason: "no-scale" };
      const ankles = Math.abs(la.x - ra.x) * a;
      if (ankles / bh < LIVE_METRIC_PARAMS.minAnkleSpreadBh) return { value: null, reason: "turned" };
      return { value: (Math.abs(lk.x - rk.x) * a) / ankles };
    }
  }
}

/** Midpoint of a left/right pair; falls back to the one reliable point (side-on views hide one). */
function pairMid(l: Landmark[], i: number, j: number): Point2 | null {
  const p = reliable(l, i), q = reliable(l, j);
  if (p && q) return mid(p, q);
  return p ?? q ?? null;
}

/** Mean knee angle of the reliable legs (side-on, one leg may be hidden). */
function kneeAngle(l: Landmark[], aspect: number): MetricValue {
  const vals: number[] = [];
  for (const s of ["left", "right"] as const) {
    const sl = sideLandmarks(s);
    const H = reliable(l, sl.hip), K = reliable(l, sl.knee), A = reliable(l, sl.ankle);
    if (H && K && A) vals.push(jointAngleDeg(H, K, A, aspect));
  }
  if (vals.length === 0) return { value: null, reason: "not-visible" };
  return { value: vals.reduce((s, v) => s + v, 0) / vals.length };
}

/** Rep-counter signal for one frame, or null when it can't be read. */
export function computeSignal(id: LiveSignalId, l: Landmark[] | null, ctx: LiveContext): number | null {
  if (!l) return null;
  const sd = sides(ctx);
  const bh = bodyHeight(l, ctx);
  switch (id) {
    case "hand-forward": {
      // Throwing wrist position along the target line relative to the middle of the shoulders:
      // negative = reached back, ≈0 = by the chest (pocket), positive = out toward the target.
      if (ctx.targetDir === null || !bh) return null;
      const W = reliable(l, sd.arm.wrist), ls = reliable(l, LM.leftShoulder), rs = reliable(l, LM.rightShoulder);
      if (!W || !ls || !rs) return null;
      return ((W.x - (ls.x + rs.x) / 2) * ctx.aspect * ctx.targetDir) / bh;
    }
    case "stride-width": {
      const p = reliable(l, sd.plant.ankle), t = reliable(l, sd.trail.ankle);
      if (!p || !t || !bh) return null;
      return (Math.abs(p.x - t.x) * ctx.aspect) / bh;
    }
    case "shoulder-width":
      return shoulderWidthBh(l, ctx);
    case "hip-width":
      return hipWidthBh(l, ctx);
    case "knee-angle":
      return kneeAngle(l, ctx.aspect).value;
    case "hip-position": {
      // Hip midpoint across the picture in body-heights; signed toward the target when it's known.
      const hp = pairMid(l, LM.leftHip, LM.rightHip);
      if (!hp || !bh) return null;
      return (hp.x * ctx.aspect * (ctx.targetDir ?? 1)) / bh;
    }
  }
}

/** Interior angle at the middle role, 0–180°, or a reason when a point can't be seen. */
export function computeAngle(roles: readonly [JointRole, JointRole, JointRole], l: Landmark[] | null, ctx: LiveContext): MetricValue {
  if (!l) return { value: null, reason: "not-visible" };
  const pts = roles.map((r) => reliable(l, resolveRole(r, ctx.style, ctx.handedness)));
  if (pts.some((p) => !p)) return { value: null, reason: "not-visible" };
  const v = jointAngleDeg(pts[0]!, pts[1]!, pts[2]!, ctx.aspect);
  return Number.isFinite(v) ? { value: v } : { value: null, reason: "not-visible" };
}

const METRIC_SET = new Set<string>(["shoulder-arm-angle", "arm-torso-angle", "plant-foot-direction", "plant-knee-angle", "plant-knee-ahead", "knee-angle", "trunk-lean", "knee-width-ratio"]);

/** Any source (named metric, named signal or joint angle) for one frame. */
export function computeSource(src: SourceRef, l: Landmark[] | null, ctx: LiveContext): MetricValue {
  if (isAngleSource(src)) return computeAngle(src.angle, l, ctx);
  if (METRIC_SET.has(src)) return computeMetric(src as LiveMetricId, l, ctx);
  if (!l) return { value: null, reason: "not-visible" };
  if (!SOURCE_VIEWS[src].includes(ctx.view)) return { value: null, reason: "wrong-view" };
  if (src === "hand-forward" && ctx.targetDir === null) return { value: null, reason: "no-target" };
  const v = computeSignal(src as LiveSignalId, l, ctx);
  return v === null || !Number.isFinite(v) ? { value: null, reason: "not-visible" } : { value: v };
}

/** Midpoint of two body points in body-heights (x aspect-corrected), for sway. */
export function pointBh(l: Landmark[] | null, which: "hip-mid" | "shoulder-mid" | "head", ctx: LiveContext): Point2 | null {
  if (!l) return null;
  const bh = bodyHeight(l, ctx);
  if (!bh) return null;
  const p = which === "head" ? reliable(l, LM.nose) : which === "hip-mid" ? pairMid(l, LM.leftHip, LM.rightHip) : pairMid(l, LM.leftShoulder, LM.rightShoulder);
  return p ? { x: (p.x * ctx.aspect) / bh, y: p.y / bh } : null;
}

/**
 * Which raw-image direction the target seems to be in (side view), from the stance: the shoulder
 * and hip on the plant-foot side lead toward the target. Null when side-on cues are too weak.
 */
export function detectTargetDir(l: Landmark[] | null, ctx: Pick<LiveContext, "style" | "handedness" | "aspect">): 1 | -1 | null {
  if (!l) return null;
  const s = getThrowSides(ctx.style, ctx.handedness);
  const lead = sideLandmarks(s.plantFoot), back = sideLandmarks(s.plantFoot === "left" ? "right" : "left");
  let sum = 0, n = 0;
  for (const k of ["shoulder", "hip"] as const) {
    const p = reliable(l, lead[k]), q = reliable(l, back[k]);
    if (p && q) {
      sum += (p.x - q.x) * ctx.aspect;
      n++;
    }
  }
  if (n === 0) return null;
  const avg = sum / n;
  if (Math.abs(avg) < 0.02) return null;
  return avg > 0 ? 1 : -1;
}
