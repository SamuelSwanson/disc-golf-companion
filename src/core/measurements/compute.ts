// CONTRACT (owned by the events/measurements agent): signatures must stay as-is.
import type { DetectedEvent, ThrowEventType } from "../events/types";
import { isUserCleared } from "../events/types";
import { describeReachBackWindow, edgeCaveat, reachBackAt, reachBackFrameValue, reachBackWindow, searchReachBack, type ReachBackGeometry } from "../events/reachBack";
import { FOOT_ANGLE_PARAMS } from "./footAngle";
import { nearPeakSpan, spanDurationMs } from "./span";
import { leanFromVerticalDeg } from "../geometry/angles";
import { setupLandmarks } from "../pose/sides";
import { LM, type CameraView, type Landmark, type PoseFrame, type ThrowSetup } from "../pose/types";
import { bodyHeightScale } from "../signal/bodyScale";
import { MEASUREMENT_CATALOG, type MeasurementId } from "./catalog";
import { computeIntervalsWithOptions } from "./intervals";
import { applyEventCap, applyVisibilityCap, fpsTimingCap, QualityTracker } from "./quality";
import type { Measurement } from "./types";
import {
  ARM_ANGLE_PARAMS,
  Builder,
  footMedian,
  footSeries,
  frameNo,
  indexOfFrame,
  joint,
  maxShoulderWidth,
  meanRawVisibility,
  midAvailable,
  powerPocket,
  reliable,
  sampleAround,
  shoulderWidth,
  SIDE_VIEW_ARM_ANGLE_REASON,
  type Ctx,
  type Sample,
} from "./ctx";
import { computeKeyAngleMeasurements, KEY_ANGLE_METHOD_IDS } from "./keyAngles";
import { computeWindowMeasurements, WINDOW_METHOD_IDS } from "./windowMeasures";
import { eventSlackFrames, rollingMedian3 } from "./windows";

export { ARM_ANGLE_PARAMS, SIDE_VIEW_ARM_ANGLE_REASON } from "./ctx";
export { WINDOW_PARAMS } from "./windows";
export { WINDOW_METHOD_IDS } from "./windowMeasures";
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
  shoulderArm: "shoulder-arm-angle-2d-v1",
  armTorso: "arm-torso-angle-2d-v1",
  detectionRate: "pose-detection-rate-v1",
  footAngle: "plant-foot-angle-v1",
  reachBackHold: "reach-back-hold-v1",
  ...WINDOW_METHOD_IDS,
  ...KEY_ANGLE_METHOD_IDS,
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

export const REACH_BACK_CLEARED_REASON = "Full reach-back was cleared.";

interface ReachBackResult {
  m: Measurement;
  /** Array index of the full reach-back frame the value was taken at (null when there is no value). */
  bestIdx: number | null;
  g: ReachBackGeometry | null;
}

function reachBack(ctx: Ctx): ReachBackResult {
  const b = new Builder(ctx, "reach-back-wrist-distance", "measured-2d", METHOD_IDS.reachBack);
  // A hand-cleared full reach-back means "don't use one": no value, and no search of our own
  // (the search is only a fallback when the event is automatic, estimated or absent).
  if (ctx.cleared.has("max-reach-back")) {
    b.q.cap("insufficient", REACH_BACK_CLEARED_REASON);
    b.q.note("Set it again, or reset it to automatic, to get this value.");
    return { m: b.build(), bestIdx: null, g: null };
  }
  let geometry: ReachBackGeometry | null = null;
  let bestIdx: number | null = null;
  b.geometry();
  const body = b.needBody();
  const dir = b.needDirection();
  const marked = ctx.events.get("max-reach-back");
  // Without a plant (a standstill throw), the full reach-back event alone fixes the frame.
  const p = marked && !ctx.events.get("plant-foot-contact") ? null : b.needEvent("plant-foot-contact");
  if ((p || marked) && body && dir !== null) {
    const g = { wrist: ctx.lm.arm.wrist, dir, aspect: ctx.aspect, bodyHeight: body.value };
    geometry = g;
    const win = p ? reachBackWindow(ctx.frames.length, ctx.fps, p.idx, ctx.events.get("arm-acceleration")?.idx ?? null, ctx.events.get("release")?.idx ?? null) : null;
    // The full reach-back event (a hand-marked one wins over the estimate) fixes the frame;
    // without one, the same search the event detector uses is run here.
    let best: Sample | null = null;
    if (marked) {
      if (marked.event.status === "manual") applyEventCap(b.q, marked.event);
      best = reachBackAt(ctx.frames, marked.idx, g);
      if (marked.event.status !== "manual" && win && best) {
        const edge = best.idx === win.from ? "start" : best.idx === win.to ? "end" : null;
        if (edge) b.q.cap("moderate", edgeCaveat(win, edge));
      }
    } else if (win) {
      const search = searchReachBack(ctx.frames, win, g);
      best = search.best;
      if (search.onEdge) b.q.cap("moderate", edgeCaveat(win, search.onEdge));
      if (best && search.reliableFrames < search.totalFrames)
        b.q.cap(search.reliableFrames / search.totalFrames >= 0.7 ? "moderate" : "low", `Throwing wrist and hips reliably visible in ${search.reliableFrames} of ${search.totalFrames} frames of the search window; the true maximum may be missed.`);
    }
    if (b.sample(best, "Throwing wrist and hips") && best) {
      b.value = best.value;
      b.frameRange = [frameNo(ctx, best.idx), frameNo(ctx, best.idx)];
      bestIdx = best.idx;
    }
    if (marked?.event.status === "manual") b.q.note("Taken at the frame you marked as full reach-back.");
    else if (win) b.q.note(`Full reach-back searched ${describeReachBackWindow(win)} (it usually comes just after plant). Negative = the wrist never got behind the hips.`);
  }
  const m = b.build();
  return { m, bestIdx: m.value === null ? null : bestIdx, g: geometry };
}

// --- reach-back hold time (a SPAN measurement) -------------------------------------------------

/** Placeholder tuning for "reach-back-hold-v1". */
export const REACH_BACK_HOLD_PARAMS = {
  /** Frames whose wrist-behind-hips distance is at least this fraction of the full reach-back value count as "near full reach-back". */
  nearPeakFraction: 0.95,
  /** Dips/gaps of at most this many frames inside the span are bridged. */
  maxGapFrames: 1,
} as const;

/** Highest 3-frame running median within ± slack of idx, if it beats `atIdx`; else idx itself. */
function localPeak(series: (number | null)[], idx: number, slack: number, atIdx: number): { idx: number; value: number } {
  const med = rollingMedian3(series);
  let best = { idx, value: atIdx };
  for (let i = Math.max(0, idx - slack); i <= Math.min(series.length - 1, idx + slack); i++) {
    const v = med[i];
    if (v !== null && v !== undefined && v > best.value) best = { idx: i, value: v };
  }
  return best;
}

/**
 * How long the throwing wrist stays within 95% of its full reach-back distance (behind the hips,
 * along the target direction), as the contiguous span of frames containing the full reach-back
 * frame. Owner's model: the reach-back is a split second, then it springs forward.
 */
function reachBackHold(ctx: Ctx, rb: ReachBackResult): Measurement {
  const b = new Builder(ctx, "reach-back-hold-time", "measured-2d", METHOD_IDS.reachBackHold);
  const base = rb.m;
  if (base.value === null || rb.bestIdx === null || !rb.g) {
    b.q.cap("insufficient", "Full reach-back could not be measured, so how long it lasted can't be either.");
    const why = base.qualityReasons.find((r) => r !== REACH_BACK_CLEARED_REASON) ?? base.qualityReasons[0];
    if (ctx.cleared.has("max-reach-back")) b.q.note(REACH_BACK_CLEARED_REASON);
    else if (why) b.q.note(why);
    return b.build();
  }
  if (base.quality !== "high") b.q.cap(base.quality, `Limited by "${base.label}" (${base.quality} quality).`);
  const cap = fpsTimingCap(ctx.fps);
  if (cap.reason) b.q.cap(cap.level, cap.reason);
  const g = rb.g;
  // Raw per-frame values (not the 3-frame median), so one hidden frame is a one-frame gap.
  const series = ctx.frames.map((f) => (f.landmarks ? (reachBackFrameValue(f.landmarks, g)?.value ?? null) : null));
  const pct = Math.round(REACH_BACK_HOLD_PARAMS.nearPeakFraction * 100);
  // Anchor on the LOCAL PEAK of the 3-frame running median within ± event slack of the full
  // reach-back frame, so a mark a frame or two off the true peak doesn't lower the 95% bar (which
  // would stretch the span).
  const peak = localPeak(series, rb.bestIdx, eventSlackFrames(ctx.fps), base.value);
  if (peak.idx !== rb.bestIdx)
    b.q.note(`Timed from the furthest-back moment nearby (frame ${frameNo(ctx, peak.idx)}, ${Math.abs(peak.idx - rb.bestIdx)} frame${Math.abs(peak.idx - rb.bestIdx) === 1 ? "" : "s"} from the full reach-back frame).`);
  const span = nearPeakSpan(series, peak.idx, REACH_BACK_HOLD_PARAMS.nearPeakFraction, REACH_BACK_HOLD_PARAMS.maxGapFrames, peak.value);
  if (!span) {
    b.q.cap("insufficient", "The throwing wrist never got behind the hips (as seen by the camera), so there is no reach-back to time.");
    return b.build();
  }
  const a = frameNo(ctx, span.start), z = frameNo(ctx, span.end);
  const d = spanDurationMs(a, z, ctx.fps);
  b.value = d.ms;
  b.frameRange = [a, z];
  b.q.note(`±${Math.round(d.uncertaintyMs)} ms (about ±1 frame at each end of the span at ${ctx.fps} fps).`);
  b.q.note(`Frames ${a}–${z}: the throwing wrist stayed within ${pct}% of its full reach-back distance behind the hips.`);
  if (span.bridged.length > 0)
    b.q.note(`${span.bridged.length === 1 ? "One single-frame dip or gap was" : `${span.bridged.length} single-frame dips or gaps were`} bridged inside the span.`);
  if (span.touchesStart || span.touchesEnd) b.q.cap("low", "The span runs into the edge of the clip, so the hand may have stayed back longer than measured.");
  if (a === z) b.q.note("Only one frame was near full reach-back — the real moment may be shorter than one frame at this frame rate.");
  return b.build();
}

// --- plant-foot angle to the target line (estimates) -------------------------------------------

const FOOT_SIDE_VIEW_REASON =
  "From the side the app can only judge the foot from how long it looks (a foot across the target line looks short), so this is a rough proxy — a rear-view clip shows it better.";
const FOOT_ESTIMATE_REASON = "This is a flat (2D) view of the foot's direction on the ground, so it is never rated above moderate.";
const FOOT_MEANING = "90° = plant foot roughly perpendicular to the target line; more than 90° = toe turned away from the target (closed); less = toe turned toward the target (open).";


function plantFootAngle(ctx: Ctx): { angle: Measurement; rotation: Measurement } {
  const make = (id: MeasurementId) => {
    const b = new Builder(ctx, id, "estimate", METHOD_IDS.footAngle).geometry().slowPhase();
    if (ctx.setup.view === "side") b.q.cap("low", FOOT_SIDE_VIEW_REASON);
    else b.q.cap("moderate", FOOT_ESTIMATE_REASON);
    return b;
  };
  const a = make("plant-foot-angle-at-plant");
  const r = make("plant-foot-rotation-after-plant");
  const body = a.needBody();
  r.needBody();
  const p = a.needEvent("plant-foot-contact");
  r.needEvent("plant-foot-contact");
  const rel = r.needEvent("release");
  const fs = body ? footSeries(ctx, a, body) : null;
  const flags = (b: Builder, m: NonNullable<ReturnType<typeof footMedian>>) => {
    applyVisibilityCap(b.q, m.vis, "Plant heel and toe");
    if (m.signUnclear && Math.abs(m.value - 90) > 20) b.q.cap("low", "The toe and heel looked level, so the app couldn't tell whether the toe pointed toward or away from the target.");
    if (m.wrongSide) b.q.cap("low", "The toe seemed to point sideways the opposite way from usual for this throwing style — the foot points may be mixed up.");
    if (m.tooLong) b.q.cap("low", "The foot looked longer than the app's foot-length assumption allows, so the angle is uncertain.");
  };
  if (fs && p) {
    const n = Math.max(1, Math.round(FOOT_ANGLE_PARAMS.braceWindowS * ctx.fps));
    const end = Math.min(ctx.frames.length - 1, p.idx + n);
    const atPlant = footMedian(fs, p.idx - 1, p.idx + 1, 2);
    const brace = footMedian(fs, p.idx, end, Math.max(2, Math.ceil((end - p.idx + 1) / 2)));
    if (!brace) a.q.cap("insufficient", "Plant heel and toe not reliably visible during the brace (plant → 0.1 s after).");
    else {
      flags(a, brace);
      if (brace.used < brace.total) a.q.note(`Plant heel and toe seen in ${brace.used} of ${brace.total} frames of the brace.`);
      a.value = brace.value;
      a.frameRange = [frameNo(ctx, p.idx), frameNo(ctx, end)];
      a.q.note(
        `Median over the brace (plant → ${FOOT_ANGLE_PARAMS.braceWindowS} s after, frames ${frameNo(ctx, p.idx)}–${frameNo(ctx, end)})` +
          (atPlant ? `; at plant (±1 frame) it was about ${Math.round(atPlant.value)}°.` : "."),
      );
      if (atPlant && Math.abs(atPlant.value - brace.value) > 15) a.q.note("The foot's angle changed noticeably during the brace (it may have turned on the ground).");
      if (fs.calibrated) a.q.note("The feet looked longer elsewhere in the clip than the usual assumption, so that longer length was used.");
    }
    if (rel && rel.idx < p.idx) r.q.cap("insufficient", "Release is marked before plant-foot contact — check the event marks.");
    else if (rel && atPlant) {
      const atRelease = footMedian(fs, rel.idx - 1, rel.idx + 1, 2);
      if (!atRelease) r.q.cap("insufficient", "Plant heel and toe not reliably visible around release.");
      else {
        flags(r, atPlant);
        flags(r, atRelease);
        r.value = atPlant.value - atRelease.value;
        r.frameRange = [frameNo(ctx, p.idx), frameNo(ctx, rel.idx)];
        r.q.note(`Foot angle about ${Math.round(atPlant.value)}° at plant and ${Math.round(atRelease.value)}° at release; + = the toe turned toward the target (the foot spun open).`);
        r.q.note("A heel lifting off the ground can look like a turn from behind.");
      }
    } else if (rel && !atPlant) r.q.cap("insufficient", "Plant heel and toe not reliably visible around plant.");
  }
  a.q.note(FOOT_MEANING);
  return { angle: a.build(), rotation: r.build() };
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

// --- upper-arm angles in the power pocket (shoulder collapse / elbow hugging) -----------------


const ARM_ANGLE_ESTIMATE_REASON = "This is a flat (2D) view of a 3D angle, so it is never rated above moderate.";

type ArmAngleKind = "shoulder-arm" | "arm-torso";

const ARM_ANGLE_IDS: Record<ArmAngleKind, { pocket: MeasurementId; "pull-min": MeasurementId; method: string; what: string; meaning: string }> = {
  "shoulder-arm": {
    pocket: "shoulder-arm-angle-power-pocket",
    "pull-min": "min-shoulder-arm-angle-pull",
    method: METHOD_IDS.shoulderArm,
    what: "Both shoulders and the throwing elbow",
    meaning:
      "Angle at your throwing shoulder between the line to your other (lead) shoulder — the chest line — and your upper arm. About 90° or more = the elbow is level with or ahead of the chest line; less = the elbow has fallen back behind it.",
  },
  "arm-torso": {
    pocket: "arm-torso-angle-power-pocket",
    "pull-min": "min-arm-torso-angle-pull",
    method: METHOD_IDS.armTorso,
    what: "Throwing shoulder, elbow and hip",
    meaning:
      "Angle at your throwing shoulder between your torso (down to the throwing-side hip) and your upper arm. Around 90° = the elbow is up and away from the body; much less = the elbow is tucked in against the ribs.",
  },
};


function armAngle(ctx: Ctx, kind: ArmAngleKind, at: "pocket" | "pull-min"): Measurement {
  const def = ARM_ANGLE_IDS[kind];
  const b = new Builder(ctx, def[at], "estimate", def.method).geometry();
  b.q.cap("moderate", ARM_ANGLE_ESTIMATE_REASON);
  const fps = ctx.fps;
  if (fps < 60) b.q.cap("low", `At ${fps} fps the arm moves a long way between frames during the pull.`);
  else if (fps < 120) b.q.note(`At ${fps} fps the arm can move noticeably between frames during the pull.`);
  const { arm, offArm } = ctx.lm;
  // Never mirrored: the throwing / lead (non-throwing) sides come from style × handedness.
  const fn = kind === "shoulder-arm" ? joint(ctx, offArm.shoulder, arm.shoulder, arm.elbow) : joint(ctx, arm.hip, arm.shoulder, arm.elbow);

  const pocket = powerPocket(ctx, b);
  let best: Sample | null = null;
  let from = 0, to = 0;
  if (pocket && at === "pocket") {
    best = b.sample(sampleAround(ctx, pocket.idx, fn), def.what);
    from = pocket.idx - 1; to = pocket.idx + 1;
  } else if (pocket) {
    // The pull: from the power pocket to release (or a short time after the pocket). It starts at the
    // pocket, not at plant: around full reach-back the arm is naturally behind the chest line, so a
    // minimum taken from plant would always be tiny and say nothing about the pull.
    from = pocket.idx;
    const r = ctx.events.get("release");
    if (r && r.idx < pocket.idx) {
      b.q.cap("insufficient", "Release is marked before the power pocket — check the event marks.");
    } else {
      if (r) { applyEventCap(b.q, r.event); to = r.idx; }
      else {
        to = Math.min(ctx.frames.length - 1, pocket.idx + Math.max(1, Math.round(ARM_ANGLE_PARAMS.pullAfterPocketS * fps)));
        b.q.note(`Release isn't marked, so the pull was taken as the ${ARM_ANGLE_PARAMS.pullAfterPocketS} s after the power pocket.`);
      }
      let usable = 0;
      for (let i = from; i <= to; i++) {
        const s = sampleAround(ctx, i, fn);
        if (!s || s.vis < ARM_ANGLE_PARAMS.minPullVisibility) continue; // hidden / blurred frames are ignored
        usable++;
        if (!best || s.value < best.value) best = s;
      }
      const total = to - from + 1;
      best = b.sample(best, def.what);
      if (best && usable < total)
        b.q.cap(usable / total >= 0.7 ? "moderate" : "low", `${def.what} clearly visible in ${usable} of ${total} frames of the pull; the true smallest angle may be missed.`);
      if (best) b.q.note("Smallest value from the power pocket to release; frames where the arm was hard to see were skipped.");
    }
  }

  if (best) {
    b.value = best.value;
    b.frameRange = [frameNo(ctx, best.idx), frameNo(ctx, best.idx)];
    const body = ctx.body;
    const widthHere = sampleAround(ctx, best.idx, shoulderWidth(ctx))?.value ?? null;
    if (kind === "shoulder-arm") {
      const leadVis = meanRawVisibility(ctx, offArm.shoulder, from, to);
      if (leadVis < ARM_ANGLE_PARAMS.leadShoulderMinVisibility)
        b.q.cap("low", `Your lead (non-throwing) shoulder was often hidden (visibility about ${(leadVis * 100).toFixed(0)}%), so the chest line is uncertain.`);
      if (body && widthHere !== null && widthHere / body.value < ARM_ANGLE_PARAMS.edgeOnShoulderBodyHeights)
        b.q.cap("low", "Your shoulders look nearly edge-on to the camera here, so the direction of the chest line is uncertain.");
    }
    if (ctx.setup.view === "side") {
      let wide = false;
      if (kind === "arm-torso") {
        const widest = maxShoulderWidth(ctx);
        wide =
          !!body && widthHere !== null && widest !== null && widest / body.value >= ARM_ANGLE_PARAMS.wideShoulderMinBodyHeights &&
          widthHere >= ARM_ANGLE_PARAMS.wideShoulderFraction * widest;
        if (wide && widest !== null && widthHere !== null)
          b.q.note(
            `Side view, but your chest was facing the camera fairly squarely here (shoulder line about ${Math.round((widthHere / widest) * 100)}% of its widest in this clip), so most of the arm-to-body angle is in view.`,
          );
      }
      if (!wide) b.q.cap("low", SIDE_VIEW_ARM_ANGLE_REASON);
    }
  }
  b.q.note(def.meaning);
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
    cleared: new Set(events.filter((e) => isUserCleared(e) && !events.some((x) => x.type === e.type && x.status === "manual")).map((e) => e.type)),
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
  if (applies("plant-foot-angle-at-plant") || applies("plant-foot-rotation-after-plant")) {
    const foot = plantFootAngle(ctx);
    add("plant-foot-angle-at-plant", () => foot.angle);
    add("plant-foot-rotation-after-plant", () => foot.rotation);
  }
  add("head-drift", () => headDrift(ctx));
  if (applies("reach-back-wrist-distance")) {
    const rb = reachBack(ctx);
    add("reach-back-wrist-distance", () => rb.m);
    add("reach-back-hold-time", () => reachBackHold(ctx, rb));
  }
  add("shoulder-width-ratio-at-plant", () => widthRatio(ctx));
  add("shoulder-arm-angle-power-pocket", () => armAngle(ctx, "shoulder-arm", "pocket"));
  add("min-shoulder-arm-angle-pull", () => armAngle(ctx, "shoulder-arm", "pull-min"));
  add("arm-torso-angle-power-pocket", () => armAngle(ctx, "arm-torso", "pocket"));
  add("min-arm-torso-angle-pull", () => armAngle(ctx, "arm-torso", "pull-min"));
  // Window (multi-frame) measurements: windowMeasures.ts (already filtered by view).
  for (const m of computeWindowMeasurements(ctx)) add(m.id as MeasurementId, () => m);
  // Angles at the key positions (issue #61): keyAngles.ts (already filtered by view).
  for (const m of computeKeyAngleMeasurements(ctx)) add(m.id as MeasurementId, () => m);
  return out;
}
