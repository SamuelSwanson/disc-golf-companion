/**
 * Full reach-back ("reach-back-max-v1"): the frame where the throwing wrist is furthest behind the
 * hips (in the throw direction), searched in a short window centred on the plant.
 *
 * Throw model (owner): the reach-back STARTS before plant, the plant initiates the throw and FULL
 * reach-back usually comes just AFTER plant, in a very small window, before the pull through.
 * So the search runs from plant − REACH_BACK_PARAMS.beforePlantS to the EARLIEST of
 * arm-acceleration, plant + REACH_BACK_PARAMS.afterPlantS and release. When the furthest point is
 * on an edge of that window the true maximum may lie outside it, so confidence is lowered and
 * the note says so.
 *
 * Shared with the "reach-back-wrist-distance" measurement (src/core/measurements/compute.ts) so
 * the event frame and the measured value always agree. Untuned first guesses — verify visually.
 */
import { MIN_RELIABLE_VISIBILITY, LM, type Landmark, type PoseFrame } from "../pose/types";
import type { DetectedEvent, EventConfidence } from "./types";
import { indexOfFrame, type DetectContext } from "./context";
import { fpsConfidence, frameIntervalMs, minConfidence, notDetected, visibilityConfidence } from "./common";

export const REACH_BACK_VERSION = "reach-back-max-v1";

export const REACH_BACK_PARAMS = {
  /** Search starts this long before plant-foot contact (s). */
  beforePlantS: 0.25,
  /** …and ends at most this long after it (s), or earlier at arm acceleration / release. */
  afterPlantS: 0.35,
} as const;

export type ReachBackWindowEnd = "arm-acceleration" | "after-plant-limit" | "release" | "clip-end";

export interface ReachBackWindow {
  /** Array indices (inclusive). */
  from: number;
  to: number;
  /** True when the clip starts inside the window (the start was cut short). */
  startClipped: boolean;
  endReason: ReachBackWindowEnd;
}

const END_WORDS: Record<ReachBackWindowEnd, string> = {
  "arm-acceleration": "the start of the arm's pull (arm acceleration)",
  "after-plant-limit": `${REACH_BACK_PARAMS.afterPlantS} s after plant`,
  release: "release",
  "clip-end": "the end of the clip",
};

/** Plain-language description of the search window, for notes and quality reasons. */
export function describeReachBackWindow(w: ReachBackWindow): string {
  const start = w.startClipped ? "the start of the clip" : `${REACH_BACK_PARAMS.beforePlantS} s before plant`;
  return `from ${start} to ${END_WORDS[w.endReason]}`;
}

/**
 * Search window (array indices into the frame-sorted clip) centred on the plant. Arm-acceleration
 * and release only shorten the window when they come after the plant.
 */
export function reachBackWindow(frameCount: number, fps: number, plantIdx: number, armAccelIdx: number | null, releaseIdx: number | null): ReachBackWindow | null {
  if (!(fps > 0) || frameCount <= 0 || plantIdx < 0 || plantIdx >= frameCount) return null;
  const rawFrom = plantIdx - Math.round(fps * REACH_BACK_PARAMS.beforePlantS);
  const from = Math.max(0, rawFrom);
  let to = plantIdx + Math.round(fps * REACH_BACK_PARAMS.afterPlantS);
  let endReason: ReachBackWindowEnd = "after-plant-limit";
  if (armAccelIdx !== null && armAccelIdx > plantIdx && armAccelIdx < to) { to = armAccelIdx; endReason = "arm-acceleration"; }
  if (releaseIdx !== null && releaseIdx > plantIdx && releaseIdx < to) { to = releaseIdx; endReason = "release"; }
  if (to > frameCount - 1) { to = frameCount - 1; endReason = "clip-end"; }
  return { from, to, startClipped: rawFrom < 0, endReason };
}

export interface ReachBackSample {
  idx: number;
  /** Wrist distance behind the hip midpoint, in body heights (+ = behind, toward the back). */
  value: number;
  vis: number;
  /** Frames (of idx−1..idx+1) that contributed. */
  used: number;
}

export interface ReachBackGeometry {
  wrist: number;
  /** +1 target image-right, −1 image-left. */
  dir: 1 | -1;
  aspect: number;
  bodyHeight: number;
}

function reliable(l: Landmark | undefined): l is Landmark {
  return !!l && l.visibility >= MIN_RELIABLE_VISIBILITY && Number.isFinite(l.x) && Number.isFinite(l.y);
}

/** Raw (unsmoothed) wrist-behind-hips value for one frame, or null when the wrist or both hips are unreliable. */
export function reachBackFrameValue(l: Landmark[], g: ReachBackGeometry): { value: number; vis: number } | null {
  const w = l[g.wrist], lh = l[LM.leftHip], rh = l[LM.rightHip];
  if (!reliable(w)) return null;
  const rl = reliable(lh), rr = reliable(rh);
  let hx: number, hv: number;
  if (rl && rr) { hx = (lh.x + rh.x) / 2; hv = (lh.visibility + rh.visibility) / 2; }
  else if (rl) { hx = lh.x; hv = lh.visibility; }
  else if (rr) { hx = rh.x; hv = rh.visibility; }
  else return null;
  return { value: (-g.dir * (w.x - hx) * g.aspect) / g.bodyHeight, vis: (w.visibility + hv) / 2 };
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/** Median over idx−1..idx+1; needs ≥ 2 reliable frames (or all of them at clip edges). */
export function reachBackAt(frames: PoseFrame[], idx: number, g: ReachBackGeometry): ReachBackSample | null {
  const vals: number[] = [], vis: number[] = [];
  let windowSize = 0;
  for (let i = idx - 1; i <= idx + 1; i++) {
    const f = frames[i];
    if (!f) continue;
    windowSize++;
    if (!f.landmarks) continue;
    const r = reachBackFrameValue(f.landmarks, g);
    if (r && Number.isFinite(r.value)) { vals.push(r.value); vis.push(r.vis); }
  }
  if (vals.length === 0 || vals.length < Math.min(2, windowSize)) return null;
  return { idx, value: median(vals), vis: vis.reduce((a, b) => a + b, 0) / vis.length, used: vals.length };
}

export interface ReachBackSearch {
  best: ReachBackSample | null;
  /** The best frame is on the window's first or last frame (the true max may be outside). */
  onEdge: "start" | "end" | null;
  reliableFrames: number;
  totalFrames: number;
}

/** Furthest-back frame within the window (first one on ties). */
export function searchReachBack(frames: PoseFrame[], w: ReachBackWindow, g: ReachBackGeometry): ReachBackSearch {
  let best: ReachBackSample | null = null;
  let reliableFrames = 0;
  for (let i = w.from; i <= w.to; i++) {
    const s = reachBackAt(frames, i, g);
    if (!s) continue;
    reliableFrames++;
    if (!best || s.value > best.value) best = s;
  }
  const onEdge = best === null || w.to <= w.from ? null : best.idx === w.from ? "start" : best.idx === w.to ? "end" : null;
  return { best, onEdge, reliableFrames, totalFrames: w.to - w.from + 1 };
}

/** Plain-language caveat when the best frame is on a window edge. */
export function edgeCaveat(w: ReachBackWindow, edge: "start" | "end"): string {
  return edge === "start"
    ? `The furthest-back point was at the very start of the search window (${describeReachBackWindow(w)}), so the true full reach-back may be earlier than this.`
    : `The furthest-back point was at the very end of the search window (${describeReachBackWindow(w)}), so the true full reach-back may be later than this.`;
}

function manualIdx(ctx: DetectContext, type: DetectedEvent["type"]): number | null {
  const e = ctx.manualEvents.find((x) => x.type === type && x.status === "manual" && x.frame !== null);
  return e ? indexOfFrame(ctx.frames, e.frame as number) : null;
}

/**
 * Estimate full reach-back. `plantIdx` is the plant anchor (manual preferred, else automatic);
 * `armAccel` is the arm-acceleration event in use (manual preferred). A manual release in
 * ctx.manualEvents also bounds the window.
 */
export function detectMaxReachBack(ctx: DetectContext, plantIdx: number | null, armAccel: DetectedEvent | null): DetectedEvent {
  const { fps, frames, setup, body, lm, aspect } = ctx;
  const nd = (note: string) => notDetected("max-reach-back", fps, note, REACH_BACK_VERSION);
  if (plantIdx === null) return nd("Not estimated: full reach-back is searched around plant-foot contact — mark the plant first.");
  if (setup.view === "rear") return nd("Not estimated: how far the hand reaches back can't be seen from behind. Use a side view, or mark it yourself.");
  const dir = setup.targetDirection === "image-right" ? 1 : setup.targetDirection === "image-left" ? -1 : null;
  if (dir === null) return nd("Not estimated: needs the target to be to the image-left or image-right (side view). Mark it yourself if needed.");
  if (!body) return nd("Not estimated: body size could not be measured, so the reach can't be compared.");
  const armIdx = armAccel && armAccel.status !== "not-detected" && armAccel.frame !== null ? indexOfFrame(frames, armAccel.frame) : null;
  const w = reachBackWindow(frames.length, fps, plantIdx, armIdx, manualIdx(ctx, "release"));
  if (!w) return nd("Not estimated.");
  const search = searchReachBack(frames, w, { wrist: lm.arm.wrist, dir, aspect, bodyHeight: body.value });
  const best = search.best;
  if (!best) return nd("Not estimated: the throwing wrist and hips were not reliably visible around the plant.");
  const f = frames[best.idx];
  if (!f) return nd("Not estimated.");
  const viewConf: EventConfidence = setup.view === "side" ? "moderate" : "low";
  const coverage: EventConfidence = search.reliableFrames / search.totalFrames >= 0.7 ? "moderate" : "low";
  const confidence = minConfidence("moderate", fpsConfidence(fps), visibilityConfidence(best.vis), viewConf, coverage, search.onEdge ? "low" : "moderate");
  const notes = [
    `Estimated: the frame where your throwing wrist was furthest behind your hips, searched ${describeReachBackWindow(w)}.`,
    "Full reach-back usually comes just after the plant foot lands.",
  ];
  if (search.onEdge) notes.push(edgeCaveat(w, search.onEdge));
  if (!ctx.aspectSupplied) notes.push("Video aspect ratio not supplied, so sideways distances may be mis-scaled.");
  notes.push("Verify visually and set it yourself if it's off.");
  return {
    type: "max-reach-back",
    status: "estimated",
    frame: f.frameIndex,
    timeMs: f.timeMs,
    uncertaintyMs: Math.max(2 * frameIntervalMs(fps), 25),
    confidence,
    note: notes.join(" "),
    detectorVersion: REACH_BACK_VERSION,
  };
}
