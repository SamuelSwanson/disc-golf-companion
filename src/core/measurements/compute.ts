// CONTRACT (owned by the events/measurements agent): signatures must stay as-is.
import type { DetectedEvent, ThrowEventType } from "../events/types";
import { THROW_EVENT_LABELS } from "../events/types";
import { jointAngleDeg, leanFromVerticalDeg, type Point2 } from "../geometry/angles";
import { setupLandmarks } from "../pose/sides";
import { MIN_RELIABLE_VISIBILITY, LM, type CameraView, type Landmark, type PoseFrame, type ThrowSetup } from "../pose/types";
import { bodyHeightScale, type BodyScale } from "../signal/bodyScale";
import { MEASUREMENT_CATALOG, type MeasurementId } from "./catalog";
import { computeIntervalsWithOptions } from "./intervals";
import { applyEventCap, applyVisibilityCap, QualityTracker } from "./quality";
import type { Measurement, MeasurementKind } from "./types";

export { computeIntervalsWithOptions, INTERVAL_DEFINITIONS, INTERVAL_METHOD_ID, type IntervalOptions } from "./intervals";

/** Method ids documented in docs/MEASUREMENTS.md. */
export const METHOD_IDS = {
  elbow: "elbow-angle-2d-v1",
  torsoLean: "torso-lean-2d-v1",
  knee: "knee-angle-2d-v1",
  stride: "stride-length-v1",
  plantDrift: "plant-foot-drift-v1",
  headDrift: "head-drift-v1",
  reachBack: "reach-back-v1",
  widthRatio: "shoulder-hip-width-ratio-v1",
  detectionRate: "pose-detection-rate-v1",
} as const;

export interface MeasurementOptions {
  /**
   * Video width ÷ height. Without it, angles and distances are computed as if the video were
   * square, and every geometry-based measurement is capped at "low" quality with a reason.
   */
  aspect?: number;
}

/** Posture/joint measurements, taken at events where available (e.g. elbow angle at release). */
export function computeMeasurements(frames: PoseFrame[], setup: ThrowSetup, fps: number, events: DetectedEvent[]): Measurement[] {
  return computeMeasurementsWithOptions(frames, setup, fps, events, {});
}

/** Time intervals between events (unit "ms"), with quality reflecting fps and event status. */
export function computeIntervals(events: DetectedEvent[], fps: number): Measurement[] {
  return computeIntervalsWithOptions(events, fps);
}

// ---------------------------------------------------------------------------------------------

interface Ctx {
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
}

function reliable(l: Landmark | undefined): l is Landmark {
  return !!l && l.visibility >= MIN_RELIABLE_VISIBILITY && Number.isFinite(l.x) && Number.isFinite(l.y);
}

function indexOfFrame(frames: PoseFrame[], frameIndex: number): number | null {
  let best: number | null = null, bestD = Infinity;
  frames.forEach((f, i) => {
    const d = Math.abs(f.frameIndex - frameIndex);
    if (d < bestD) { bestD = d; best = i; }
  });
  return bestD <= 1 ? best : null;
}

function medianOf(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/** Midpoint of two landmarks, or the one that is reliable if only one is. */
function midAvailable(l: Landmark[], a: number, b: number): (Point2 & { vis: number }) | null {
  const la = l[a], lb = l[b];
  const ra = reliable(la), rb = reliable(lb);
  if (ra && rb) return { x: (la.x + lb.x) / 2, y: (la.y + lb.y) / 2, vis: (la.visibility + lb.visibility) / 2 };
  if (ra) return { x: la.x, y: la.y, vis: la.visibility };
  if (rb) return { x: lb.x, y: lb.y, vis: lb.visibility };
  return null;
}

type PerFrame = (l: Landmark[]) => { value: number; vis: number } | null;

interface Sample { value: number; vis: number; used: number; idx: number }

/** Median of a per-frame quantity over idx−1..idx+1; needs ≥ 2 reliable frames (or all, at clip edges). */
function sampleAround(ctx: Ctx, idx: number, fn: PerFrame): Sample | null {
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

function joint(ctx: Ctx, a: number, b: number, c: number): PerFrame {
  return (l) => {
    const pa = l[a], pb = l[b], pc = l[c];
    if (!reliable(pa) || !reliable(pb) || !reliable(pc)) return null;
    const v = jointAngleDeg(pa, pb, pc, ctx.aspect);
    return Number.isFinite(v) ? { value: v, vis: Math.min(pa.visibility, pb.visibility, pc.visibility) } : null;
  };
}

class Builder {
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

function frameNo(ctx: Ctx, idx: number): number {
  return (ctx.frames[idx] as PoseFrame).frameIndex;
}

// --- individual measurements ------------------------------------------------------------------

function angleAtEvent(ctx: Ctx, id: MeasurementId, method: string, type: ThrowEventType, lms: [number, number, number], what: string, fast: boolean): { m: Measurement; value: number | null; q: QualityTracker } {
  const b = new Builder(ctx, id, "measured-2d", method).geometry();
  if (fast) b.fastPhase(); else b.slowPhase();
  const e = b.needEvent(type);
  if (e) {
    const s = b.sample(sampleAround(ctx, e.idx, joint(ctx, ...lms)), what);
    if (s) { b.value = s.value; b.frameRange = [frameNo(ctx, e.idx), frameNo(ctx, e.idx)]; }
  }
  const m = b.build();
  return { m, value: m.value, q: b.q };
}

function torsoLean(ctx: Ctx, id: MeasurementId, type: ThrowEventType, fast: boolean): Measurement {
  const b = new Builder(ctx, id, "measured-2d", METHOD_IDS.torsoLean).geometry();
  if (fast) b.fastPhase(); else b.slowPhase();
  const dir = b.needDirection();
  const e = b.needEvent(type);
  if (e && dir !== null) {
    const s = b.sample(
      sampleAround(ctx, e.idx, (l) => {
        const hip = midAvailable(l, LM.leftHip, LM.rightHip), sh = midAvailable(l, LM.leftShoulder, LM.rightShoulder);
        if (!hip || !sh) return null;
        return { value: dir * leanFromVerticalDeg(hip, sh, ctx.aspect), vis: (hip.vis + sh.vis) / 2 };
      }),
      "Hips and shoulders",
    );
    if (s) { b.value = s.value; b.frameRange = [frameNo(ctx, e.idx), frameNo(ctx, e.idx)]; }
  }
  return b.build();
}

function maxElbowExtension(ctx: Ctx): Measurement {
  const b = new Builder(ctx, "max-elbow-extension", "measured-2d", METHOD_IDS.elbow).geometry().fastPhase();
  const p = b.needEvent("plant-foot-contact");
  const r = b.needEvent("release");
  if (p && r) {
    if (r.idx < p.idx) {
      b.q.cap("insufficient", "Release is marked before plant-foot contact — check the event marks.");
    } else {
      const fn = joint(ctx, ctx.lm.arm.shoulder, ctx.lm.arm.elbow, ctx.lm.arm.wrist);
      let best: Sample | null = null;
      let reliableFrames = 0;
      for (let i = p.idx; i <= r.idx; i++) {
        const s = sampleAround(ctx, i, fn);
        if (!s) continue;
        reliableFrames++;
        if (!best || s.value > best.value) best = s;
      }
      const total = r.idx - p.idx + 1;
      if (b.sample(best, "Throwing arm") && best) {
        b.value = best.value;
        b.frameRange = [frameNo(ctx, best.idx), frameNo(ctx, best.idx)];
        if (reliableFrames < total) b.q.cap(reliableFrames / total >= 0.7 ? "moderate" : "low", `Throwing arm reliably visible in ${reliableFrames} of ${total} frames between plant and release; the true maximum may be missed.`);
      }
    }
  }
  return b.build();
}

function kneeFlexChange(ctx: Ctx, atPlant: ReturnType<typeof angleAtEvent>, atRelease: ReturnType<typeof angleAtEvent>): Measurement {
  const b = new Builder(ctx, "plant-knee-flex-change", "measured-2d", METHOD_IDS.knee);
  b.q.note("Knee angle at release minus knee angle at plant; negative = the knee bent more.");
  for (const part of [atPlant, atRelease]) {
    if (part.m.quality !== "high") b.q.cap(part.m.quality, part.m.quality === "insufficient" ? `${part.m.label}: unavailable.` : `Limited by "${part.m.label}" (${part.m.quality} quality).`);
  }
  if (atPlant.value !== null && atRelease.value !== null && atPlant.m.frameRange && atRelease.m.frameRange) {
    b.value = atRelease.value - atPlant.value;
    b.frameRange = [atPlant.m.frameRange[0], atRelease.m.frameRange[1]];
  }
  return b.build();
}

function strideLength(ctx: Ctx): Measurement {
  const b = new Builder(ctx, "stride-length", "estimate", METHOD_IDS.stride).geometry().slowPhase();
  const body = b.needBody();
  const p = b.needEvent("plant-foot-contact");
  if (p && body) {
    const s = b.sample(
      sampleAround(ctx, p.idx, (l) => {
        const a = l[LM.leftAnkle], c = l[LM.rightAnkle];
        if (!reliable(a) || !reliable(c)) return null;
        return { value: (Math.abs(a.x - c.x) * ctx.aspect) / body.value, vis: (a.visibility + c.visibility) / 2 };
      }),
      "Both ankles",
    );
    if (s) { b.value = s.value; b.frameRange = [frameNo(ctx, p.idx), frameNo(ctx, p.idx)]; }
  }
  b.q.note("Horizontal ankle-to-ankle distance in the image divided by the body-height proxy; assumes the camera is square to the throwing line.");
  return b.build();
}

function pointAround(ctx: Ctx, idx: number, lmIdx: number) {
  const xs = sampleAround(ctx, idx, (l) => (reliable(l[lmIdx]) ? { value: (l[lmIdx] as Landmark).x, vis: (l[lmIdx] as Landmark).visibility } : null));
  const ys = sampleAround(ctx, idx, (l) => (reliable(l[lmIdx]) ? { value: (l[lmIdx] as Landmark).y, vis: (l[lmIdx] as Landmark).visibility } : null));
  if (!xs || !ys) return null;
  return { x: xs.value, y: ys.value, s: xs };
}

function plantFootDrift(ctx: Ctx): Measurement {
  const b = new Builder(ctx, "plant-foot-drift", "measured-2d", METHOD_IDS.plantDrift).geometry();
  const body = b.needBody();
  const p = b.needEvent("plant-foot-contact");
  const r = b.needEvent("release");
  if (p && r && body) {
    const a = pointAround(ctx, p.idx, ctx.lm.plant.ankle), c = pointAround(ctx, r.idx, ctx.lm.plant.ankle);
    b.sample(a?.s ?? null, "Plant ankle (at plant)");
    b.sample(c?.s ?? null, "Plant ankle (at release)");
    if (a && c) {
      b.value = Math.hypot((c.x - a.x) * ctx.aspect, c.y - a.y) / body.value;
      b.frameRange = [frameNo(ctx, p.idx), frameNo(ctx, r.idx)];
    }
  }
  return b.build();
}

function headDrift(ctx: Ctx): Measurement {
  const b = new Builder(ctx, "head-drift", "measured-2d", METHOD_IDS.headDrift).geometry();
  const body = b.needBody();
  const dir = b.needDirection();
  const p = b.needEvent("plant-foot-contact");
  const r = b.needEvent("release");
  if (p && r && body && dir !== null) {
    const a = pointAround(ctx, p.idx, LM.nose), c = pointAround(ctx, r.idx, LM.nose);
    b.sample(a?.s ?? null, "Head (at plant)");
    b.sample(c?.s ?? null, "Head (at release)");
    if (a && c) {
      b.value = (dir * (c.x - a.x) * ctx.aspect) / body.value;
      b.frameRange = [frameNo(ctx, p.idx), frameNo(ctx, r.idx)];
    }
  }
  return b.build();
}

function reachBack(ctx: Ctx): Measurement {
  const b = new Builder(ctx, "reach-back-wrist-distance", "measured-2d", METHOD_IDS.reachBack).geometry();
  const body = b.needBody();
  const dir = b.needDirection();
  const p = b.needEvent("plant-foot-contact");
  if (p && body && dir !== null) {
    const r = ctx.events.get("release");
    const from = Math.max(0, p.idx - Math.round(ctx.fps * 1.0));
    const to = Math.min(ctx.frames.length - 1, r && r.idx > p.idx ? r.idx : p.idx + Math.round(ctx.fps * 0.3));
    const wrist = ctx.lm.arm.wrist;
    const fn: PerFrame = (l) => {
      const w = l[wrist], hip = midAvailable(l, LM.leftHip, LM.rightHip);
      if (!reliable(w) || !hip) return null;
      return { value: (-dir * (w.x - hip.x) * ctx.aspect) / body.value, vis: (w.visibility + hip.vis) / 2 };
    };
    let best: Sample | null = null;
    for (let i = from; i <= to; i++) {
      const s = sampleAround(ctx, i, fn);
      if (s && (!best || s.value > best.value)) best = s;
    }
    if (b.sample(best, "Throwing wrist and hips") && best) {
      b.value = best.value;
      b.frameRange = [frameNo(ctx, best.idx), frameNo(ctx, best.idx)];
    }
    b.q.note("Searched from 1 s before plant to release (or 0.3 s after plant if release is not marked). Negative = the wrist never got behind the hips.");
  }
  return b.build();
}

function widthRatio(ctx: Ctx): Measurement {
  const b = new Builder(ctx, "shoulder-width-ratio-at-plant", "estimate", METHOD_IDS.widthRatio).geometry().slowPhase();
  const body = b.needBody();
  const p = b.needEvent("plant-foot-contact");
  if (p && body) {
    let edgeOn = false;
    const s = b.sample(
      sampleAround(ctx, p.idx, (l) => {
        const ls = l[LM.leftShoulder], rs = l[LM.rightShoulder], lh = l[LM.leftHip], rh = l[LM.rightHip];
        if (!reliable(ls) || !reliable(rs) || !reliable(lh) || !reliable(rh)) return null;
        const sw = Math.hypot((ls.x - rs.x) * ctx.aspect, ls.y - rs.y);
        const hw = Math.hypot((lh.x - rh.x) * ctx.aspect, lh.y - rh.y);
        if (hw / body.value < 0.05) { edgeOn = true; return null; }
        return { value: sw / hw, vis: Math.min(ls.visibility, rs.visibility, lh.visibility, rh.visibility) };
      }),
      "Both shoulders and both hips",
    );
    if (edgeOn && !s) b.q.cap("insufficient", "The hips appear almost edge-on, so the ratio would be unstable.");
    if (s) { b.value = s.value; b.frameRange = [frameNo(ctx, p.idx), frameNo(ctx, p.idx)]; }
    b.q.note("Rotation proxy: how wide the shoulder line looks compared with the hip line. It depends on camera placement and cannot tell rotation direction.");
  }
  return b.build();
}

function detectionRate(ctx: Ctx): Measurement {
  const cat = MEASUREMENT_CATALOG["pose-detection-rate"];
  const n = ctx.frames.length;
  const q = new QualityTracker();
  let value: number | null = null;
  if (n === 0) {
    q.cap("insufficient", "No frames were analysed.");
  } else {
    const detected = ctx.frames.filter((f) => f.landmarks !== null).length;
    value = detected / n;
    q.note(`A person was detected in ${detected} of ${n} frames.`);
    if (value < 0.4) q.cap("low", "The person was missing in most frames; results from this clip are unreliable.");
    else if (value < 0.7) q.cap("low", "The person was missing in many frames.");
    else if (value < 0.9) q.cap("moderate", "The person was missing in some frames.");
  }
  return {
    id: "pose-detection-rate",
    label: cat.label,
    value,
    unit: cat.unit,
    kind: "measured-2d",
    quality: q.level,
    qualityReasons: q.reasons,
    methodId: METHOD_IDS.detectionRate,
    view: ctx.setup.view,
    frameRange: n ? [(ctx.frames[0] as PoseFrame).frameIndex, (ctx.frames[n - 1] as PoseFrame).frameIndex] : null,
  };
}

/**
 * Same as computeMeasurements, with the video aspect ratio.
 *
 * Inclusion policy: a measurement is OMITTED when the analysis' camera view is not in its catalog
 * `views` (it is meaningless there). When the view is applicable but evidence is missing (event
 * not marked, landmarks hidden, body size unknown), it is INCLUDED with value null and quality
 * "insufficient" plus the reasons, so the UI can explain what to do. "pose-detection-rate" is
 * always included.
 */
export function computeMeasurementsWithOptions(frames: PoseFrame[], setup: ThrowSetup, fps: number, events: DetectedEvent[], opts: MeasurementOptions = {}): Measurement[] {
  const aspectSupplied = opts.aspect !== undefined && Number.isFinite(opts.aspect) && opts.aspect > 0;
  const aspect = aspectSupplied ? (opts.aspect as number) : 1;
  const sorted = [...frames].sort((a, b) => a.frameIndex - b.frameIndex);
  const evMap = new Map<ThrowEventType, { event: DetectedEvent; idx: number }>();
  for (const e of events) {
    if (e.status === "not-detected" || e.frame === null) continue;
    const prev = evMap.get(e.type);
    if (prev && (prev.event.status === "manual" || e.status !== "manual")) continue;
    const idx = indexOfFrame(sorted, e.frame);
    if (idx !== null) evMap.set(e.type, { event: e, idx });
  }
  const ctx: Ctx = {
    frames: sorted,
    setup,
    fps: Number.isFinite(fps) && fps > 0 ? fps : 0,
    aspect,
    aspectSupplied,
    body: bodyHeightScale(sorted, aspect),
    lm: setupLandmarks(setup),
    events: evMap,
    dir: setup.targetDirection === "image-right" ? 1 : setup.targetDirection === "image-left" ? -1 : null,
  };

  const out: Measurement[] = [detectionRate(ctx)];
  if (sorted.length === 0) return out;
  const applies = (id: MeasurementId) => (MEASUREMENT_CATALOG[id].views as readonly CameraView[]).includes(setup.view);
  const { arm, plant } = ctx.lm;
  const fpsReason = ctx.fps === 0 ? "The video frame rate is unknown." : null;

  const add = (id: MeasurementId, make: () => Measurement) => {
    if (!applies(id)) return;
    const m = make();
    if (fpsReason) { m.value = null; m.quality = "insufficient"; m.qualityReasons.push(fpsReason); }
    out.push(m);
  };

  add("elbow-angle-at-release", () => angleAtEvent(ctx, "elbow-angle-at-release", METHOD_IDS.elbow, "release", [arm.shoulder, arm.elbow, arm.wrist], "Throwing arm", true).m);
  add("max-elbow-extension", () => maxElbowExtension(ctx));
  add("torso-lean-at-plant", () => torsoLean(ctx, "torso-lean-at-plant", "plant-foot-contact", false));
  add("torso-lean-at-release", () => torsoLean(ctx, "torso-lean-at-release", "release", true));
  if (applies("plant-knee-angle-at-plant")) {
    const kp = angleAtEvent(ctx, "plant-knee-angle-at-plant", METHOD_IDS.knee, "plant-foot-contact", [plant.hip, plant.knee, plant.ankle], "Plant leg", false);
    const kr = angleAtEvent(ctx, "plant-knee-angle-at-release", METHOD_IDS.knee, "release", [plant.hip, plant.knee, plant.ankle], "Plant leg", true);
    add("plant-knee-angle-at-plant", () => kp.m);
    add("plant-knee-angle-at-release", () => kr.m);
    add("plant-knee-flex-change", () => kneeFlexChange(ctx, kp, kr));
  }
  add("stride-length", () => strideLength(ctx));
  add("plant-foot-drift", () => plantFootDrift(ctx));
  add("head-drift", () => headDrift(ctx));
  add("reach-back-wrist-distance", () => reachBack(ctx));
  add("shoulder-width-ratio-at-plant", () => widthRatio(ctx));
  return out;
}
