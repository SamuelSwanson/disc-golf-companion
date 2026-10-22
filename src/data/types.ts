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
