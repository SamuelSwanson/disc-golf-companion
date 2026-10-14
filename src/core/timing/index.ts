/**
 * Real-world time vs. video playback time ("filmed at" frame rate).
 *
 * A phone slow-motion clip is often CAPTURED at 120 or 240 frames per second but SAVED to play back
 * at 30 fps. Every frame in the file is still a real camera frame, but the file's clock runs
 * slower than real life by captureFps ÷ playbackFps (8× for 240 → 30). If the app used the file's
 * clock, every time, interval and uncertainty would be 8× too long.
 *
 * Two numbers, kept separate on purpose:
 * - playbackFps: frames per second of the FILE as it plays. Used to seek the video and to sample
 *   pose frames (frame n is at file time (n + 0.5) / playbackFps). PoseFrame.timeMs is file time.
 * - captureFps: frames per second the CAMERA recorded ("filmed at"). One frame = 1 / captureFps of
 *   real time. All event times, intervals, uncertainties and precision ratings use this.
 *
 * When the clip is not slow motion the two are equal. Pure functions only.
 */
import type { PoseFrame } from "../pose/types";

function validFps(n: number | null | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

/** The capture rate in use: captureFps when given and valid, else the playback rate. */
export function effectiveCaptureFps(playbackFps: number, captureFps?: number | null): number {
  return validFps(captureFps) ? captureFps : playbackFps;
}

/** How many times slower than real life the file plays (1 = normal speed, 8 = 240 fps shown at 30). */
export function slowMotionFactor(playbackFps: number, captureFps?: number | null): number {
  if (!validFps(playbackFps)) return 1;
  return effectiveCaptureFps(playbackFps, captureFps) / playbackFps;
}

/** File (playback) time → real-world time, in ms. */
export function playbackToRealMs(playbackMs: number, playbackFps: number, captureFps?: number | null): number {
  return playbackMs / slowMotionFactor(playbackFps, captureFps);
}

/** Real-world time → file (playback) time, in ms. */
export function realToPlaybackMs(realMs: number, playbackFps: number, captureFps?: number | null): number {
  return realMs * slowMotionFactor(playbackFps, captureFps);
}

/**
 * Pose frames on the REAL-WORLD clock: same frames and landmarks, timeMs divided by the slow-motion
 * factor. Returns the input array unchanged when the clip is not slow motion. Feed these (together
 * with captureFps) to the event detectors and measurements.
 */
export function toRealTimeFrames(frames: PoseFrame[], playbackFps: number, captureFps?: number | null): PoseFrame[] {
  const k = slowMotionFactor(playbackFps, captureFps);
  if (k === 1) return frames;
  return frames.map((f) => ({ ...f, timeMs: f.timeMs / k }));
}

/** Short plain-language description, e.g. "filmed at 240 fps, plays back at 30 fps (8× slow motion)". */
export function describeTimebase(playbackFps: number, captureFps?: number | null): string {
  const cap = effectiveCaptureFps(playbackFps, captureFps);
  const k = slowMotionFactor(playbackFps, captureFps);
  const r = (n: number) => String(Math.round(n * 100) / 100);
  if (Math.abs(k - 1) < 1e-9) return `filmed and played back at ${r(cap)} fps (normal speed)`;
  return k > 1
    ? `filmed at ${r(cap)} fps, plays back at ${r(playbackFps)} fps (${r(k)}× slow motion)`
    : `filmed at ${r(cap)} fps, plays back at ${r(playbackFps)} fps (sped up ${r(1 / k)}×)`;
}
