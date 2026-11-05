import type { DetectedEvent, KeyLabelEvent } from "../core/events/types";
import type { LiveSessionSummary } from "../core/live/summary";
import type { Tempo } from "../core/live/types";
import type { Measurement } from "../core/measurements/types";
import type { PoseFrame, ThrowSetup } from "../core/pose/types";
import type { VideoMetadata } from "../video/types";

/** Persisted video analysis. Stored in IndexedDB. The video file itself is NOT stored by default. */
export interface VideoAnalysisRecord {
  id: string;
  createdAt: string; // ISO
  updatedAt: string; // ISO
  title: string;
  setup: ThrowSetup;
  video: VideoMetadata;
  /**
   * Frame rate of the video FILE as it plays back, confirmed by the user. Frames are seeked and
   * pose-sampled at this rate (frame n ↔ file time (n + 0.5) / fps).
   */
  fps: number;
  /**
   * Frame rate the CAMERA recorded at ("filmed at"), e.g. 240 for a slow-motion clip saved to play
   * at 30 fps. All real-world timing (event times, intervals, uncertainties, precision) uses this.
   * Absent = same as `fps` (normal speed). Added in database version 2.
   */
  captureFps?: number;
  /** Reference-labelling info (labelled throws for accuracy checks / training data). Absent = not a reference. */
  reference?: ReferenceInfo;
  frames: PoseFrame[];
  modelUsed: "full" | "heavy" | null;
  events: DetectedEvent[];
  measurements: Measurement[];
  notes: string;
  /** Small JPEG data URL for lists. */
  thumbnail: string | null;
  isSample: boolean;
}

/** One confirmed label: the frame the user explicitly confirmed for a key moment. */
export interface ReferenceLabel {
  frame: number;
  /** ISO time the user pressed Confirm. */
  confirmedAt: string;
}

/**
 * A labelled reference throw. Style, handedness, camera view and target direction come from the
 * analysis setup, and the capture fps from `captureFps` (single source of truth).
 * ONLY events in `labels` count as labels — the user confirmed each one explicitly.
 */
export interface ReferenceInfo {
  /** Included in the accuracy report and dataset export. */
  isReference: boolean;
  /** Free text, e.g. "Me", "Friend A", "Pro: <name>". */
  thrower: string;
  /** Where the clip came from and what permission there is to use it. */
  source: string;
  labels: Partial<Record<KeyLabelEvent, ReferenceLabel>>;
}

/**
 * One finished Live Coach session (database version 4). Only the summary is kept: drill, dates,
 * views, reps per view, pass rate per check, the most common fault and the coaching mode.
 * No video and no pose frames are ever stored.
 */
export interface LiveSessionRecord extends LiveSessionSummary {
  id: string;
  /** Coached-sequence drills: free reps (no step calls) was on when the session ended. */
  freeReps: boolean;
  /** Coached-sequence drills with step calls: the tempo in use when the session ended; otherwise null. */
  tempo: Tempo | null;
}

/** The throws of one camera view in a set of test throws. */
export interface GuidedViewSet {
  /** Median of the scored throws, 0–100; null when none could be scored. */
  score: number | null;
  /** Each attempt's score (null = not scored). */
  throwScores: (number | null)[];
  spread: number | null;
}

/**
 * One set of test throws (before or after the drills) in a saved Guided Session. Since the
 * side + rear sets (2026-10-31), `score` is the combined score of both views and `spread` the
 * larger of the views' spreads; older sessions had one view, and `score` is its median.
 */
export interface GuidedThrowSet {
  /** 0–100; null when none could be scored. */
  score: number | null;
  /** Each attempt's score (null = not scored), in the order thrown. */
  throwScores: (number | null)[];
  spread: number | null;
  /** Per camera view (absent in sessions saved before the side + rear sets). */
  views?: Partial<Record<"side" | "rear", GuidedViewSet>>;
}

/**
 * A finished Guided Session (test throws → drills → retest). Summary only: no video and no pose
 * frames are ever stored.
 */
export interface GuidedSessionRecord {
  id: string;
  startedAt: string;
  endedAt: string;
  /** The view the test throws started in (older sessions: their only view). */
  view: "side" | "rear";
  style: "backhand" | "forehand";
  handedness: "right" | "left";
  /** auto: hand and style were worked out from the throws. */
  playerSource: "auto" | "user";
  before: GuidedThrowSet;
  /** Null when the session ended before the retest. */
  after: GuidedThrowSet | null;
  /** After − before (combined scores), and whether it beat the throw-to-throw wobble. */
  change: { delta: number; clear: boolean } | null;
  /** After − before per camera view (absent in sessions saved before the side + rear sets). */
  viewChanges?: Partial<Record<"side" | "rear", { delta: number; clear: boolean }>>;
  /** What to work on, from the test throws (`view`: the view it was seen from most). */
  focus: { ruleId: string; title: string; seenIn: number; throws: number; view?: "side" | "rear" }[];
  drills: { id: string; status: "todo" | "now" | "done" | "skipped"; reps: number }[];
  /** Per target range: mean points (0 off target … 1 on target) before and after, from `view`. */
  items: { key: string; label: string; before: number; after: number; delta: number; view?: "side" | "rear" }[];
  /** Camera frame rate the test throws were measured at (median), if known. */
  captureFps: number | null;
}

/** One day of a saved 2-week plan: what to do (see core/plan PlanDay) and when it was ticked off. */
export interface PlanDayRecord {
  /** 1–14. */
  day: number;
  kind: "practice" | "retest";
  tempo: Tempo | null;
  minutes: number;
  drills: { drillId: string; ruleId: string | null; tempo: Tempo; reps: number; minutes: number }[];
  /** ISO time the day was ticked off (its session finished, or marked done by hand); null = not yet. */
  completedAt: string | null;
  /** The day run hands-free (issue #57): reps per drill. No video, no pose frames. Absent when ticked off by hand. */
  summary?: PlanDaySummary;
}

/** What a hands-free plan day did, drill by drill. */
export interface PlanDaySummary {
  startedAt: string;
  endedAt: string;
  /** In the order they ran. `target`: the plan's reps; skipped = no reps; todo = not reached. */
  drills: { drillId: string; reps: number; target: number; status: "done" | "skipped" | "todo" }[];
}

/**
 * A 2-week plan (issue #55): written after a Guided Session's throw test, 13 practice days, then the
 * throw test again on day 14. Days change as they are ticked off; nothing else changes after saving.
 */
export interface PlanRecord {
  id: string;
  createdAt: string;
  /** The Guided Session whose throw test the plan was written from (null if unknown). */
  sessionId: string | null;
  style: "backhand" | "forehand";
  /** What the plan works on, most important first (empty: an all-round plan). */
  fixes: { ruleId: string; title: string }[];
  /** Combined score of the throw test the plan started from (the "before" of day 14). */
  startScore: number | null;
  days: PlanDayRecord[];
  /** The day-14 throw test, once done: its session and combined score (the "after"). */
  retest: { sessionId: string | null; score: number | null } | null;
  /** When the plan finished (day 14 done) or was replaced by a newer plan; null while running. */
  endedAt: string | null;
}

/**
 * Where a throw's numbers came from. Today only "techdisc" and "csv" are created (by the CSV
 * import on the Throws page). The others are reserved so the same record can later hold numbers
 * typed in by hand, measured from phone slow-motion video, or from a smartwatch, each with its
 * own accuracy: a sensor disc measures the disc itself, a camera or watch only estimates it.
 */
export type ThrowSource = "techdisc" | "csv" | "manual" | "camera" | "watch";

/**
 * A throw's flight numbers. Every one is optional: each source measures a different set, and a
 * CSV may leave cells empty.
 *
 * CANONICAL UNITS (the only units stored; convert for display with the units setting):
 * speed in metres per second, distance in metres, angles in degrees, spin in revolutions per
 * minute. Angles keep the sign the source used; TechDisc's sign conventions (which way is
 * "positive" hyzer or nose) are not confirmed against a real export yet.
 */
export interface ThrowMetrics {
  speedMps?: number;
  spinRpm?: number;
  launchDeg?: number;
  noseDeg?: number;
  hyzerDeg?: number;
  wobbleDeg?: number;
  /** Spin speed at the rim ÷ forward speed (TechDisc's "advance ratio"). No unit. */
  advanceRatio?: number;
  /** TechDisc's distance is an estimate from the release numbers, not a measured landing spot. */
  distanceM?: number;
}

/** Which file a throw was imported from. Every throw from one import shares the same batchId. */
export interface ThrowImportInfo {
  batchId: string;
  fileName: string;
  importedAt: string; // ISO
  /** Line in the file the throw came from (the header is line 1). */
  line: number;
  /** How the columns were read: recognised as a TechDisc export, or matched by hand. */
  format: "techdisc" | "mapped";
}

/** One throw's flight numbers (database version 6). Kept apart from video analyses. */
export interface ThrowRecord {
  id: string;
  source: ThrowSource;
  /** The source's own id for the throw (e.g. TechDisc's), or null when it has none. */
  sourceId: string | null;
  /**
   * Same key = same throw, so importing a file twice adds nothing new. "techdisc:<id>" when the
   * source gives an id; otherwise "<source>:t<epoch ms>|s<speed in m/s, 1 decimal>".
   */
  dedupeKey: string;
  thrownAt: string; // ISO
  /** Backhand / forehand when the source's label maps onto one; null otherwise (e.g. a roller). */
  style: "backhand" | "forehand" | null;
  /** The source's own label for the style, kept as written (e.g. "Backhand", "Thumber"). */
  styleRaw: string | null;
  /** The source's shot-shape label, kept as written (e.g. TechDisc's "Hyzer", "Flat"). */
  shapeRaw: string | null;
  metrics: ThrowMetrics;
  tags: string;
  notes: string;
  /** Null for throws that didn't come from a file. */
  importInfo: ThrowImportInfo | null;
}

export interface SettingsRecord {
  id: "settings";
  defaultHandedness: "right" | "left";
  defaultStyle: "backhand" | "forehand";
  units: "mph" | "kmh";
  poseModel: "full" | "heavy";
  /** User consented to downloading the heavy model from Google's CDN. */
  heavyModelConsent: boolean;
  lastBackupAt: string | null;
  /**
   * Opt-in: moments fixed by hand in Video Analysis count as labels in the accuracy report and the
   * dataset export. Absent = off.
   */
  countCorrectionsAsLabels?: boolean;
}

export const DEFAULT_SETTINGS: SettingsRecord = {
  id: "settings",
  defaultHandedness: "right",
  defaultStyle: "backhand",
  units: "mph",
  poseModel: "full",
  heavyModelConsent: false,
  lastBackupAt: null,
};
