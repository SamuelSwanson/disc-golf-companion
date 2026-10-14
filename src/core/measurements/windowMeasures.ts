/**
 * WINDOW (multi-frame) measurements. Each one summarises a span of frames anchored on events (see
 * windows.ts for the anchoring rules and docs/MEASUREMENTS.md §5 for plain language). They carry
 * the same quality rules as single-frame measurements (gaps never filled, visibility, view, frame
 * rate, aspect ratio), plus:
 *  - a usable-frame share cap (WINDOW_PARAMS.*UsableShare), and
 *  - an ANCHOR cap that is gentler than for a single frame: an estimated or low-confidence event
 *    caps the window at "moderate" (not "low") when its ± uncertainty moves the window by at most a
 *    quarter of the window's length — because a whole-window statistic barely changes then.
 */
import type { DetectedEvent, ThrowEventType } from "../events/types";
import { pickPowerPocketEvent } from "../events/powerPocket";
import { THROW_EVENT_LABELS } from "../events/types";
import { LM, type Landmark } from "../pose/types";
import { derivative, movingAverage, smoothingHalfWidth } from "../signal/series";
import { MEASUREMENT_CATALOG, type MeasurementId } from "./catalog";
import { ARM_ANGLE_PARAMS, Builder, footSeries, frameNo, joint, meanRawVisibility, midAvailable, reliable, SIDE_VIEW_ARM_ANGLE_REASON, type Ctx, type PerFrame } from "./ctx";
import { FOOT_ANGLE_PARAMS } from "./footAngle";
import { IDEAL_RANGES } from "./idealRanges";
import { applyVisibilityCap, fpsTimingCap } from "./quality";
import type { Measurement, MeasurementKind } from "./types";
import { bestLag, braceWindowBounds, eventSlackFrames, groupMedian, latePullBounds, longestRun, rollingMedian3, WINDOW_PARAMS, windowStats } from "./windows";

/** Method ids documented in docs/MEASUREMENTS.md §5. */
export const WINDOW_METHOD_IDS = {
  pull: "pull-window-v1",
  plantFoot: "plant-foot-window-v1",
  plantKnee: "plant-knee-window-v1",
  head: "head-window-v1",
  followThrough: "follow-through-window-v1",
  rotationLag: "rotation-lag-window-v1",
} as const;

type Anchor = { event: DetectedEvent; idx: number };

const ARM_ESTIMATE_REASON = "This is a flat (2D) view of a 3D angle, so it is never rated above moderate.";

/** Usable-frame share policy; returns false (and marks insufficient) when too few frames are usable. */
function coverage(b: Builder, usable: number, total: number, what: string): boolean {
  if (total <= 0 || usable < Math.max(3, Math.ceil(WINDOW_PARAMS.minUsableShare * total))) {
    b.q.cap("insufficient", `${what} usable in only ${usable} of ${total} frames of the window.`);
    return false;
  }
  const share = usable / total;
  if (share < WINDOW_PARAMS.moderateUsableShare) b.q.cap("low", `${what} usable in only ${usable} of ${total} frames of the window.`);
  else if (share < WINDOW_PARAMS.highUsableShare) b.q.cap("moderate", `${what} usable in ${usable} of ${total} frames of the window.`);
  else if (usable < total) b.q.note(`${what} usable in ${usable} of ${total} frames of the window (hidden frames are skipped, never filled in).`);
  return true;
}

/**
 * Anchor cap for a window. `weight` = how far the window edge moves per ms of event error (1 for an
 * edge AT the event, 0.5 for a window that starts halfway between two events).
 */
function anchorCap(b: Builder, a: Anchor, weight: number, windowFrames: number): void {
  const e = a.event, label = THROW_EVENT_LABELS[e.type];
  const fps = b.ctx.fps;
  if (e.status === "manual") {
    b.q.note(`${label} was marked manually.`);
    return;
  }
  const weak = e.status === "estimated" || e.confidence === "low";
  if (!weak) {
    if (e.confidence === "moderate") b.q.cap("moderate", `${label} was detected automatically with moderate confidence.`);
    else b.q.note(`${label} was detected automatically (high confidence) — check it.`);
    return;
  }
  const u = Math.max(e.uncertaintyMs, 500 / fps);
  const shift = weight * u;
  const windowMs = (windowFrames * 1000) / fps;
  const kind = e.status === "estimated" ? "only an estimate" : "detected with low confidence";
  if (shift <= WINDOW_PARAMS.anchorShiftFraction * windowMs)
    b.q.cap(
      "moderate",
      `${label} is ${kind} (±${Math.round(u)} ms). That moves this ${Math.round(windowMs)} ms window by about ±${Math.round(shift)} ms, which changes a whole-window figure only a little.`,
    );
  else b.q.cap("low", `${label} is ${kind} (±${Math.round(u)} ms), which is large compared with this ${Math.round(windowMs)} ms window.`);
}

/** The event a window is anchored on, WITHOUT the single-frame event cap (anchorCap applies the gentler window cap). */
function needAnchor(b: Builder, type: ThrowEventType): Anchor | null {
  const e = b.ctx.events.get(type);
  if (!e) {
    b.q.cap("insufficient", `${THROW_EVENT_LABELS[type]} is not marked — mark it to get this value.`);
    return null;
  }
  return e;
}

function make(ctx: Ctx, id: MeasurementId, kind: MeasurementKind, method: string): Builder {
  return new Builder(ctx, id, kind, method).geometry();
}

function perFrame(ctx: Ctx, fn: PerFrame, minVis = 0): (number | null)[] {
  return ctx.frames.map((f) => {
    if (!f.landmarks) return null;
    const r = fn(f.landmarks);
    return r && Number.isFinite(r.value) && r.vis >= minVis ? r.value : null;
  });
}

function nonClearedEvent(ctx: Ctx, type: ThrowEventType): Anchor | undefined {
  return ctx.cleared.has(type) ? undefined : ctx.events.get(type);
}

// --- the late pull ------------------------------------------------------------------------------

interface PullWindow {
  from: number;
  to: number;
  describe: string;
}

/**
 * Late pull: from halfway between full reach-back (or plant) and release, through release.
 * Without a marked release it ends at the power pocket + pullAfterPocketS.
 */
function latePull(ctx: Ctx, b: Builder): PullWindow | null {
  const rb = nonClearedEvent(ctx, "max-reach-back");
  const plant = ctx.events.get("plant-foot-contact");
  const start = rb ?? plant;
  if (!start) {
    b.q.cap("insufficient", "Full reach-back and plant are both missing — mark one of them (and release) to get this value.");
    return null;
  }
  if (!rb) b.q.note("Full reach-back isn't available, so the pull was taken from plant (full reach-back usually comes just after).");
  const rel = ctx.events.get("release");
  let endIdx: number, endWords: string, end: Anchor | null = null;
  if (rel) {
    end = rel;
    endIdx = rel.idx;
    endWords = "release";
  } else {
    const picked = pickPowerPocketEvent([...ctx.events.values()].map((v) => v.event));
    const pocket = picked ? ctx.events.get(picked.event.type) : undefined;
    if (!pocket) {
      b.q.cap("insufficient", "Release is not marked (and no power pocket was found) — mark release to get this value.");
      return null;
    }
    end = pocket;
    endIdx = Math.min(ctx.frames.length - 1, pocket.idx + Math.max(1, Math.round(WINDOW_PARAMS.pullAfterPocketS * ctx.fps)));
    endWords = `${WINDOW_PARAMS.pullAfterPocketS} s after the power pocket (release isn't marked)`;
  }
  if (endIdx <= start.idx) {
    b.q.cap("insufficient", "Release is marked before full reach-back / plant — check the event marks.");
    return null;
  }
  const { from, to } = latePullBounds(start.idx, endIdx);
  const frames = to - from + 1;
  if (frames < 3) {
    b.q.cap("insufficient", `The late pull is only ${frames} frame${frames === 1 ? "" : "s"} long at ${ctx.fps} fps — film in slow motion to get this value.`);
    return null;
  }
  const f = WINDOW_PARAMS.latePullStartFraction;
  anchorCap(b, start, 1 - f, frames);
  anchorCap(b, end, 1, frames);
  b.frameRange = [frameNo(ctx, from), frameNo(ctx, to)];
  return {
    from,
    to,
    describe: `Late pull, frames ${frameNo(ctx, from)}–${frameNo(ctx, to)}: from ${Math.round(f * 100)}% of the way from ${rb ? "full reach-back" : "plant"} to ${endWords}. Right after full reach-back the arm is naturally behind the chest, so the window starts halfway through the pull.`,
  };
}

function armAngleCaps(ctx: Ctx, b: Builder, kind: "shoulder-arm" | "arm-torso", w: PullWindow): void {
  b.q.cap("moderate", ARM_ESTIMATE_REASON);
  if (ctx.fps < 60) b.q.cap("low", `At ${ctx.fps} fps the arm moves a long way between frames during the pull.`);
  const body = ctx.body;
  const widths = perFrame(ctx, (l) => {
    const a = l[LM.leftShoulder], c = l[LM.rightShoulder];
    if (!reliable(a) || !reliable(c)) return null;
    return { value: Math.hypot((a.x - c.x) * ctx.aspect, a.y - c.y), vis: 1 };
  });
  const medWidth = groupMedian(widths, w.from, w.to);
  if (kind === "shoulder-arm") {
    const leadVis = meanRawVisibility(ctx, ctx.lm.offArm.shoulder, w.from, w.to);
    if (leadVis < ARM_ANGLE_PARAMS.leadShoulderMinVisibility)
      b.q.cap("low", `Your lead (non-throwing) shoulder was often hidden (visibility about ${(leadVis * 100).toFixed(0)}%), so the chest line is uncertain.`);
    if (body && medWidth !== null && medWidth / body.value < ARM_ANGLE_PARAMS.edgeOnShoulderBodyHeights)
      b.q.cap("low", "Your shoulders look nearly edge-on to the camera in the late pull, so the direction of the chest line is uncertain.");
  }
  if (ctx.setup.view === "side") {
    let wide = false;
    if (kind === "arm-torso" && body && medWidth !== null) {
      const all = widths.filter((v): v is number => v !== null).sort((x, y) => x - y);
      const widest = all.length ? (all[Math.floor(0.95 * (all.length - 1))] as number) : 0;
      wide = widest / body.value >= ARM_ANGLE_PARAMS.wideShoulderMinBodyHeights && medWidth >= ARM_ANGLE_PARAMS.wideShoulderFraction * widest;
      if (wide) b.q.note("Side view, but your chest was facing the camera fairly squarely in the late pull, so most of the arm-to-body angle is in view.");
    }
    if (!wide) b.q.cap("low", SIDE_VIEW_ARM_ANGLE_REASON);
  }
}

function pullAngleMeasures(ctx: Ctx): Partial<Record<MeasurementId, Measurement>> {
  const { arm, offArm } = ctx.lm;
  const target = IDEAL_RANGES["shoulder-arm-angle"].target.min as number;
  const out: Partial<Record<MeasurementId, Measurement>> = {};
  const defs = [
    { kind: "shoulder-arm" as const, fn: joint(ctx, offArm.shoulder, arm.shoulder, arm.elbow), what: "Both shoulders and the throwing elbow" },
    { kind: "arm-torso" as const, fn: joint(ctx, arm.hip, arm.shoulder, arm.elbow), what: "Throwing shoulder, elbow and hip" },
  ];
  for (const d of defs) {
    const series = perFrame(ctx, d.fn, ARM_ANGLE_PARAMS.minPullVisibility);
    const ids: MeasurementId[] = d.kind === "shoulder-arm" ? ["shoulder-arm-angle-pull-median", "shoulder-arm-angle-pull-in-range"] : ["arm-torso-angle-pull-median"];
    for (const id of ids) {
      const b = make(ctx, id, "estimate", WINDOW_METHOD_IDS.pull);
      const w = latePull(ctx, b);
      if (w) {
        armAngleCaps(ctx, b, d.kind, w);
        const st = windowStats(series, w.from, w.to, (v) => v >= target);
        if (st && coverage(b, st.usable, st.total, d.what)) {
          const vis = meanVis(ctx, d.kind === "shoulder-arm" ? [offArm.shoulder, arm.shoulder, arm.elbow] : [arm.hip, arm.shoulder, arm.elbow], w.from, w.to);
          applyVisibilityCap(b.q, vis, d.what);
          b.q.note(w.describe);
          b.q.note(`Over the late pull: median ${Math.round(st.median)}°, lowest 10% ${Math.round(st.p10)}°, highest ${Math.round(st.max)}°.`);
          if (id === "shoulder-arm-angle-pull-in-range") {
            b.value = st.share;
            b.q.note(`${Math.round((st.share ?? 0) * 100)}% of usable frames were at or past ${target}° (the target in the power pocket).`);
          } else b.value = st.median;
        }
      }
      out[id] = b.build();
    }
  }
  return out;
}

function meanVis(ctx: Ctx, lms: number[], from: number, to: number): number {
  let sum = 0, n = 0;
  for (let i = from; i <= to; i++) {
    const l = ctx.frames[i]?.landmarks;
    if (!l) continue;
    const vs = lms.map((k) => l[k]).filter(reliable).map((p) => p.visibility);
    if (vs.length === lms.length) { sum += Math.min(...vs); n++; }
  }
  return n ? sum / n : 0;
}

function elbowAheadShare(ctx: Ctx): Measurement {
  const b = make(ctx, "elbow-ahead-share-pull", "measured-2d", WINDOW_METHOD_IDS.pull);
  b.fastPhase();
  const body = b.needBody();
  const dir = b.needDirection();
  const w = latePull(ctx, b);
  if (w && body && dir !== null) {
    const { arm } = ctx.lm;
    const lead = perFrame(ctx, (l) => {
      const e = l[arm.elbow], c = midAvailable(l, LM.leftShoulder, LM.rightShoulder);
      if (!reliable(e) || !c) return null;
      return { value: (dir * (e.x - c.x) * ctx.aspect) / body.value, vis: Math.min(e.visibility, c.vis) };
    });
    const st = windowStats(lead, w.from, w.to, (v) => v >= 0);
    if (st && coverage(b, st.usable, st.total, "Throwing elbow and shoulders")) {
      applyVisibilityCap(b.q, meanVis(ctx, [arm.elbow, arm.shoulder], w.from, w.to), "Throwing elbow and shoulders");
      b.value = st.share;
      const behind = longestRun(lead, w.from, w.to, (v) => v < 0);
      b.q.note(w.describe);
      b.q.note(
        `The elbow was ahead of the chest (shoulder midpoint) toward the target in ${Math.round((st.share ?? 0) * 100)}% of usable frames` +
          (behind > 0 ? `; its longest stretch behind lasted ${behind} frame${behind === 1 ? "" : "s"} (about ${Math.round((behind * 1000) / ctx.fps)} ms).` : "."),
      );
      b.q.note("Only the position along the target line is seen; the elbow moving toward or away from the camera isn't.");
    }
  }
  return b.build();
}

// --- brace window after plant ------------------------------------------------------------------

function braceWindow(ctx: Ctx, b: Builder): { p: Anchor; from: number; to: number; group: number } | null {
  const p = needAnchor(b, "plant-foot-contact");
  if (!p) return null;
  const w = braceWindowBounds(p.idx, ctx.frames.length, ctx.fps);
  if (!w) {
    b.q.cap("insufficient", `Too few frames after plant at ${ctx.fps} fps (or the clip ends right after plant) to compare the start and end of the brace.`);
    return null;
  }
  // The window starts `slack` frames after plant, so a plant mark a frame or two early or late
  // still compares two moments when the foot is already down.
  anchorCap(b, p, 1, w.to - w.from + 1);
  b.frameRange = [frameNo(ctx, w.from), frameNo(ctx, w.to)];
  b.q.note(
    `Brace window frames ${frameNo(ctx, w.from)}–${frameNo(ctx, w.to)} (from ${eventSlackFrames(ctx.fps)} frames after plant to ${WINDOW_PARAMS.braceWindowS * 1000} ms after it): the median of the first ${w.group} frames is compared with the median of the last ${w.group}.`,
  );
  return { p, ...w };
}

function plantFootSlideEarly(ctx: Ctx): Measurement {
  const b = make(ctx, "plant-foot-slide-early", "measured-2d", WINDOW_METHOD_IDS.plantFoot).slowPhase();
  const body = b.needBody();
  const w = braceWindow(ctx, b);
  if (w && body) {
    // The plant ANKLE, like plant-foot-drift.
    const ank = ctx.lm.plant.ankle;
    const xs = ctx.frames.map((f) => (reliable(f.landmarks?.[ank]) ? (f.landmarks as Landmark[])[ank]!.x * ctx.aspect : null));
    const ys = ctx.frames.map((f) => (reliable(f.landmarks?.[ank]) ? (f.landmarks as Landmark[])[ank]!.y : null));
    const st = windowStats(xs, w.from, w.to);
    const need = Math.ceil(w.group / 2);
    const x0 = groupMedian(xs, w.from, w.from + w.group - 1, need), y0 = groupMedian(ys, w.from, w.from + w.group - 1, need);
    const x1 = groupMedian(xs, w.to - w.group + 1, w.to, need), y1 = groupMedian(ys, w.to - w.group + 1, w.to, need);
    if (st && coverage(b, st.usable, st.total, "Plant ankle")) {
      if (x0 === null || y0 === null || x1 === null || y1 === null) b.q.cap("insufficient", "Plant ankle not seen at the start or end of the brace window.");
      else {
        applyVisibilityCap(b.q, meanVis(ctx, [ank], w.from, w.to), "Plant ankle");
        b.value = Math.hypot(x1 - x0, y1 - y0) / body.value;
      }
    }
    b.q.note("Movement toward or away from the camera isn't seen; a normal pivot on the ball of the foot can move the ankle point a little.");
  }
  return b.build();
}

function plantFootTurnEarly(ctx: Ctx): Measurement {
  const b = make(ctx, "plant-foot-turn-early", "estimate", WINDOW_METHOD_IDS.plantFoot).slowPhase();
  b.q.cap("moderate", "This is a flat (2D) view of the foot's direction on the ground, so it is never rated above moderate.");
  const body = b.needBody();
  const w = braceWindow(ctx, b);
  const fs = body ? footSeries(ctx, b, body) : null;
  if (w && fs) {
    const vals = fs.at.map((r) => (r ? r.value : null));
    const st = windowStats(vals, w.from, w.to);
    const need = Math.ceil(w.group / 2);
    const a0 = groupMedian(vals, w.from, w.from + w.group - 1, need), a1 = groupMedian(vals, w.to - w.group + 1, w.to, need);
    if (st && coverage(b, st.usable, st.total, "Plant heel and toe")) {
      if (a0 === null || a1 === null) b.q.cap("insufficient", "Plant heel and toe not seen at the start or end of the brace window.");
      else {
        const rows = fs.at.slice(w.from, w.to + 1).filter((r): r is NonNullable<typeof r> => r !== null);
        applyVisibilityCap(b.q, rows.reduce((s, r) => s + r.vis, 0) / rows.length, "Plant heel and toe");
        if (rows.filter((r) => r.signUnclear).length > rows.length / 2 && (Math.abs(a0 - 90) > 20 || Math.abs(a1 - 90) > 20))
          b.q.cap("low", "The toe and heel looked level, so the app couldn't tell whether the toe pointed toward or away from the target.");
        if (rows.filter((r) => r.ratio > FOOT_ANGLE_PARAMS.maxRatio).length > rows.length / 2) b.q.cap("low", "The foot looked longer than the app's foot-length assumption allows, so the angle is uncertain.");
        b.value = a0 - a1;
        b.q.note(`Foot about ${Math.round(a0)}° to the target line early in the brace and ${Math.round(a1)}° at its end; + = the toe turned toward the target.`);
        b.q.note("A heel lifting off the ground can look like a turn from behind.");
      }
    }
  }
  return b.build();
}

function plantKneeGiveEarly(ctx: Ctx): Measurement {
  const b = make(ctx, "plant-knee-give-early", "measured-2d", WINDOW_METHOD_IDS.plantKnee).slowPhase();
  const w = braceWindow(ctx, b);
  if (w) {
    const { plant } = ctx.lm;
    const knee = perFrame(ctx, joint(ctx, plant.hip, plant.knee, plant.ankle));
    // Reference = median of the first frames of the window (after the slack, so the foot is surely
    // down even if the plant mark is a frame or two early); lowest = 3-frame running median.
    const ref = groupMedian(knee, w.from, w.from + w.group - 1, Math.ceil(w.group / 2));
    const st = windowStats(rollingMedian3(knee), w.from, w.to);
    if (ref === null) b.q.cap("insufficient", "Plant leg not reliably visible at the start of the brace window.");
    else if (st && coverage(b, windowStats(knee, w.from, w.to)?.usable ?? 0, w.to - w.from + 1, "Plant leg")) {
      applyVisibilityCap(b.q, meanVis(ctx, [plant.hip, plant.knee, plant.ankle], w.from, w.to), "Plant leg");
      b.value = st.min - ref;
      b.q.note(
        `Knee about ${Math.round(ref)}° early in the brace and ${Math.round(st.min)}° at its lowest (3-frame running median) before ${WINDOW_PARAMS.braceWindowS * 1000} ms after plant. Negative = the knee bent more. The first few frames after contact (normal cushioning) are not counted.`,
      );
    }
  }
  return b.build();
}

// --- head --------------------------------------------------------------------------------------

function noseSeries(ctx: Ctx, bodyValue: number): (number | null)[] {
  return ctx.frames.map((f) => (reliable(f.landmarks?.[LM.nose]) ? ((f.landmarks as Landmark[])[LM.nose]!.x * ctx.aspect) / bodyValue : null));
}

function headSway(ctx: Ctx): Measurement {
  const b = make(ctx, "head-sway-throw", "measured-2d", WINDOW_METHOD_IDS.head);
  const body = b.needBody();
  const p = needAnchor(b, "plant-foot-contact");
  if (p && body) {
    const rel = ctx.events.get("release");
    if (rel && rel.idx <= p.idx) b.q.cap("insufficient", "Release is marked before plant-foot contact — check the event marks.");
    else {
      const to = rel ? rel.idx : Math.min(ctx.frames.length - 1, p.idx + Math.round(WINDOW_PARAMS.headNoReleaseS * ctx.fps));
      anchorCap(b, p, 1, to - p.idx + 1);
      if (rel) anchorCap(b, rel, 1, to - p.idx + 1);
      else b.q.note(`Release isn't marked, so the window ends ${WINDOW_PARAMS.headNoReleaseS} s after plant.`);
      const raw = noseSeries(ctx, body.value);
      const sm = rollingMedian3(raw);
      const st = windowStats(sm, p.idx, to);
      if (st && coverage(b, windowStats(raw, p.idx, to)?.usable ?? 0, to - p.idx + 1, "Head (nose)")) {
        applyVisibilityCap(b.q, meanVis(ctx, [LM.nose], p.idx, to), "Head (nose)");
        b.value = st.max - st.min;
        b.frameRange = [frameNo(ctx, p.idx), frameNo(ctx, to)];
        b.q.note(
          ctx.setup.view === "side"
            ? "Range of the head's position toward/away from the target over plant → release (3-frame running median, so a one-frame jump of the nose point doesn't count)."
            : "Range of the head's sideways position over plant → release (3-frame running median).",
        );
      }
    }
  }
  return b.build();
}

function followThroughSway(ctx: Ctx): Measurement {
  const b = make(ctx, "follow-through-sway", "measured-2d", WINDOW_METHOD_IDS.followThrough);
  const body = b.needBody();
  const ft = ctx.events.get("follow-through");
  const rel = ft ? undefined : needAnchor(b, "release");
  if (body && (ft || rel)) {
    const fps = ctx.fps;
    const from = ft ? ft.idx : (rel as Anchor).idx + Math.round(WINDOW_PARAMS.followStartS * fps);
    const wanted = from + Math.round(WINDOW_PARAMS.followLengthS * fps);
    const to = Math.min(ctx.frames.length - 1, wanted);
    anchorCap(b, (ft ?? rel) as Anchor, 1, Math.max(1, to - from + 1));
    if ((to - from + 1) / fps < WINDOW_PARAMS.followMinS) {
      b.q.cap("insufficient", `The clip ends too soon after release — keep filming for about ${WINDOW_PARAMS.followStartS + WINDOW_PARAMS.followLengthS} s after release to see the finish.`);
    } else {
      if (to < wanted) b.q.note("The clip ends before the full hold window; only the part filmed was used.");
      const raw = noseSeries(ctx, body.value);
      const sm = rollingMedian3(raw);
      const st = windowStats(sm, from, to);
      if (st && coverage(b, windowStats(raw, from, to)?.usable ?? 0, to - from + 1, "Head (nose)")) {
        applyVisibilityCap(b.q, meanVis(ctx, [LM.nose], from, to), "Head (nose)");
        b.value = st.max - st.min;
        b.frameRange = [frameNo(ctx, from), frameNo(ctx, to)];
        b.q.note(
          (ft ? "Hold window starts at your marked follow-through" : `Hold window starts ${WINDOW_PARAMS.followStartS} s after release`) +
            ` and lasts up to ${WINDOW_PARAMS.followLengthS} s; value = range of the head's horizontal position (3-frame running median). A deliberate step-through after release reads as sway.`,
        );
      }
    }
  }
  return b.build();
}

// --- hips → shoulders turning delay ------------------------------------------------------------

function widthSeries(ctx: Ctx, a: number, c: number, bodyValue: number): (number | null)[] {
  const raw = ctx.frames.map((f) => {
    const l = f.landmarks, pa = l?.[a], pc = l?.[c];
    if (!reliable(pa) || !reliable(pc)) return null;
    return Math.hypot((pa.x - pc.x) * ctx.aspect, pa.y - pc.y) / bodyValue;
  });
  return movingAverage(raw, smoothingHalfWidth(ctx.fps));
}

function hipShoulderLag(ctx: Ctx): Measurement {
  const b = make(ctx, "hip-shoulder-separation-lag", "estimate", WINDOW_METHOD_IDS.rotationLag);
  b.q.cap("moderate", "Rotation is inferred from how wide the hip and shoulder lines look (a 2D proxy), so this is never rated above moderate.");
  const cap = fpsTimingCap(ctx.fps);
  if (cap.reason) b.q.cap(cap.level, cap.reason);
  const body = b.needBody();
  const p = needAnchor(b, "plant-foot-contact");
  let uncertaintyMs: number | undefined;
  if (p && body) {
    const fps = ctx.fps;
    const from = Math.max(0, p.idx - Math.round(WINDOW_PARAMS.rotationBeforePlantS * fps));
    const to = Math.min(ctx.frames.length - 1, p.idx + Math.round(WINDOW_PARAMS.rotationAfterPlantS * fps));
    anchorCap(b, p, 1, to - from + 1);
    const times = ctx.frames.map((f) => f.timeMs);
    const hip = derivative(widthSeries(ctx, LM.leftHip, LM.rightHip, body.value), times, fps).map((v) => (v === null ? null : Math.abs(v)));
    const sh = derivative(widthSeries(ctx, LM.leftShoulder, LM.rightShoulder, body.value), times, fps).map((v) => (v === null ? null : Math.abs(v)));
    const hs = windowStats(hip, from, to), ss = windowStats(sh, from, to);
    if (hs && ss && coverage(b, Math.min(hs.usable, ss.usable), to - from + 1, "Both hips and both shoulders")) {
      if (!(hs.max >= WINDOW_PARAMS.rotationMinRateBHps) || !(ss.max >= WINDOW_PARAMS.rotationMinRateBHps)) {
        b.q.cap("insufficient", "No clear turn of the hips and shoulders was seen around plant (their apparent widths barely changed).");
      } else {
        const lag = bestLag(hip, sh, from, to, Math.round(WINDOW_PARAMS.rotationMaxLagS * fps));
        if (!lag) b.q.cap("insufficient", "The hip and shoulder turning curves couldn't be lined up (too many hidden frames).");
        else {
          applyVisibilityCap(b.q, meanVis(ctx, [LM.leftHip, LM.rightHip, LM.leftShoulder, LM.rightShoulder], from, to), "Hips and shoulders");
          b.value = (lag.lag * 1000) / fps;
          b.frameRange = [frameNo(ctx, from), frameNo(ctx, to)];
          uncertaintyMs = 1000 / fps;
          if (lag.correlation < WINDOW_PARAMS.rotationMinCorrelation) b.q.cap("low", `The hip and shoulder turning curves don't match well (correlation ${lag.correlation.toFixed(2)}), so the delay is uncertain.`);
          if (Math.abs(lag.lag) >= Math.round(WINDOW_PARAMS.rotationMaxLagS * fps) - 0.5) b.q.cap("low", `The best match is at the edge of the ±${WINDOW_PARAMS.rotationMaxLagS * 1000} ms search, so the real delay may be larger.`);
          b.q.note(`±${Math.round(1000 / fps)} ms (about one frame).`);
          b.q.note(
            `Delay that best lines up the shoulder-width turning curve with the hip-width one over frames ${frameNo(ctx, from)}–${frameNo(ctx, to)} (plant − ${WINDOW_PARAMS.rotationBeforePlantS} s → plant + ${WINDOW_PARAMS.rotationAfterPlantS} s), correlation ${lag.correlation.toFixed(2)}. It uses the whole turn, so it doesn't depend on exactly where the hips-fire or torso events were put.`,
          );
          b.q.note("Widths can't tell rotation direction, and they depend on camera placement.");
        }
      }
    }
  }
  const m = b.build();
  if (m.value !== null && uncertaintyMs !== undefined) m.uncertaintyMs = uncertaintyMs;
  return m;
}

// --- entry point -------------------------------------------------------------------------------

/** All window measurements applicable to the clip's view (ids not in the view are omitted). */
export function computeWindowMeasurements(ctx: Ctx): Measurement[] {
  const view = ctx.setup.view;
  const applies = (id: MeasurementId) => (MEASUREMENT_CATALOG[id].views as readonly string[]).includes(view);
  const out: Measurement[] = [];
  const pull = applies("shoulder-arm-angle-pull-median") ? pullAngleMeasures(ctx) : {};
  for (const id of ["shoulder-arm-angle-pull-median", "shoulder-arm-angle-pull-in-range", "arm-torso-angle-pull-median"] as const) {
    const m = pull[id];
    if (m && applies(id)) out.push(m);
  }
  if (applies("elbow-ahead-share-pull")) out.push(elbowAheadShare(ctx));
  if (applies("plant-foot-slide-early")) out.push(plantFootSlideEarly(ctx));
  if (applies("plant-foot-turn-early")) out.push(plantFootTurnEarly(ctx));
  if (applies("plant-knee-give-early")) out.push(plantKneeGiveEarly(ctx));
  if (applies("head-sway-throw")) out.push(headSway(ctx));
  if (applies("follow-through-sway")) out.push(followThroughSway(ctx));
  if (applies("hip-shoulder-separation-lag")) out.push(hipShoulderLag(ctx));
  return out;
}
