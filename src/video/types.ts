import type { PoseFrame } from "../core/pose/types";

export interface VideoMetadata {
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  durationMs: number;
  width: number;
  height: number;
  /** Best-effort estimate from the browser; the user confirms or corrects it. */
  estimatedFps: number | null;
  /** Fingerprint used to re-attach the same file later (size + duration + hash of first MB). */
  fingerprint: string;
}

export interface PoseRunProgress {
  framesDone: number;
  framesTotal: number;
}

export interface PoseRunOptions {
  /** Frame rate to sample at; normally the confirmed video fps. */
  fps: number;
  model: "full" | "heavy";
  onProgress?: (p: PoseRunProgress) => void;
  signal?: AbortSignal;
}

export interface PoseRunResult {
  frames: PoseFrame[];
  /** Fraction of frames with a detected person, 0–1. */
  detectionRate: number;
  modelUsed: "full" | "heavy";
  processingMs: number;
}
