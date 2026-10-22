/**
 * Hip and shoulder turn, frame by frame ("body-turn-v1").
 *
 * The pose model gives every body point an image position (x, y) and a rough DEPTH guess (z: about
 * the same scale as x, origin at the hip midpoint, smaller = closer to the camera; noisy). Seen from
 * above, the hip line (and the shoulder line) is a vector on the ground plane. Its across-the-picture
 * part is x (× aspect, true size); its toward/away-from-camera part is z. From those two we get the
 * line's direction on the ground, and from the throw setup we turn that into OPENING TOWARD THE
 * TARGET:
 *
 *   0° = closed: the line runs along the target line, lead (plant-side) end toward the target
 *        (a backhand thrower side-on at the reach-back);
 *   90° = square: the line is across the target line, chest facing the target;
 *   > 90° = turned past square (normal after release); < 0° = coiled past closed.
 *
 * The lead end is the PLANT side for both styles (backhand: the throwing side; forehand: the other
 * side), from the style × handedness table. Which way "square" points comes from anatomy: the
 * thrower's right side is on the image right when seen from behind, on the image left from the front.
 *
 * How good is it, per camera view?
 * - rear / front-oblique ("good"): the line's sideways part is seen at true size in x (the 2D width,
 *   i.e. foreshortening), only the along-the-target part needs z. A front-oblique camera that is
 *   not on the target line adds a fixed offset to the angle (timing is unaffected).
 * - side ("rough"): the along-the-target part is seen in x, but the square-to-target part is all z,
 *   and from the side the far hip/shoulder is mostly hidden and partly guessed by the model.
 * - other views: not computed.
 *
 * Depth scale. MediaPipe tends to squash (or stretch) z. Per clip we pick ONE depth gain g so that
 * the lines keep a constant 3D length while they turn (least squares of x² + g²·z² = L² over all
 * frames of both lines). If z barely changes at all (no depth data, or a model that gives 0), depth
 * is "unusable" and callers fall back to 2D widths.
 *
 * Smoothing: the lead − trail x and z differences come from the shared smoothed landmark series
 * (signal/series.ts: ≤ 2-frame gaps bridged, ~40 ms centred moving average that never crosses a gap
 * or shifts events), and angular speed is their central difference. Per-frame quality (0–1) drops
 * with low visibility and when the line's 3D length disagrees with the clip's (a sign of depth noise).
 *
 * Pure and framework-free: the event detector, the measurements, the review chart and the live
 * coach all use THIS file (lineOpeningDeg is the one per-frame formula).
 */
import { getThrowSides, sideLandmarks } from "../pose/sides";
import { MIN_RELIABLE_VISIBILITY, type Landmark, type PoseFrame, type ThrowSetup } from "../pose/types";
import { derivative, extractLandmarkSeries, movingAverage, smoothingHalfWidth, smoothSeries, type SmoothedSeries } from "./series";

export const BODY_TURN_VERSION = "body-turn-v1";

/** Placeholder tuning (synthetic throws only; not yet checked on real clips). */
export const BODY_TURN_PARAMS = {
  /** Frames with both ends of a line seen, needed before a line's curve is reported. */
  minFrames: 10,
  /** The depth gain is kept within this range; outside it the depth scale is called uncertain. */
  minDepthGain: 0.5,
  maxDepthGain: 3,
  /** z is unusable when the lead − trail depth spread (5th–95th percentile, square units) is below this. */
  minDepthSpread: 0.01,
  /** A frame's quality falls to 0 when its 3D line length is off the clip's by this share. */
  lengthTolerance: 0.5,
  /** Clip-level: a median length error above this share means the depth is too noisy ("rough"). */
  roughLengthError: 0.2,
  /** …and above this, unusable. */
  maxLengthError: 0.4,
} as const;

export type TurnLine = "pelvis" | "torso";
export type TurnReliability = "good" | "rough" | "none";

/** Ground-plane directions as (x, depth) unit vectors in the picture, for one camera view. */
export interface TurnAxes {
  /** Toward the target. */
  target: readonly [number, number];
  /** Square to the target, toward the thrower's RIGHT when facing the target. */
  right: readonly [number, number];
  /** How well this view shows the turn. */
  reliability: Exclude<TurnReliability, "none">;
}

/**
 * Axes for a setup, or null when the view can't show the turn (other views; a side view without
 * an image-left/right target). Rear / front-oblique always assume the target is away from / toward
 * the camera, like the foot-angle method.
 */
export function turnAxes(setup: Pick<ThrowSetup, "view" | "targetDirection">): TurnAxes | null {
  switch (setup.view) {
    case "rear":
      return { target: [0, 1], right: [1, 0], reliability: "good" };
    case "front-oblique":
      return { target: [0, -1], right: [-1, 0], reliability: "good" };
    case "side":
      // Facing image-right, your right side is toward the camera (depth −); facing image-left, away.
      if (setup.targetDirection === "image-right") return { target: [1, 0], right: [0, -1], reliability: "rough" };
      if (setup.targetDirection === "image-left") return { target: [-1, 0], right: [0, 1], reliability: "rough" };
      return null;
    default:
      return null;
  }
}

/** Lead (plant-side) and trail landmarks of a line, and +1 when the lead side is the right side. */
export function turnLineLandmarks(setup: Pick<ThrowSetup, "style" | "handedness">, line: TurnLine): { lead: number; trail: number; leadIsRight: boolean } {
  const plant = getThrowSides(setup.style, setup.handedness).plantFoot;
  const lead = sideLandmarks(plant), trail = sideLandmarks(plant === "left" ? "right" : "left");
  return line === "pelvis"
    ? { lead: lead.hip, trail: trail.hip, leadIsRight: plant === "right" }
    : { lead: lead.shoulder, trail: trail.shoulder, leadIsRight: plant === "right" };
}

/**
 * THE per-frame formula. Opening toward the target (deg, −180…180) of a line whose lead − trail
 * vector is (dx, dDepth) in square units: dx = image-x difference × aspect, dDepth = z difference ×
 * aspect × depth gain. Null for a zero-length or non-finite vector.
 */
export function lineOpeningDeg(dx: number, dDepth: number, axes: TurnAxes, leadIsRight: boolean): number | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dDepth) || (dx === 0 && dDepth === 0)) return null;
  const along = dx * axes.target[0] + dDepth * axes.target[1];
  const square = (dx * axes.right[0] + dDepth * axes.right[1]) * (leadIsRight ? 1 : -1);
  return (Math.atan2(square, along) * 180) / Math.PI;
}

/** Opening of one line in ONE frame (live coach): no smoothing, depth gain 1 unless given. */
export function frameOpeningDeg(
  l: Landmark[] | null | undefined,
  setup: Pick<ThrowSetup, "style" | "handedness" | "view" | "targetDirection">,
  aspect: number,
  line: TurnLine,
  depthGain = 1,
): number | null {
  const axes = turnAxes(setup);
  if (!axes || !l || !(aspect > 0)) return null;
  const { lead, trail, leadIsRight } = turnLineLandmarks(setup, line);
  const a = l[lead], b = l[trail];
  if (!a || !b || a.visibility < MIN_RELIABLE_VISIBILITY || b.visibility < MIN_RELIABLE_VISIBILITY) return null;
  return lineOpeningDeg((a.x - b.x) * aspect, (a.z - b.z) * aspect * depthGain, axes, leadIsRight);
}

export interface LineTurn {
  /** Opening toward the target per frame (deg, smoothed, unwrapped so it never jumps by 360°). */
  deg: (number | null)[];
  /** Opening speed (deg/s, + = opening, − = closing / coiling). */
  velocityDps: (number | null)[];
  /** Per-frame quality 0–1 (visibility × depth consistency); null where there is no angle. */
  quality: (number | null)[];
  /** Typical 3D line length (square units), from the depth fit. */
  lengthSq: number | null;
  /** Median share by which a frame's 3D line length is off the typical one (depth noise). */
  lengthError: number | null;
}

export interface BodyTurn {
  version: typeof BODY_TURN_VERSION;
  frameIndex: number[];
  timeMs: number[];
  pelvis: LineTurn;
  torso: LineTurn;
  /** Pelvis − torso opening (deg): + = the hips are more open than the shoulders (the "X-factor"). */
  separationDeg: (number | null)[];
  /** Depth gain applied to z (1 = z used as given). */
  depthGain: number;
  /** "good" (rear / front-oblique), "rough" (side, or noisy depth), "none" (depth unusable). */
  reliability: TurnReliability;
  /** Plain-language notes on how reliable the curves are. */
  reasons: string[];
}

interface Raw {
  dx: (number | null)[];
  dz: (number | null)[];
  vis: (number | null)[];
}

function lineDiffs(sm: (lm: number) => SmoothedSeries, aspect: number, lead: number, trail: number): Raw {
  const a = sm(lead), b = sm(trail);
  const n = a.x.length;
  const out: Raw = { dx: [], dz: [], vis: [] };
  for (let i = 0; i < n; i++) {
    const ax = a.x[i], bx = b.x[i], az = a.z?.[i], bz = b.z?.[i];
    const ok = ax != null && bx != null && az != null && bz != null;
    out.dx.push(ok ? (ax - bx) * aspect : null);
    out.dz.push(ok ? (az - bz) * aspect : null);
    const va = a.visibility[i], vb = b.visibility[i];
    out.vis.push(ok && va != null && vb != null ? Math.min(va, vb) : null);
  }
  return out;
}

function percentile(v: number[], p: number): number {
  const s = [...v].sort((x, y) => x - y);
  const k = Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))));
  return s[k] as number;
}

function median(v: number[]): number | null {
  if (v.length === 0) return null;
  const s = [...v].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/** Joint least-squares depth gain: x² + g²·z² = L_line² for each line (own L, shared g). */
function fitDepthGain(lines: Raw[]): { g2: number | null } {
  let cov = 0, vr = 0;
  for (const r of lines) {
    const a: number[] = [], b: number[] = [];
    r.dx.forEach((x, i) => {
      const z = r.dz[i];
      if (x !== null && z != null) { a.push(x * x); b.push(z * z); }
    });
    if (a.length < 3) continue;
    const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
    for (let i = 0; i < a.length; i++) {
      cov += ((a[i] as number) - ma) * ((b[i] as number) - mb);
      vr += ((b[i] as number) - mb) ** 2;
    }
  }
  if (!(vr > 0)) return { g2: null };
  return { g2: -cov / vr };
}

/** Removes 360° jumps between consecutive (non-null) samples. */
export function unwrapDeg(v: (number | null)[]): (number | null)[] {
  const out: (number | null)[] = [];
  let prev: number | null = null;
  for (const x of v) {
    if (x === null) { out.push(null); continue; }
    let y = x;
    if (prev !== null) {
      while (y - prev > 180) y -= 360;
      while (y - prev < -180) y += 360;
    }
    out.push(y);
    prev = y;
  }
  return out;
}

function lineTurn(r: Raw, axes: TurnAxes, leadIsRight: boolean, gain: number, timeMs: number[], fps: number): LineTurn {
  const P = BODY_TURN_PARAMS;
  const n = r.dx.length;
  const lens: number[] = [];
  const len3d: (number | null)[] = r.dx.map((x, i) => {
    const z = r.dz[i];
    if (x === null || z == null) return null;
    const L = Math.hypot(x, z * gain);
    lens.push(L);
    return L;
  });
  const typical = lens.length >= P.minFrames ? median(lens) : null;
  const raw: (number | null)[] = [];
  const quality: (number | null)[] = [];
  const errs: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = r.dx[i], z = r.dz[i];
    const a = typical !== null && x != null && z != null ? lineOpeningDeg(x, z * gain, axes, leadIsRight) : null;
    raw.push(a);
    if (a === null || typical === null) { quality.push(null); continue; }
    const err = Math.abs((len3d[i] as number) - typical) / typical;
    errs.push(err);
    const vis = r.vis[i] ?? 0;
    const visQ = Math.min(1, Math.max(0, (vis - MIN_RELIABLE_VISIBILITY) / 0.3));
    const lenQ = Math.min(1, Math.max(0, 1 - err / P.lengthTolerance));
    quality.push(visQ * lenQ);
  }
  const deg = unwrapDeg(raw);
  return {
    deg,
    // Speed is smoothed once more (same ~40 ms centred window): a difference of noisy depth guesses is
    // much jumpier than the angle itself, and a centred window does not shift the curve in time.
    velocityDps: movingAverage(derivative(deg, timeMs, fps), smoothingHalfWidth(fps)),
    quality,
    lengthSq: typical,
    lengthError: median(errs),
  };
}

/**
 * Per-frame hip and shoulder turn for a clip. `frames` must be on the real-world clock with `fps`
 * the capture rate (as for the event detectors). Pass `smoothed` (e.g. DetectContext.smoothed) to
 * reuse already-smoothed landmark series; otherwise they are built here the same way. Returns null
 * when the view can't show the turn or the frame rate / aspect ratio is unusable.
 */
export function bodyTurnSeries(
  frames: PoseFrame[],
  setup: ThrowSetup,
  fps: number,
  aspect: number,
  smoothed?: (landmark: number) => SmoothedSeries,
): BodyTurn | null {
  const axes = turnAxes(setup);
  if (!axes || !(fps > 0) || !(aspect > 0) || frames.length === 0) return null;
  const P = BODY_TURN_PARAMS;
  let sm = smoothed;
  if (!sm) {
    const sorted = [...frames].sort((a, b) => a.frameIndex - b.frameIndex);
    const cache = new Map<number, SmoothedSeries>();
    sm = (lm: number) => {
      let s = cache.get(lm);
      if (!s) { s = smoothSeries(extractLandmarkSeries(sorted, lm), fps); cache.set(lm, s); }
      return s;
    };
  }
  const pl = turnLineLandmarks(setup, "pelvis"), tl = turnLineLandmarks(setup, "torso");
  const hips = lineDiffs(sm, aspect, pl.lead, pl.trail), shoulders = lineDiffs(sm, aspect, tl.lead, tl.trail);
  const base = sm(pl.lead);
  const timeMs = base.timeMs, frameIndex = base.frameIndex;
  const reasons: string[] = [];

  // Is there any depth signal at all?
  const allDz = [...hips.dz, ...shoulders.dz].filter((v): v is number => v !== null && v !== undefined);
  const spread = allDz.length >= P.minFrames ? percentile(allDz, 0.95) - percentile(allDz, 0.05) : 0;
  let depthUsable = spread >= P.minDepthSpread;
  if (!depthUsable) reasons.push("The pose model gave no usable depth for the hips and shoulders, so the turn can't be followed frame by frame.");

  let gain = 1;
  if (depthUsable) {
    const { g2 } = fitDepthGain([hips, shoulders]);
    if (g2 === null || !(g2 > 0)) {
      reasons.push("The depth scale couldn't be worked out from this clip, so depth is used as the model gave it.");
    } else {
      const g = Math.sqrt(g2);
      gain = Math.min(P.maxDepthGain, Math.max(P.minDepthGain, g));
      if (g !== gain) reasons.push("The depth scale looked unusual in this clip, so the turn angles are rough.");
    }
  }
  const pelvis = lineTurn(hips, axes, pl.leadIsRight, gain, timeMs, fps);
  const torso = lineTurn(shoulders, axes, tl.leadIsRight, gain, timeMs, fps);
  const separationDeg = pelvis.deg.map((p, i) => {
    const t = torso.deg[i];
    return p !== null && t !== null && t !== undefined ? p - t : null;
  });

  let reliability: TurnReliability = axes.reliability;
  const errors = [pelvis.lengthError, torso.lengthError].filter((v): v is number => v !== null);
  const worst = errors.length ? Math.max(...errors) : null;
  if (depthUsable && pelvis.lengthSq === null) {
    depthUsable = false;
    reasons.push("The hips were not seen clearly in enough frames to follow their turn.");
  } else if (depthUsable && worst !== null && worst > P.maxLengthError) {
    depthUsable = false;
    reasons.push("The depth guesses for the hips and shoulders were too jumpy to follow the turn.");
  } else if (depthUsable && worst !== null && worst > P.roughLengthError) {
    reliability = "rough";
    reasons.push("The depth guesses were jumpy, so the turn curves are rough.");
  }
  if (!depthUsable) reliability = "none";
  if (setup.view === "side") reasons.push("From the side, the turn relies mostly on the model's depth guess and the far hip is partly hidden, so treat it as rough. A rear or front-oblique view is better.");
  if (setup.view === "front-oblique") reasons.push("A front-oblique camera that isn't on the target line shifts every angle by the same amount; the timing is unaffected.");

  return { version: BODY_TURN_VERSION, frameIndex, timeMs, pelvis, torso, separationDeg, depthGain: gain, reliability, reasons };
}
