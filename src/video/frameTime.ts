/** Frame ↔ time helpers for the player and the pose pipeline. Pure. */
import { assertValidFps, msToFrame } from "../core/units";

/**
 * Time in SECONDS (for `video.currentTime`) to seek to so that frame `frame` is shown.
 * Targets the middle of the frame, which avoids landing on the previous frame due to
 * rounding in the browser's seek implementation.
 */
export function frameToSeekTime(frame: number, fps: number): number {
  assertValidFps(fps);
  return (Math.max(0, frame) + 0.5) / fps;
}

/** 0-based index of the frame shown at presentation time `ms`. */
export function timeToFrame(ms: number, fps: number): number {
  return msToFrame(ms, fps);
}

/** Number of whole frames in a clip of `durationMs` at `fps` (at least 1 for a non-empty clip). */
export function frameCountFor(durationMs: number, fps: number): number {
  assertValidFps(fps);
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  return Math.max(1, Math.floor((durationMs * fps) / 1000 + 1e-6));
}
