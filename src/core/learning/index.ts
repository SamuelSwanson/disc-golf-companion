/**
 * EVENT GUESSERS — the plug-in point for anything that turns pose frames into key-moment guesses.
 *
 * Today there is exactly one guesser: the hand-written detectors in src/core/events, wrapped by
 * `currentDetectorsGuesser`. A future template matcher or learned model trained on the shipped
 * training set (datasets/*.json) must implement the same `EventGuesser` interface, so that:
 *   - the Training page can pre-place its guesses for faster labelling (src/features/training), and
 *   - `benchmarkGuesser()` (src/core/benchmark) can score it on exactly the same labelled throws as
 *     the current detectors, so it is only switched on once it is PROVEN better.
 *
 * Rules for a guesser:
 *   - Pure and deterministic: no DOM, no network, no clock. Same input → same output.
 *   - Input frames carry FILE (playback) time, as stored. Use `toRealTimeFrames` / `captureFps`
 *     (src/core/timing) for anything measured in real-world time.
 *   - Frame numbers in the output use the same numbering as `frames[].frameIndex` (a trimmed clip
 *     may start at e.g. frame 812).
 *   - Never invent a moment: return `frame: null` with a reason when there's no evidence.
 *   - `confidence` is 0–1 and means "how likely the guess is within ±2 frames of a person's label".
 *     Hand-written detectors don't know that probability, so they map their high/moderate/low levels
 *     to rough fixed values (CONFIDENCE_VALUE) — a trained model should report a calibrated value.
 *
 * Deliberately NOT built yet (owner's decision): no template matching and no learned model until
 * real labelled data shows one beats the current detectors.
 */
import { detectEventsRealTime, suggestReleaseWindow } from "../events/detect";
import { KEY_LABEL_EVENTS, MANUAL_DETECTOR_VERSION, type DetectedEvent, type EventConfidence, type KeyLabelEvent } from "../events/types";
import type { CameraView, PoseFrame, ThrowSetup } from "../pose/types";
import { effectiveCaptureFps, toRealTimeFrames } from "../timing";

/** Everything a guesser may use. */
export interface GuessInput {
  /** Pose frames with FILE (playback) times, sorted by frameIndex. May be a trimmed section. */
  frames: PoseFrame[];
  setup: ThrowSetup;
  /** Frame rate of the file as it plays (pose frames were sampled at this rate). */
  playbackFps: number;
  /** "Filmed at" frame rate; null/undefined = same as playbackFps. */
  captureFps?: number | null;
  /** Video width ÷ height, or null when unknown. */
  aspect?: number | null;
  /**
   * Moments a person has already confirmed (frame numbers). A guesser may anchor on them (e.g.
   * search for full reach-back around a confirmed plant) but must not move them.
   */
  known?: Partial<Record<KeyLabelEvent, number>>;
}

export interface EventGuess {
  type: KeyLabelEvent;
  /** Guessed frame (same numbering as frameIndex), or null when it can't be placed. */
  frame: number | null;
  /** 0–1: rough chance the guess is within ±2 frames of a person's label. 0 when frame is null. */
  confidence: number;
  /** "estimate" = evidence-based guess; "hint" = only a starting point to look from (e.g. release). */
  kind: "estimate" | "hint";
  /** Plain-language note: how it was found, or why not. */
  note: string;
}

export interface EventGuesser {
  /** Stable id, e.g. "current-detectors-v1" or "template-match-v1". Stored with benchmark results. */
  id: string;
  /** One plain-language line for reports. */
  description: string;
  /** One guess per KEY_LABEL_EVENTS entry, in that order. */
  guess(input: GuessInput): EventGuess[];
}

/** Rough fixed values for the hand-written detectors' confidence levels (not calibrated). */
export const CONFIDENCE_VALUE: Record<EventConfidence, number> = { high: 0.8, moderate: 0.5, low: 0.25 };

/** Follow-through guess: this long after release (real-world seconds). */
export const FOLLOW_THROUGH_AFTER_RELEASE_S = 0.15;

function manualAt(type: KeyLabelEvent, frame: number, frames: PoseFrame[], captureFps: number, playbackFps: number): DetectedEvent {
  const pose = frames.find((f) => f.frameIndex === frame);
  const playbackMs = pose?.timeMs ?? ((frame + 0.5) * 1000) / playbackFps;
  return {
    type, status: "manual", frame, timeMs: (playbackMs * playbackFps) / captureFps, uncertaintyMs: 500 / captureFps,
    confidence: "high", note: "Confirmed by a person.", detectorVersion: MANUAL_DETECTOR_VERSION,
  };
}

/** The app's current hand-written detectors, as an EventGuesser. */
export const currentDetectorsGuesser: EventGuesser = {
  id: "current-detectors-v1",
  description: "The app's hand-written detectors (src/core/events), plus a release hint and a follow-through shortly after release.",
  guess(input) {
    const { frames, setup, playbackFps } = input;
    const known = input.known ?? {};
    const capture = effectiveCaptureFps(playbackFps, input.captureFps);
    const out = new Map<KeyLabelEvent, EventGuess>();
    if (frames.length === 0 || !(playbackFps > 0)) {
      return KEY_LABEL_EVENTS.map((type) => ({ type, frame: null, confidence: 0, kind: "estimate", note: "No pose data to guess from." }));
    }
    const manualEvents = (Object.entries(known) as [KeyLabelEvent, number][]).map(([t, f]) => manualAt(t, f, frames, capture, playbackFps));
    let detected: DetectedEvent[] = [];
    try {
      detected = detectEventsRealTime(frames, setup, playbackFps, input.captureFps, { aspect: input.aspect ?? undefined, manualEvents });
    } catch {
      detected = [];
    }
    for (const type of KEY_LABEL_EVENTS) {
      const d = detected.find((e) => e.type === type);
      if (d && d.status !== "not-detected" && d.frame !== null && d.status !== "manual")
        out.set(type, { type, frame: d.frame, confidence: CONFIDENCE_VALUE[d.confidence], kind: "estimate", note: d.note });
      else out.set(type, { type, frame: null, confidence: 0, kind: "estimate", note: d?.note ?? "Not detected." });
    }
    // Release: never detected — a hint near the fastest throwing-hand movement, to start looking from.
    if (known.release === undefined) {
      const hint = suggestReleaseWindow(toRealTimeFrames(frames, playbackFps, input.captureFps), setup, capture, { aspect: input.aspect ?? undefined });
      if (hint)
        out.set("release", { type: "release", frame: Math.round((hint.startFrame + hint.endFrame) / 2), confidence: 0.1, kind: "hint", note: hint.note });
    }
    // Follow-through: a moment after the release (confirmed, else the hint).
    const rel = known.release ?? out.get("release")?.frame ?? null;
    if (rel !== null) {
      const last = frames[frames.length - 1]!.frameIndex;
      const f = Math.min(last, rel + Math.max(2, Math.round(capture * FOLLOW_THROUGH_AFTER_RELEASE_S)));
      if (f > rel) out.set("follow-through", { type: "follow-through", frame: f, confidence: 0.1, kind: "hint", note: "A moment after release (approximate)." });
    }
    return KEY_LABEL_EVENTS.map((t) => out.get(t)!);
  },
};

/** Throws per camera view, for "training set: N throws (side X, rear Y)". */
export interface TrainingSetSummary {
  total: number;
  byView: Partial<Record<CameraView, number>>;
}

export function summarizeTrainingSet(throws: ReadonlyArray<{ view: CameraView }>): TrainingSetSummary {
  const byView: Partial<Record<CameraView, number>> = {};
  for (const t of throws) byView[t.view] = (byView[t.view] ?? 0) + 1;
  return { total: throws.length, byView };
}

const VIEW_WORDS: Record<CameraView, string> = { side: "side", rear: "rear", "front-oblique": "front-oblique", other: "other" };

/** "23 throws — side view 15, rear 8" (views with throws only, most first). */
export function describeTrainingSet(s: TrainingSetSummary): string {
  const n = `${s.total} throw${s.total === 1 ? "" : "s"}`;
  const parts = (Object.entries(s.byView) as [CameraView, number][])
    .filter(([, c]) => c > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([v, c], i) => `${VIEW_WORDS[v]}${i === 0 ? " view" : ""} ${c}`);
  return parts.length ? `${n} — ${parts.join(", ")}` : n;
}
