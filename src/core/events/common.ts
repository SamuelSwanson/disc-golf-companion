import type { CameraView, PoseFrame } from "../pose/types";
import { MIN_RELIABLE_VISIBILITY } from "../pose/types";
import type { DetectedEvent, EventConfidence, ThrowEventType } from "./types";

const RANK: Record<EventConfidence, number> = { low: 0, moderate: 1, high: 2 };

export function minConfidence(...c: EventConfidence[]): EventConfidence {
  return c.reduce((a, b) => (RANK[b] < RANK[a] ? b : a), "high" as EventConfidence);
}

/** fps precision policy (ARCHITECTURE Q4): ≥120 high-capable, ≥60 moderate, below that low. */
export function fpsConfidence(fps: number): EventConfidence {
  if (fps >= 120) return "high";
  if (fps >= 60) return "moderate";
  return "low";
}

export function frameIntervalMs(fps: number): number {
  return 1000 / fps;
}

/** Visibility-based confidence from the mean raw visibility of the landmarks used. */
export function visibilityConfidence(meanVisibility: number): EventConfidence {
  if (meanVisibility >= 0.8) return "high";
  if (meanVisibility >= MIN_RELIABLE_VISIBILITY + 0.1) return "moderate";
  return "low";
}

/** Mean raw visibility of landmarks over frames [from, to] (array indices), missing counts as 0. */
export function meanVisibility(frames: PoseFrame[], landmarks: number[], from: number, to: number): number {
  let sum = 0, n = 0;
  for (let i = Math.max(0, from); i <= Math.min(frames.length - 1, to); i++) {
    const l = frames[i]?.landmarks;
    for (const idx of landmarks) {
      sum += l?.[idx]?.visibility ?? 0;
      n++;
    }
  }
  return n ? sum / n : 0;
}

export function notDetected(type: ThrowEventType, fps: number, note: string, detectorVersion: string): DetectedEvent {
  return {
    type,
    status: "not-detected",
    frame: null,
    timeMs: null,
    uncertaintyMs: Number.isFinite(fps) && fps > 0 ? frameIntervalMs(fps) / 2 : 0,
    confidence: "low",
    note,
    detectorVersion,
  };
}

export function viewName(view: CameraView): string {
  return view === "front-oblique" ? "front-oblique" : view;
}

/** Index of the maximum non-null value in [from, to]; null if none. */
export function argMax(values: (number | null)[], from = 0, to = values.length - 1): number | null {
  let best: number | null = null;
  for (let i = Math.max(0, from); i <= Math.min(values.length - 1, to); i++) {
    const v = values[i];
    if (v === null || v === undefined) continue;
    if (best === null || v > (values[best] as number)) best = i;
  }
  return best;
}
