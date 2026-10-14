/**
 * Detector accuracy on labelled reference throws ("benchmark"). Pure: runs the CURRENT event
 * detectors on stored pose landmarks and compares them with the frames a person CONFIRMED.
 * Used by the in-app accuracy report and by `npm run benchmark` (scripts/benchmark.ts).
 *
 * Error = detected frame − confirmed frame (positive = the detector is LATE). Frames are the clip's
 * own frames; ms = frames ÷ capture ("filmed at") fps, i.e. real-world time. "Within ±1 frame"
 * counts every labelled throw, so a missed detection (not detected) counts as outside.
 */
import { detectEventsRealTime } from "../events/detect";
import { KEY_LABEL_EVENTS, MANUAL_DETECTOR_VERSION, THROW_EVENT_LABELS, type DetectedEvent, type EventStatus, type KeyLabelEvent } from "../events/types";
import type { CameraView, PoseFrame, ThrowSetup } from "../pose/types";
import { median } from "../stats";
import { effectiveCaptureFps } from "../timing";
import type { EventGuesser } from "../learning";

/** One labelled throw, as the benchmark needs it (built from a saved analysis or a dataset file). */
export interface ReferenceThrowInput {
  id: string;
  title: string;
  thrower: string;
  setup: ThrowSetup;
  /** Frame rate of the file as it plays (pose frames were sampled at this rate). */
  playbackFps: number;
  /** "Filmed at" frame rate; real-world time per frame = 1 / captureFps. */
  captureFps: number;
  /** Video width ÷ height, or null if unknown. */
  aspect: number | null;
  /** Pose frames with FILE (playback) times, as stored. */
  frames: PoseFrame[];
  /** Confirmed frame per key moment. Only confirmed moments are labels. */
  labels: Partial<Record<KeyLabelEvent, number>>;
}

/**
 * "blind": detectors see only the landmarks (what you get the moment a clip is analysed).
 * "anchored": the confirmed plant is given to the detectors as a hand mark, so events searched
 * around the plant (reach-back, hips, power pocket…) are scored without plant errors leaking in.
 */
export type BenchmarkMode = "blind" | "anchored";

export function detectOnReference(t: ReferenceThrowInput, mode: BenchmarkMode = "blind"): DetectedEvent[] {
  const fps = effectiveCaptureFps(t.playbackFps, t.captureFps);
  const manualEvents: DetectedEvent[] = [];
  const plant = t.labels["plant-foot-contact"];
  if (mode === "anchored" && plant !== undefined) {
    manualEvents.push({
      type: "plant-foot-contact", status: "manual", frame: plant, timeMs: (plant * 1000) / fps, uncertaintyMs: 500 / fps,
      confidence: "high", note: "Confirmed label (benchmark anchor).", detectorVersion: MANUAL_DETECTOR_VERSION,
    });
  }
  return detectEventsRealTime(t.frames, t.setup, t.playbackFps, t.captureFps, { aspect: t.aspect ?? undefined, manualEvents });
}

export interface EventScore {
  type: KeyLabelEvent;
  labelFrame: number;
  detectedFrame: number | null;
  detectedStatus: EventStatus;
  detectorVersion: string;
  /** detected − label, in frames (+ = detector late); null when not detected. */
  errorFrames: number | null;
  /** Same in real-world ms. */
  errorMs: number | null;
}

export interface ThrowScore {
  id: string;
  title: string;
  thrower: string;
  view: CameraView;
  captureFps: number;
  events: EventScore[];
}

export function scoreThrow(t: ReferenceThrowInput, detected: readonly DetectedEvent[]): ThrowScore {
  const fps = effectiveCaptureFps(t.playbackFps, t.captureFps);
  const events: EventScore[] = [];
  for (const type of KEY_LABEL_EVENTS) {
    const label = t.labels[type];
    if (label === undefined) continue;
    const d = detected.find((e) => e.type === type);
    const has = !!d && d.status !== "not-detected" && d.frame !== null;
    const errorFrames = has ? (d!.frame as number) - label : null;
    events.push({
      type,
      labelFrame: label,
      detectedFrame: has ? (d!.frame as number) : null,
      detectedStatus: d?.status ?? "not-detected",
      detectorVersion: d?.detectorVersion ?? "none",
      errorFrames,
      errorMs: errorFrames === null ? null : (errorFrames * 1000) / fps,
    });
  }
  return { id: t.id, title: t.title, thrower: t.thrower, view: t.setup.view, captureFps: fps, events };
}

export function benchmarkThrows(throws: readonly ReferenceThrowInput[], mode: BenchmarkMode = "blind"): ThrowScore[] {
  return throws.map((t) => scoreThrow(t, detectOnReference(t, mode)));
}

export interface AccuracyRow {
  event: KeyLabelEvent;
  view: CameraView | "all";
  /** Throws with a confirmed label for this event. */
  labelled: number;
  /** …of which the detector returned a frame. */
  detected: number;
  /** Median / worst |error| over detected throws (null when none). */
  medianAbsFrames: number | null;
  worstAbsFrames: number | null;
  medianAbsMs: number | null;
  worstAbsMs: number | null;
  /** Median signed error (ms): + = detector tends to be late, − = early. */
  medianSignedMs: number | null;
  /** Share of LABELLED throws within ±1 / ±2 frames (missed ones count as outside), 0–1. */
  within1: number | null;
  within2: number | null;
  /** Id of the throw with the largest |error| (or a missed one), to open it. */
  worstThrowId: string | null;
}

/** Rows per event × view, plus an "all views" row per event. Events with no labels are left out. */
export function accuracyTable(scores: readonly ThrowScore[]): AccuracyRow[] {
  const rows: AccuracyRow[] = [];
  const views = [...new Set(scores.map((s) => s.view))].sort();
  for (const event of KEY_LABEL_EVENTS) {
    for (const view of ["all" as const, ...views]) {
      const items = scores
        .filter((s) => view === "all" || s.view === view)
        .flatMap((s) => s.events.filter((e) => e.type === event).map((e) => ({ s, e })));
      if (items.length === 0) continue;
      const det = items.filter((x) => x.e.errorFrames !== null);
      const absF = det.map((x) => Math.abs(x.e.errorFrames as number));
      const absMs = det.map((x) => Math.abs(x.e.errorMs as number));
      const missed = items.find((x) => x.e.errorFrames === null);
      let worst: (typeof items)[number] | undefined = missed;
      if (!worst) for (const x of det) if (!worst || Math.abs(x.e.errorMs as number) > Math.abs(worst.e.errorMs as number)) worst = x;
      rows.push({
        event,
        view,
        labelled: items.length,
        detected: det.length,
        medianAbsFrames: median(absF),
        worstAbsFrames: absF.length ? Math.max(...absF) : null,
        medianAbsMs: median(absMs),
        worstAbsMs: absMs.length ? Math.max(...absMs) : null,
        medianSignedMs: median(det.map((x) => x.e.errorMs as number)),
        within1: items.filter((x) => x.e.errorFrames !== null && Math.abs(x.e.errorFrames) <= 1).length / items.length,
        within2: items.filter((x) => x.e.errorFrames !== null && Math.abs(x.e.errorFrames) <= 2).length / items.length,
        worstThrowId: worst?.s.id ?? null,
      });
    }
  }
  return rows;
}

/** Plain-text table for the command line. */
export function formatAccuracyTable(rows: readonly AccuracyRow[]): string {
  const head = ["Event", "View", "Labelled", "Found", "Median err (fr)", "Worst (fr)", "Median (ms)", "Worst (ms)", "Bias (ms)", "±1 fr", "±2 fr"];
  const f = (n: number | null, d = 1) => (n === null ? "—" : n.toFixed(d));
  const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);
  const body = rows.map((r) => [
    THROW_EVENT_LABELS[r.event],
    r.view === "all" ? "all views" : r.view,
    String(r.labelled),
    String(r.detected),
    f(r.medianAbsFrames),
    f(r.worstAbsFrames, 0),
    f(r.medianAbsMs, 0),
    f(r.worstAbsMs, 0),
    r.medianSignedMs === null ? "—" : `${r.medianSignedMs > 0 ? "+" : ""}${r.medianSignedMs.toFixed(0)}`,
    pct(r.within1),
    pct(r.within2),
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((b) => (b[i] as string).length)));
  const line = (cells: string[]) => cells.map((c, i) => (i < 2 ? c.padEnd(widths[i] as number) : c.padStart(widths[i] as number))).join("  ");
  return [line(head), widths.map((w) => "-".repeat(w)).join("  "), ...body.map(line)].join("\n");
}

/**
 * Scores ANY EventGuesser (src/core/learning) on labelled throws, in the same ThrowScore format as
 * the current detectors, so a future template matcher / learned model can be compared like for
 * like with `accuracyTable()`. "anchored" gives the guesser the confirmed plant as a known moment.
 * Hint-only guesses (kind "hint", e.g. the release starting point) count as missed.
 */
export function benchmarkGuesser(guesser: EventGuesser, throws: readonly ReferenceThrowInput[], mode: BenchmarkMode = "blind"): ThrowScore[] {
  return throws.map((t) => {
    const plant = t.labels["plant-foot-contact"];
    const guesses = guesser.guess({
      frames: t.frames, setup: t.setup, playbackFps: t.playbackFps, captureFps: t.captureFps, aspect: t.aspect,
      known: mode === "anchored" && plant !== undefined ? { "plant-foot-contact": plant } : {},
    });
    const detected: DetectedEvent[] = guesses.map((g) => ({
      type: g.type,
      status: g.frame === null || g.kind === "hint" ? "not-detected" : "estimated",
      frame: g.kind === "hint" ? null : g.frame,
      timeMs: null,
      uncertaintyMs: 0,
      confidence: g.confidence >= 0.7 ? "high" : g.confidence >= 0.4 ? "moderate" : "low",
      note: g.note,
      detectorVersion: guesser.id,
    }));
    return scoreThrow(t, detected);
  });
}
