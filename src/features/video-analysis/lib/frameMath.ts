/**
 * Frame ↔ time helpers used by the player. Same math as src/video/frameTime.ts (kept local so
 * this feature doesn't depend on that module's availability). Pure.
 */

/** Seconds to seek `video.currentTime` to so frame `frame` is shown (middle of the frame). */
export function frameToSeekTime(frame: number, fps: number): number {
  return (Math.max(0, frame) + 0.5) / fps;
}

/** 0-based index of the frame shown at presentation time `ms`. */
export function timeToFrame(ms: number, fps: number): number {
  if (!Number.isFinite(ms) || ms <= 0 || !(fps > 0)) return 0;
  return Math.floor((ms * fps) / 1000 + 1e-6);
}

/**
 * Frame index for a picture whose presentation timestamp is `presentedMs` (rVFC mediaTime),
 * consistent with `frameToSeekTime`: the smallest f whose mid-frame seek target
 * (f + 0.5) / fps lands on this picture, i.e. ceil(pts·fps − 0.5).
 *
 * This differs from `timeToFrame` (floor) when the file's first frame isn't at 0 (MP4/MOV edit
 * lists, phone clips starting at e.g. 20 ms): with a start offset whose fractional part is more
 * than half a frame, floor(pts·fps) is one frame behind the index the seek formula uses. For
 * CFR video, PTS = offset + k / fps. Assumes the same timeline as video.currentTime (it is).
 */
export function presentedTimeToFrame(presentedMs: number, fps: number): number {
  if (!Number.isFinite(presentedMs) || !(fps > 0)) return 0;
  return Math.max(0, Math.ceil((presentedMs * fps) / 1000 - 0.5 - 1e-6));
}

/** Start time (ms) of frame `frame`. */
export function frameToMs(frame: number, fps: number): number {
  return (frame * 1000) / fps;
}

export function frameIntervalMs(fps: number): number {
  return 1000 / fps;
}

/** Minimum timing uncertainty for an event marked on a frame: ± half a frame interval. */
export function halfFrameMs(fps: number): number {
  return 500 / fps;
}

/** Number of whole frames in a clip. */
export function frameCountFor(durationMs: number, fps: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || !(fps > 0)) return 0;
  return Math.max(1, Math.floor((durationMs * fps) / 1000 + 1e-6));
}

export function clampFrame(frame: number, frameCount: number): number {
  if (!Number.isFinite(frame)) return 0;
  return Math.min(Math.max(0, Math.round(frame)), Math.max(0, frameCount - 1));
}

export function formatMs(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  return `${(ms / 1000).toFixed(3)} s`;
}

export const COMMON_FPS = [30, 60, 120, 240] as const;

export type TimingPrecision = "enabled" | "moderate" | "low";

export interface PrecisionInfo {
  level: TimingPrecision;
  label: string;
  /** One-frame uncertainty for each event, in ms. */
  perEventMs: number;
  /** Uncertainty of an interval between two events (√2 × per-event), in ms. */
  intervalMs: number;
  explanation: string;
}

/** fps precision policy from ARCHITECTURE.md Q4. */
export function timingPrecision(fps: number): PrecisionInfo {
  const perEventMs = 1000 / fps;
  const intervalMs = perEventMs * Math.SQRT2;
  const r = (n: number) => Math.round(n);
  if (fps >= 120) {
    return {
      level: "enabled",
      label: "Timing analysis enabled",
      perEventMs,
      intervalMs,
      explanation: `At ${fps} fps each event is uncertain by about ±${r(perEventMs)} ms, precise enough for timing analysis.`,
    };
  }
  if (fps >= 60) {
    return {
      level: "moderate",
      label: "Moderate timing precision",
      perEventMs,
      intervalMs,
      explanation: `At ${fps} fps each event is uncertain by about ±${r(perEventMs)} ms (intervals ±${r(intervalMs)} ms). Treat small timing differences with caution.`,
    };
  }
  return {
    level: "low",
    label: "Low timing precision",
    perEventMs,
    intervalMs,
    explanation: `At ${fps} fps each event is uncertain by about ±${r(perEventMs)} ms, so intervals between events are uncertain by about ±${r(intervalMs)} ms — often as large as the intervals themselves. Posture and position observations still work. Film in slow motion (120/240 fps) for timing.`,
  };
}

/** Snap a browser fps estimate to a common value when it's within 3 %. */
export function suggestFps(estimated: number | null): number | null {
  if (estimated == null || !Number.isFinite(estimated) || estimated <= 0) return null;
  for (const f of COMMON_FPS) if (Math.abs(estimated - f) / f < 0.03) return f;
  return Math.round(estimated);
}
