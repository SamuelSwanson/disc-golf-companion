/**
 * Pure decision logic for the guided review, so it can be tested without a DOM or a video:
 * - the quick check (confirm plant, mark release),
 * - the "play and pause at each moment" loop,
 * - the end-of-review summary.
 */
import type { DetectedEvent, ThrowEventType } from "../../../core/events/types";
import { THROW_PHASE_LABELS, type ReviewMoment } from "../../../core/review/types";

// ---------- Quick check ----------

export type QuickCheckStep = "plant" | "release" | "done";
export const QUICK_CHECK_EVENTS: Record<Exclude<QuickCheckStep, "done">, ThrowEventType> = {
  plant: "plant-foot-contact",
  release: "release",
};

export interface QuickCheckSkips {
  plant: boolean;
  release: boolean;
}

/** An event counts as checked once the user has marked/confirmed it (status "manual"). */
export function isConfirmed(events: DetectedEvent[], type: ThrowEventType): boolean {
  const e = events.find((x) => x.type === type);
  return !!e && e.status === "manual" && e.frame !== null;
}

/** The app's own guess for an event (auto/estimated with a frame), or null. */
export function guessFor(events: DetectedEvent[], type: ThrowEventType): DetectedEvent | null {
  const e = events.find((x) => x.type === type);
  return e && e.frame !== null && (e.status === "auto" || e.status === "estimated") ? e : null;
}

/** Which quick-check step to show. `override` forces a step (when the user asks to re-check). */
export function quickCheckStep(events: DetectedEvent[], skips: QuickCheckSkips, override: QuickCheckStep | null = null): QuickCheckStep {
  if (override) return override;
  if (!skips.plant && !isConfirmed(events, "plant-foot-contact")) return "plant";
  if (!skips.release && !isConfirmed(events, "release")) return "release";
  return "done";
}

/** The step after `step` when re-checking (re-check walks plant → release → done). */
export function nextOverride(step: QuickCheckStep): QuickCheckStep | null {
  return step === "plant" ? "release" : null;
}

// ---------- Play review ----------

export interface ReviewStop {
  moment: ReviewMoment;
  frame: number;
}

/** Moments the review pauses at: those with a frame, in frame order (phase order on ties). */
export function reviewStops(moments: ReviewMoment[]): ReviewStop[] {
  return moments
    .map((m, i) => ({ m, i }))
    .filter((x): x is { m: ReviewMoment & { frame: number }; i: number } => x.m.frame !== null)
    .sort((a, b) => a.m.frame - b.m.frame || a.i - b.i)
    .map((x) => ({ moment: x.m, frame: x.m.frame }));
}

/** How many stops are at or before `frame` (so the review can resume from there). */
export function stopsPassed(stops: readonly { frame: number }[], frame: number): number {
  return stops.filter((st) => st.frame <= frame).length;
}

export const SKIP_REASON_FALLBACK = "Couldn't be found in this clip.";

/** Frames of lead-in before a stop, so the user sees the movement arrive (≈0.75 s, at least 3). */
export function leadInFrames(fps: number): number {
  return Math.max(3, Math.round((fps > 0 ? fps : 30) * 0.75));
}

/** Where "Play review" starts. */
export function reviewStartFrame(stops: ReviewStop[], fps: number): number {
  const first = stops[0];
  return first ? Math.max(0, first.frame - leadInFrames(fps)) : 0;
}

/** Where "Replay this part" starts: a lead-in before the stop, but after the previous stop. */
export function replayStartFrame(stops: ReviewStop[], index: number, fps: number): number {
  const stop = stops[index];
  if (!stop) return 0;
  const prev = stops[index - 1];
  const floor = prev ? Math.min(prev.frame + 1, stop.frame) : 0;
  return Math.max(floor, stop.frame - leadInFrames(fps));
}

export type TickAction = { kind: "none" } | { kind: "pause"; index: number; frame: number } | { kind: "finish" } | { kind: "interrupted" };

/**
 * While the review is playing: pause when the frame reaches (or jumps past) the next stop.
 * `lastIndex` = index of the stop we last paused at (-1 before the first).
 * `hasStarted` = playback has been observed running since we asked it to play (so the
 * not-yet-playing render right after play() isn't mistaken for the user pausing).
 */
export function reviewTick(p: {
  stops: readonly { frame: number }[];
  lastIndex: number;
  frame: number;
  playing: boolean;
  hasStarted: boolean;
  frameCount: number;
}): TickAction {
  const next = p.lastIndex + 1;
  const target = p.stops[next];
  if (!target) return { kind: "finish" };
  if (p.frame >= target.frame) return { kind: "pause", index: next, frame: target.frame };
  if (!p.playing && p.hasStarted) {
    // Playback stopped by itself at the end of the clip: show the next stop anyway.
    if (p.frame >= p.frameCount - 1) return { kind: "pause", index: next, frame: target.frame };
    return { kind: "interrupted" };
  }
  return { kind: "none" };
}

export type ContinueAction = { kind: "show"; index: number; frame: number } | { kind: "play" } | { kind: "finish" };

/** What "Continue" does from stop `index` with the video at `frame`. */
export function continueAction(stops: readonly { frame: number }[], index: number, frame: number): ContinueAction {
  const next = stops[index + 1];
  if (!next) return { kind: "finish" };
  // Two stops on the same (or an earlier) frame: no need to play, just show the next card.
  if (next.frame <= frame) return { kind: "show", index: index + 1, frame: next.frame };
  return { kind: "play" };
}

// ---------- Summary ----------

export interface ReviewSummary {
  headline: string;
  worthALook: ReviewMoment[];
  unclear: ReviewMoment[];
  skipped: ReviewMoment[];
  drillIds: string[];
}

function phaseList(ms: ReviewMoment[]): string {
  const names = ms.map((m) => THROW_PHASE_LABELS[m.phase]);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function summarizeReview(moments: ReviewMoment[]): ReviewSummary {
  const worthALook = moments.filter((m) => m.flag === "worth-a-look");
  const unclear = moments.filter((m) => m.flag === "unclear" && m.frame !== null);
  const skipped = moments.filter((m) => m.frame === null);
  const drillIds: string[] = [];
  for (const m of worthALook) for (const d of m.drillIds) if (!drillIds.includes(d)) drillIds.push(d);
  const n = worthALook.length;
  const headline =
    n === 0 ? "Nothing was flagged in this clip." : `${n} ${n === 1 ? "thing" : "things"} worth a look: ${phaseList(worthALook)}.`;
  return { headline, worthALook, unclear, skipped, drillIds };
}
