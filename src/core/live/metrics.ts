/**
 * Per-frame live measurements and rep signals. Pure functions of one frame's landmarks.
 *
 * All angles are 2D (in the picture), aspect-corrected, using the body sides from the
 * style × handedness table (core/pose/sides.ts). They are ESTIMATES of 3D angles; each metric
 * refuses to give a number (returns a BlockReason) when the camera view can't show it reliably,
 * instead of producing a number that would only be noise.
 */
import { jointAngleDeg, leanFromVerticalDeg, lineAngleDeg, type Point2 } from "../geometry/angles";
import { ARM_ANGLE_PARAMS } from "../measurements/ctx";
import { FOOT_ANGLE_PARAMS, footAngleFrame, rearToeSide } from "../measurements/footAngle";
import { getThrowSides, sideLandmarks } from "../pose/sides";
import { LM, MIN_RELIABLE_VISIBILITY, type Landmark } from "../pose/types";
import { resolveRole } from "./framing";
import {
  isAngleSource,
  LIVE_METRIC_IDS,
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
 * Rear view: the back must turn toward the camera far enough that the shoulder line is no longer
 * edge-on (the same limit Video Analysis uses). The setup width isn't used there: from behind the
 * person usually stands side-on during setup, so it says nothing about their full width.
 */
function armGate(l: Landmark[], ctx: LiveContext, S: Pt, E: Pt, bh: number): MetricValue | null {
  const sw = shoulderWidthBh(l, ctx);
  if (sw === null) return { value: null, reason: "not-visible" };
  const P = LIVE_METRIC_PARAMS;
  if (ctx.view === "rear") {
    if (sw < LINE_METRIC_PARAMS.rearArmMinShoulderWidthBh) return { value: null, reason: "turned" };
    return armToCamera(S, E, bh, ctx.aspect);
  }
  if (sw < P.minShoulderWidthBh) return { value: null, reason: "turned" };
  if (ctx.maxShoulderWidth && sw < P.minShoulderWidthFraction * ctx.maxShoulderWidth) return { value: null, reason: "turned" };
  return armToCamera(S, E, bh, ctx.aspect);
}

/** The upper arm looks too short: it points at (or away from) the camera. */
function armToCamera(S: Pt, E: Pt, bh: number, aspect: number): MetricValue | null {
  const upper = Math.hypot((E.x - S.x) * aspect, E.y - S.y) / bh;
  return upper < LIVE_METRIC_PARAMS.minUpperArmBh ? { value: null, reason: "arm-toward-camera" } : null;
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
    case "disc-line":
    case "facing-target":
    case "shoulder-tilt":
    case "head-ahead-of-plant":
    case "wrist-roll":
      return lineMetric(id, l, ctx, bh);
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

const METRIC_SET = new Set<string>(LIVE_METRIC_IDS);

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
  const p = which === "head" ? headPoint(l, ctx.view) : which === "hip-mid" ? pairMid(l, LM.leftHip, LM.rightHip) : pairMid(l, LM.leftShoulder, LM.rightShoulder);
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

// ---------------------------------------------------------------------------------------------
// Lines and angles held through the throw (mostly for rear-view drills)
// ---------------------------------------------------------------------------------------------

/** Placeholder tuning (untested on real clips). */
export const LINE_METRIC_PARAMS = {
  /** Square-on shoulder width (body-heights) assumed when setup didn't see the shoulders square-on. */
  fullShoulderWidthBh: 0.18,
  /** Rear-view arm angles: a shoulder line narrower than this (bh) is edge-on (Video Analysis' limit). */
  rearArmMinShoulderWidthBh: ARM_ANGLE_PARAMS.edgeOnShoulderBodyHeights,
  /** Side-view facing-target: the nose must sit this far (bh) toward or away from the target to tell opening from coiling… */
  facingNoseMinBh: 0.02,
  /** …unless the turn is this small (deg), where the direction hardly matters. */
  facingUnclearMaxDeg: 30,
  /** Shoulder tilt: the shoulder line must look at least this fraction of its square-on width (a narrower line exaggerates the tilt). */
  tiltMinWidthFraction: 0.7,
  /** Wrist roll: an index-to-pinky knuckle line shorter than this (bh) means the hand is seen edge-on. */
  minHandSpanBh: 0.025,
} as const;

const NOT_VISIBLE: MetricValue = { value: null, reason: "not-visible" };
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));
const toDeg = (r: number) => (r * 180) / Math.PI;

/**
 * The head: the nose, or (rear view only) the middle of the ears, because from behind the nose is
 * often hidden. Other views keep to the nose so a window never mixes two different points.
 */
export function headPoint(l: Landmark[], view: LiveContext["view"]): Point2 | null {
  const n = reliable(l, LM.nose);
  if (n || view !== "rear") return n;
  const a = reliable(l, LM.leftEar), b = reliable(l, LM.rightEar);
  return a && b ? mid(a, b) : (a ?? b ?? null);
}

/** Square-on shoulder width (bh): the widest setup saw, if that looked square-on; else the assumed width. */
function fullShoulderWidth(ctx: LiveContext): number {
  const m = ctx.maxShoulderWidth;
  return m !== null && m >= LIVE_METRIC_PARAMS.minShoulderWidthBh ? m : LINE_METRIC_PARAMS.fullShoulderWidthBh;
}

/**
 * Tilt of the line p → q from horizontal, −90…90°, + when q is higher. Uses lineAngleDeg, folded so
 * it doesn't matter which side of p q is on (so a mirrored, opposite-handed thrower reads the same).
 */
export function tiltFromHorizontalDeg(p: Point2, q: Point2, aspect: number): number {
  const a = lineAngleDeg(p, q, aspect);
  return a > 90 ? 180 - a : a < -90 ? -180 - a : a;
}

/**
 * How far the shoulders have turned toward the target, degrees: 0 = side-on, 90 = chest square to
 * the target, negative = turned away (coiled). The same meaning in every view:
 * - rear / front: from the signed shoulder width (a back turned to a rear camera has the RIGHT
 *   shoulder on image-right, whatever the style), as asin(width ÷ square-on width). A front camera
 *   off to the side (front-oblique) adds its own angle to the reading.
 * - side (chest to the phone when side-on): acos(width ÷ square-on width); opening and coiling
 *   look the same width, so the sign comes from the nose pointing toward or away from the target.
 *   Without a target side it gives the size of the turn only (never negative).
 */
function facingTarget(l: Landmark[], ctx: LiveContext, bh: number): MetricValue {
  const ls = reliable(l, LM.leftShoulder), rs = reliable(l, LM.rightShoulder);
  if (!ls || !rs) return NOT_VISIBLE;
  const P = LINE_METRIC_PARAMS, a = ctx.aspect, full = fullShoulderWidth(ctx);
  if (ctx.view !== "side") {
    const s = ctx.view === "rear" ? 1 : -1;
    return { value: toDeg(Math.asin(clamp1(((rs.x - ls.x) * a * s) / bh / full))) };
  }
  const size = toDeg(Math.acos(clamp1((Math.abs(ls.x - rs.x) * a) / bh / full)));
  if (ctx.targetDir === null) return { value: size };
  const n = reliable(l, LM.nose);
  const lead = n ? ((n.x - (ls.x + rs.x) / 2) * a * ctx.targetDir) / bh : 0;
  if (Math.abs(lead) < P.facingNoseMinBh) return size <= P.facingUnclearMaxDeg ? { value: size } : { value: null, reason: "direction-unclear" };
  return { value: lead > 0 ? size : -size };
}

type LineMetricId = "disc-line" | "facing-target" | "shoulder-tilt" | "head-ahead-of-plant" | "wrist-roll";

/** The line metrics (see LIVE_METRIC_IDS). `bh` = body scale for this frame. */
function lineMetric(id: LineMetricId, l: Landmark[], ctx: LiveContext, bh: number | null): MetricValue {
  if (!bh) return { value: null, reason: "no-scale" };
  const sd = sides(ctx);
  const a = ctx.aspect;
  switch (id) {
    case "disc-line": {
      // Rear view, camera on the target line: the line runs straight up the picture through the
      // hips (you stand on it). + = toward the side your back faces when side-on (the disc swings
      // out behind you), − = the chest side.
      const W = reliable(l, sd.arm.wrist), hp = pairMid(l, LM.leftHip, LM.rightHip);
      if (!W || !hp) return NOT_VISIBLE;
      const back = -rearToeSide(ctx.style, ctx.handedness);
      return { value: ((W.x - hp.x) * a * back) / bh };
    }
    case "facing-target":
      return facingTarget(l, ctx, bh);
    case "shoulder-tilt": {
      // + = the lead (non-throwing) shoulder higher than the throwing shoulder.
      const T = reliable(l, sd.arm.shoulder), O = reliable(l, sd.offArm.shoulder);
      if (!T || !O) return NOT_VISIBLE;
      if ((Math.abs(T.x - O.x) * a) / bh < LINE_METRIC_PARAMS.tiltMinWidthFraction * fullShoulderWidth(ctx)) return { value: null, reason: "turned" };
      return { value: tiltFromHorizontalDeg(T, O, a) };
    }
    case "head-ahead-of-plant": {
      // Side view: the head along the target line vs the plant foot's toes. − = behind the ball of the foot.
      if (ctx.targetDir === null) return { value: null, reason: "no-target" };
      const H = headPoint(l, ctx.view), toe = reliable(l, sd.plant.toe);
      if (!H || !toe) return NOT_VISIBLE;
      return { value: ((H.x - toe.x) * a * ctx.targetDir) / bh };
    }
    case "wrist-roll": {
      // LOW CONFIDENCE: tilt of the knuckle line (pinky → index) from horizontal; + = index side higher.
      const left = getThrowSides(ctx.style, ctx.handedness).throwingArm === "left";
      const I = reliable(l, left ? LM.leftIndex : LM.rightIndex);
      const K = reliable(l, left ? LM.leftPinky : LM.rightPinky);
      const Th = reliable(l, left ? LM.leftThumb : LM.rightThumb);
      if (!I || !K || !Th) return NOT_VISIBLE;
      const dist = (p: Point2, q: Point2) => Math.hypot((p.x - q.x) * a, p.y - q.y);
      if (dist(I, K) / bh < LINE_METRIC_PARAMS.minHandSpanBh) return { value: null, reason: "turned" };
      // The thumb sits on the index side of the hand; nearer the pinky means the points are muddled.
      if (dist(Th, I) > dist(Th, K)) return { value: null, reason: "too-noisy" };
      return { value: tiltFromHorizontalDeg(K, I, a) };
    }
  }
}
