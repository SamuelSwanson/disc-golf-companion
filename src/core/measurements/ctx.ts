/**
 * Shared context and builder for measurement calculators (single-frame ones in compute.ts and
 * window ones in windowMeasures.ts). Internal to src/core/measurements.
 */
import type { DetectedEvent, ThrowEventType } from "../events/types";
import { THROW_EVENT_LABELS } from "../events/types";
import { pickPowerPocketEvent } from "../events/powerPocket";
import { apparentFootLength, FOOT_ANGLE_PARAMS, footAngleFrame, rearToeSide, type FootAngleFrame, type FootAngleGeometry } from "./footAngle";
import { jointAngleDeg, type Point2 } from "../geometry/angles";
import { setupLandmarks } from "../pose/sides";
import { MIN_RELIABLE_VISIBILITY, LM, type CameraView, type Landmark, type PoseFrame, type ThrowSetup } from "../pose/types";
import type { BodyScale } from "../signal/bodyScale";
import { MEASUREMENT_CATALOG, type MeasurementId } from "./catalog";
import { applyEventCap, applyVisibilityCap, QualityTracker } from "./quality";
import type { Measurement, MeasurementKind } from "./types";

export interface Ctx {
  frames: PoseFrame[];
  setup: ThrowSetup;
  fps: number;
  aspect: number;
  aspectSupplied: boolean;
  body: BodyScale | null;
  lm: ReturnType<typeof setupLandmarks>;
  events: Map<ThrowEventType, { event: DetectedEvent; idx: number }>;
  /** +1 if the target is image-right, −1 image-left, null otherwise. */
  dir: 1 | -1 | null;
  /** Event types the user explicitly cleared (and did not mark again). */
  cleared: Set<ThrowEventType>;
}

export function reliable(l: Landmark | undefined): l is Landmark {
  return !!l && l.visibility >= MIN_RELIABLE_VISIBILITY && Number.isFinite(l.x) && Number.isFinite(l.y);
}

export function indexOfFrame(frames: PoseFrame[], frameIndex: number): number | null {
  let best: number | null = null, bestD = Infinity;
  frames.forEach((f, i) => {
    const d = Math.abs(f.frameIndex - frameIndex);
    if (d < bestD) { bestD = d; best = i; }
  });
  return bestD <= 1 ? best : null;
}

export function medianOf(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/** Midpoint of two landmarks, or the one that is reliable if only one is. */
export function midAvailable(l: Landmark[], a: number, b: number): (Point2 & { vis: number }) | null {
  const la = l[a], lb = l[b];
  const ra = reliable(la), rb = reliable(lb);
  if (ra && rb) return { x: (la.x + lb.x) / 2, y: (la.y + lb.y) / 2, vis: (la.visibility + lb.visibility) / 2 };
  if (ra) return { x: la.x, y: la.y, vis: la.visibility };
  if (rb) return { x: lb.x, y: lb.y, vis: lb.visibility };
  return null;
}

export type PerFrame = (l: Landmark[]) => { value: number; vis: number } | null;

export interface Sample { value: number; vis: number; used: number; idx: number }

/** Median of a per-frame quantity over idx−1..idx+1; needs ≥ 2 reliable frames (or all, at clip edges). */
export function sampleAround(ctx: Ctx, idx: number, fn: PerFrame): Sample | null {
  const vals: number[] = [], vis: number[] = [];
  let windowSize = 0;
  for (let i = idx - 1; i <= idx + 1; i++) {
    const f = ctx.frames[i];
    if (!f) continue;
    windowSize++;
    if (!f.landmarks) continue;
    const r = fn(f.landmarks);
    if (r && Number.isFinite(r.value)) { vals.push(r.value); vis.push(r.vis); }
  }
  if (vals.length < Math.min(2, windowSize) || vals.length === 0) return null;
  return { value: medianOf(vals), vis: vis.reduce((a, b) => a + b, 0) / vis.length, used: vals.length, idx };
}

export function joint(ctx: Ctx, a: number, b: number, c: number): PerFrame {
  return (l) => {
    const pa = l[a], pb = l[b], pc = l[c];
    if (!reliable(pa) || !reliable(pb) || !reliable(pc)) return null;
    const v = jointAngleDeg(pa, pb, pc, ctx.aspect);
    return Number.isFinite(v) ? { value: v, vis: Math.min(pa.visibility, pb.visibility, pc.visibility) } : null;
  };
}

export class Builder {
  readonly q = new QualityTracker();
  value: number | null = null;
  frameRange: [number, number] | null = null;
  constructor(readonly ctx: Ctx, readonly id: MeasurementId, readonly kind: MeasurementKind, readonly methodId: string) {
    const views = MEASUREMENT_CATALOG[id].views as readonly CameraView[];
    if (views[0] !== ctx.setup.view) this.q.cap("moderate", `Best measured from the ${views[0]} view (this clip: ${ctx.setup.view}).`);
  }
  geometry(): this {
    if (!this.ctx.aspectSupplied) this.q.cap("low", "Video aspect ratio was not supplied, so angles and distances assume a square frame and may be distorted.");
    return this;
  }
  needEvent(type: ThrowEventType): { event: DetectedEvent; idx: number } | null {
    const e = this.ctx.events.get(type);
    if (!e) {
      this.q.cap("insufficient", `${THROW_EVENT_LABELS[type]} is not marked — mark it to get this value.`);
      return null;
    }
    applyEventCap(this.q, e.event);
    return e;
  }
  needBody(): BodyScale | null {
    if (!this.ctx.body) {
      this.q.cap("insufficient", "Body size could not be measured (nose and both ankles not reliably visible in enough frames).");
      return null;
    }
    if (this.ctx.body.framesUsed < 10) this.q.cap("moderate", `Body size estimated from only ${this.ctx.body.framesUsed} frames.`);
    return this.ctx.body;
  }
  needDirection(): 1 | -1 | null {
    if (this.ctx.dir === null) this.q.cap("insufficient", "Target direction must be image-left or image-right for this measurement.");
    return this.ctx.dir;
  }
  fastPhase(): this {
    const fps = this.ctx.fps;
    if (fps < 60) this.q.cap("low", `At ${fps} fps the arm moves a long way between frames near release, and blur is likely.`);
    else if (fps < 120) this.q.cap("moderate", `At ${fps} fps the arm can move noticeably between frames near release.`);
    return this;
  }
  slowPhase(): this {
    if (this.ctx.fps < 24) this.q.cap("low", `Very low frame rate (${this.ctx.fps} fps).`);
    return this;
  }
  sample(s: Sample | null, what: string): Sample | null {
    if (!s) {
      this.q.cap("insufficient", `${what} not reliably visible around this frame.`);
      return null;
    }
    applyVisibilityCap(this.q, s.vis, what);
    if (s.used < 3) this.q.note(`Based on ${s.used} of 3 frames around the event.`);
    return s;
  }
  build(): Measurement {
    const cat = MEASUREMENT_CATALOG[this.id];
    const insufficient = this.q.insufficient || this.value === null || !Number.isFinite(this.value);
    return {
      id: this.id,
      label: cat.label,
      value: insufficient ? null : this.value,
      unit: cat.unit,
      kind: this.kind,
      quality: insufficient ? "insufficient" : this.q.level,
      qualityReasons: this.q.reasons,
      methodId: this.methodId,
      view: this.ctx.setup.view,
      frameRange: this.frameRange,
    };
  }
}

export function frameNo(ctx: Ctx, idx: number): number {
  return (ctx.frames[idx] as PoseFrame).frameIndex;
}

/** Placeholder tuning for the upper-arm angle estimates (shoulder-arm-angle-2d-v1, arm-torso-angle-2d-v1). */
export const ARM_ANGLE_PARAMS = {
  /** Without a marked release, the pull window ends this long after the power pocket (s). */
  pullAfterPocketS: 0.15,
  /** Frames whose landmarks average below this visibility are ignored when looking for the minimum. */
  minPullVisibility: 0.6,
  /** Lead (non-throwing) shoulder visibility below this caps the shoulder-arm angle at "low". */
  leadShoulderMinVisibility: 0.6,
  /** Side view: shoulder line at least this fraction of its widest in the clip counts as "facing the camera"… */
  wideShoulderFraction: 0.6,
  /** …provided that widest apparent width is itself at least this many body heights (a real front/back-on view). */
  wideShoulderMinBodyHeights: 0.12,
  /** Shoulder line shorter than this (body heights) is nearly edge-on: its direction is unreliable. */
  edgeOnShoulderBodyHeights: 0.08,
} as const;

/** Quality reason shown whenever one of these angles comes from a side-view clip. */
export const SIDE_VIEW_ARM_ANGLE_REASON =
  "From a side view this angle opens toward/away from the camera, so the app sees only part of it — a rear-view clip gives a better reading.";

export interface FootSeries {
  g: FootAngleGeometry;
  /** Per array index: the per-frame reading, or null when heel/toe weren't reliably seen. */
  at: Array<(FootAngleFrame & { vis: number }) | null>;
  calibrated: boolean;
}

export function footSeries(ctx: Ctx, b: Builder, body: BodyScale): FootSeries | null {
  const { view, targetDirection } = ctx.setup;
  let dir: 1 | -1 | null = null;
  let depthUp: 1 | -1 = 1;
  if (view === "side") {
    dir = b.needDirection();
    if (dir === null) return null;
  } else if (targetDirection === "away-from-camera" || targetDirection === "toward-camera") {
    depthUp = targetDirection === "away-from-camera" ? 1 : -1;
  } else {
    depthUp = view === "rear" ? 1 : -1;
    b.q.note(view === "rear" ? "Assumed the target is straight away from the camera (rear view)." : "Assumed the target is roughly toward the camera (front-oblique view).");
  }
  const assumed = FOOT_ANGLE_PARAMS.footLengthBodyHeights * body.value;
  // The feet's true-size component can't be longer than the foot: the longest seen raises the assumption.
  const longest: number[] = [];
  for (const f of ctx.frames) {
    const l = f.landmarks;
    if (!l) continue;
    let best = 0;
    for (const s of [ctx.lm.plant, ctx.lm.trailLeg]) {
      const h = l[s.heel], t = l[s.toe];
      if (reliable(h) && reliable(t)) best = Math.max(best, apparentFootLength(h, t, ctx.aspect));
    }
    if (best > 0) longest.push(best);
  }
  longest.sort((x, y) => x - y);
  const observed = longest.length >= 5 ? (longest[Math.min(longest.length - 1, Math.floor(FOOT_ANGLE_PARAMS.calibrationPercentile * (longest.length - 1)))] as number) : 0;
  const footLength = Math.max(assumed, observed);
  const g: FootAngleGeometry = {
    view,
    dir,
    depthUp,
    toeSide: (depthUp * rearToeSide(ctx.setup.style, ctx.setup.handedness)) as 1 | -1,
    aspect: ctx.aspect,
    footLength,
  };
  const at = ctx.frames.map((f) => {
    const l = f.landmarks;
    const h = l?.[ctx.lm.plant.heel], t = l?.[ctx.lm.plant.toe];
    if (!reliable(h) || !reliable(t)) return null;
    const r = footAngleFrame(h, t, g);
    return r ? { ...r, vis: Math.min(h.visibility, t.visibility) } : null;
  });
  return { g, at, calibrated: observed > assumed * 1.1 };
}

/** Median reading over array indices [from, to]; null with fewer than `minFrames` usable frames. */
export function footMedian(fs: FootSeries, from: number, to: number, minFrames: number) {
  const rows = fs.at.slice(Math.max(0, from), to + 1).filter((x): x is NonNullable<typeof x> => x !== null);
  if (rows.length < minFrames || rows.length === 0) return null;
  const share = (p: (r: (typeof rows)[number]) => boolean) => rows.filter(p).length / rows.length;
  return {
    value: medianOf(rows.map((r) => r.value)),
    vis: rows.reduce((a, r) => a + r.vis, 0) / rows.length,
    used: rows.length,
    total: Math.min(fs.at.length - 1, to) - Math.max(0, from) + 1,
    signUnclear: share((r) => r.signUnclear) > 0.5,
    wrongSide: share((r) => r.wrongSide) > 0.5,
    tooLong: share((r) => r.ratio > FOOT_ANGLE_PARAMS.maxRatio) > 0.5,
  };
}

/** Apparent shoulder width (aspect-corrected, image-height units). */
export function shoulderWidth(ctx: Ctx): PerFrame {
  return (l) => {
    const a = l[LM.leftShoulder], c = l[LM.rightShoulder];
    if (!reliable(a) || !reliable(c)) return null;
    return { value: Math.hypot((a.x - c.x) * ctx.aspect, a.y - c.y), vis: Math.min(a.visibility, c.visibility) };
  };
}

/** Widest apparent shoulder width in the clip (median of 3 around each frame, so one noisy frame can't set it). */
export function maxShoulderWidth(ctx: Ctx): number | null {
  const fn = shoulderWidth(ctx);
  let best: number | null = null;
  for (let i = 0; i < ctx.frames.length; i++) {
    const s = sampleAround(ctx, i, fn);
    if (s && (best === null || s.value > best)) best = s.value;
  }
  return best;
}

/** Mean RAW visibility of one landmark over array indices [from, to] (missing frames count as 0). */
export function meanRawVisibility(ctx: Ctx, lmIdx: number, from: number, to: number): number {
  let sum = 0, n = 0;
  for (let i = Math.max(0, from); i <= Math.min(ctx.frames.length - 1, to); i++) {
    const l = ctx.frames[i]?.landmarks?.[lmIdx];
    sum += l && Number.isFinite(l.visibility) ? l.visibility : 0;
    n++;
  }
  return n ? sum / n : 0;
}

/**
 * Power-pocket frame (pickPowerPocketEvent): a hand-marked power pocket; else a hand-marked upper-arm
 * acceleration (older analyses used it as the pocket); else the power-pocket estimate; else the
 * arm-acceleration estimate; else elbow extension.
 */
export function powerPocket(ctx: Ctx, b: Builder): { event: DetectedEvent; idx: number } | null {
  const picked = pickPowerPocketEvent([...ctx.events.values()].map((v) => v.event));
  const e = picked ? ctx.events.get(picked.event.type) : undefined;
  if (!picked || !e) {
    b.q.cap("insufficient", "The power pocket is not marked — mark it to get this value.");
    return null;
  }
  applyEventCap(b.q, e.event);
  if (picked.fallback === "arm-acceleration")
    b.q.note(
      e.event.status === "manual"
        ? "Your marked upper-arm acceleration was used as the power pocket (mark the power pocket itself to use that instead)."
        : "The power pocket wasn't found, so the start of the arm's pull (upper-arm acceleration), which is a little earlier, was used.",
    );
  if (picked.fallback === "elbow-extension") b.q.note("The power pocket isn't marked, so it was placed at elbow extension, which is usually a little later.");
  return e;
}
