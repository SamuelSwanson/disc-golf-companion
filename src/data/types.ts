import type { DetectedEvent } from "../core/events/types";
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
  /** fps the user confirmed; all timing uses this. */
  fps: number;
  frames: PoseFrame[];
  modelUsed: "full" | "heavy" | null;
  events: DetectedEvent[];
  measurements: Measurement[];
  notes: string;
  /** Small JPEG data URL for lists. */
  thumbnail: string | null;
  isSample: boolean;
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
