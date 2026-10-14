/**
 * Power pocket ("power-pocket-chest-v1") — an ESTIMATE (status "estimated", confidence never above
 * "moderate").
 *
 * Owner's model: after full reach-back the body pulls through, fighting to keep the elbow and
 * shoulder AHEAD of the body; the power pocket is the moment the throwing hand (disc) is pulled in
 * closest to the chest with the elbow leading, just before the elbow extends.
 *
 * Method:
 * 1. Search window: from full reach-back (a hand-marked frame wins over the estimate; the plant is
 *    used when there is no reach-back, at lower confidence) to the EARLIEST of elbow extension
 *    (hand-marked wins), a hand-marked release, the throwing wrist's speed peak and
 *    start + POWER_POCKET_PARAMS.maxAfterStartS.
 * 2. Per frame (smoothed points, aspect-corrected): distance from the throwing WRIST to the CHEST
 *    (midpoint of the shoulders; the throwing shoulder if only it is visible), in body heights;
 *    and, when the target is image-left/right, whether the throwing ELBOW is ahead of the wrist
 *    toward the target ("elbow leading").
 * 3. The pocket is the frame with the smallest wrist–chest distance among elbow-leading frames
 *    (first on ties). If the elbow was never seen leading, the smallest distance overall is used
 *    and confidence is low, with a note.
 *
 * Limitations: a 2D picture; the hand passing in front of / behind the body looks "close" from the
 * side. The thresholds and window are untuned first guesses — check it frame by frame and set it
 * yourself; the accuracy report shows how far off it is on your labelled throws.
 */
import { LM } from "../pose/types";
import { indexOfFrame, type DetectContext } from "./context";
import { fpsConfidence, frameIntervalMs, meanVisibility, minConfidence, notDetected, visibilityConfidence } from "./common";
import type { DetectedEvent, EventConfidence, ThrowEventType } from "./types";

export const POWER_POCKET_VERSION = "power-pocket-chest-v1";

export const POWER_POCKET_PARAMS = {
  /** The search ends at most this long after its start (s). */
  maxAfterStartS: 0.35,
  /** Share of window frames that must be usable for "moderate" confidence. */
  minCoverage: 0.7,
} as const;

function eventIdx(ctx: DetectContext, e: DetectedEvent | null | undefined): number | null {
  if (!e || e.status === "not-detected" || e.frame === null) return null;
  return indexOfFrame(ctx.frames, e.frame);
}

function manual(ctx: DetectContext, type: ThrowEventType): DetectedEvent | undefined {
  return ctx.manualEvents.find((e) => e.type === type && e.status === "manual" && e.frame !== null);
}

/** Per-frame wrist–chest distance (body heights) and elbow lead (+ = elbow ahead toward the target), null when unseen. */
export function pocketSeries(ctx: DetectContext): { dist: (number | null)[]; lead: (number | null)[] } {
  const { lm, aspect, body, setup } = ctx;
  const n = ctx.frames.length;
  const dist: (number | null)[] = new Array<number | null>(n).fill(null);
  const lead: (number | null)[] = new Array<number | null>(n).fill(null);
  if (!body) return { dist, lead };
  const dir = setup.targetDirection === "image-right" ? 1 : setup.targetDirection === "image-left" ? -1 : null;
  const w = ctx.smoothed(lm.arm.wrist), e = ctx.smoothed(lm.arm.elbow);
  const ls = ctx.smoothed(LM.leftShoulder), rs = ctx.smoothed(LM.rightShoulder);
  const own = lm.arm.shoulder === LM.leftShoulder ? ls : rs;
  for (let i = 0; i < n; i++) {
    const wx = w.x[i], wy = w.y[i];
    if (wx == null || wy == null) continue;
    let cx: number | null = null, cy: number | null = null;
    const lx = ls.x[i], ly = ls.y[i], rx = rs.x[i], ry = rs.y[i];
    if (lx != null && ly != null && rx != null && ry != null) { cx = (lx + rx) / 2; cy = (ly + ry) / 2; }
    else if (own.x[i] != null && own.y[i] != null) { cx = own.x[i] as number; cy = own.y[i] as number; }
    if (cx === null || cy === null) continue;
    dist[i] = Math.hypot((wx - cx) * aspect, wy - cy) / body.value;
    const ex = e.x[i];
    if (dir !== null && ex != null) lead[i] = ((ex - wx) * aspect * dir) / body.value;
  }
  return { dist, lead };
}

/**
 * Estimate the power pocket. `plantIdx` is the plant anchor (manual preferred); `reachBack` and
 * `elbowExt` are the automatic estimates — hand-marked ones in ctx.manualEvents win.
 */
export function detectPowerPocket(ctx: DetectContext, plantIdx: number | null, reachBack: DetectedEvent | null, elbowExt: DetectedEvent | null): DetectedEvent {
  const { fps, frames, setup, lm } = ctx;
  const nd = (note: string) => notDetected("power-pocket", fps, note, POWER_POCKET_VERSION);
  const rbIdx = eventIdx(ctx, manual(ctx, "max-reach-back") ?? reachBack);
  const start = rbIdx ?? plantIdx;
  if (start === null) return nd("Not estimated: the power pocket is searched after full reach-back (or the plant) — mark one of them first.");
  if (!ctx.body) return nd("Not estimated: body size could not be measured (nose and ankles not reliably visible).");

  const limit = Math.min(frames.length - 1, start + Math.max(2, Math.round(POWER_POCKET_PARAMS.maxAfterStartS * fps)));
  let end = limit;
  let endWhat = `${POWER_POCKET_PARAMS.maxAfterStartS} s after ${rbIdx !== null ? "full reach-back" : "plant"}`;
  const cut = (idx: number | null, what: string) => {
    if (idx !== null && idx > start && idx < end) { end = idx; endWhat = what; }
  };
  cut(eventIdx(ctx, manual(ctx, "elbow-extension") ?? elbowExt), "elbow extension");
  cut(eventIdx(ctx, manual(ctx, "release")), "release");
  cut(ctx.wristPeak, "the throwing hand's fastest moment");
  if (end - start < 2) return nd("Not estimated: there is too little time between full reach-back and elbow extension/release to place the pocket.");

  const { dist, lead } = pocketSeries(ctx);
  let best: number | null = null, bestAny: number | null = null, usable = 0, leadKnown = false;
  for (let i = start + 1; i <= end; i++) {
    const d = dist[i];
    if (d === null || d === undefined) continue;
    usable++;
    if (bestAny === null || d < (dist[bestAny] as number)) bestAny = i;
    const l = lead[i];
    if (l !== null && l !== undefined) {
      leadKnown = true;
      if (l > 0 && (best === null || d < (dist[best] as number))) best = i;
    }
  }
  if (bestAny === null) return nd("Not estimated: the throwing wrist and shoulders were not reliably visible during the pull.");
  const elbowLeadSeen = best !== null;
  const idx = best ?? bestAny;
  const f = frames[idx];
  if (!f) return nd("Not estimated.");

  const total = end - start;
  const onEdge = idx === start + 1 || idx === end;
  const vis = meanVisibility(frames, [lm.arm.wrist, lm.arm.elbow, LM.leftShoulder, LM.rightShoulder], idx - 2, idx + 2);
  const viewConf: EventConfidence = setup.view === "side" ? "moderate" : "low";
  const confidence = minConfidence(
    "moderate",
    fpsConfidence(fps),
    visibilityConfidence(vis),
    viewConf,
    usable / total >= POWER_POCKET_PARAMS.minCoverage ? "moderate" : "low",
    rbIdx === null ? "low" : "moderate",
    onEdge ? "low" : "moderate",
    elbowLeadSeen || !leadKnown ? "moderate" : "low",
  );

  const notes = [
    `Estimated: between ${rbIdx !== null ? "full reach-back" : "plant"} and ${endWhat}, the frame where your throwing hand was closest to your chest` +
      (elbowLeadSeen ? " with the elbow still ahead of the hand (toward the target)." : "."),
  ];
  if (!elbowLeadSeen && leadKnown) notes.push("The elbow was never seen ahead of the hand in this window, so this is only the closest-to-chest frame.");
  if (!leadKnown) notes.push("Whether the elbow led can't be judged from this camera view, so only the hand-to-chest distance was used.");
  if (rbIdx === null) notes.push("Full reach-back wasn't available, so the search started at the plant.");
  if (onEdge) notes.push("The closest point was at the edge of the search window, so the true pocket may be outside it.");
  if (!ctx.aspectSupplied) notes.push("Video aspect ratio not supplied, so distances may be mis-scaled.");
  notes.push("A 2D estimate with untuned settings — step through the frames and set it yourself if it's off.");
  return {
    type: "power-pocket",
    status: "estimated",
    frame: f.frameIndex,
    timeMs: f.timeMs,
    uncertaintyMs: Math.max(2 * frameIntervalMs(fps), 25),
    confidence,
    note: notes.join(" "),
    detectorVersion: POWER_POCKET_VERSION,
  };
}

/**
 * The power-pocket moment used by measurements and the guided review, in order of preference:
 * a hand-marked power pocket; a hand-marked upper-arm acceleration (older analyses used it as the
 * pocket); the power-pocket estimate; the arm-acceleration estimate; elbow extension.
 */
export function pickPowerPocketEvent<T extends DetectedEvent>(events: readonly T[]): { event: T; fallback: "none" | "arm-acceleration" | "elbow-extension" } | null {
  const usable = (type: ThrowEventType) => {
    const list = events.filter((e) => e.type === type && e.status !== "not-detected" && e.frame !== null);
    return list.find((e) => e.status === "manual") ?? list[0];
  };
  const pp = usable("power-pocket"), arm = usable("arm-acceleration"), el = usable("elbow-extension");
  if (pp?.status === "manual") return { event: pp, fallback: "none" };
  if (arm?.status === "manual") return { event: arm, fallback: "arm-acceleration" };
  if (pp) return { event: pp, fallback: "none" };
  if (arm) return { event: arm, fallback: "arm-acceleration" };
  if (el) return { event: el, fallback: "elbow-extension" };
  return null;
}
