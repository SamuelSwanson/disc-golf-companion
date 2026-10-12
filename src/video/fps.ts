/** Frame-rate estimation from presented-frame media times. Pure. */

/** Common camera frame rates; an estimate within 1.5% snaps to one of these. */
export const COMMON_FPS = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 90, 100, 119.88, 120, 240, 480] as const;

export function median(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export function snapToCommonFps(fps: number, tolerance = 0.015): number {
  let best = fps;
  let bestErr = Infinity;
  for (const c of COMMON_FPS) {
    const err = Math.abs(fps - c) / c;
    if (err < bestErr) { bestErr = err; best = c; }
  }
  return bestErr <= tolerance ? best : Math.round(fps * 100) / 100;
}

export interface FpsEstimateOptions {
  /** Minimum number of usable deltas; fewer → null. */
  minSamples?: number;
}

/**
 * Estimate fps from a sequence of `mediaTime` values (seconds) reported by
 * requestVideoFrameCallback during playback.
 *
 * Playback on a 60 Hz display skips frames of high-fps video, so deltas are often whole
 * multiples of the true frame interval. We take the median of the SMALLEST cluster
 * of deltas (those within 1.5× of the 10th-percentile delta) — equal to the plain median
 * when no frames were skipped, then refine it as the mean over all deltas that are whole
 * multiples of it. Returns null when there are too few samples or the timing
 * is too irregular to trust.
 */
export function estimateFpsFromMediaTimes(mediaTimes: readonly number[], opts: FpsEstimateOptions = {}): number | null {
  const minSamples = opts.minSamples ?? 5;
  const deltas: number[] = [];
  for (let i = 1; i < mediaTimes.length; i++) {
    const d = mediaTimes[i]! - mediaTimes[i - 1]!;
    if (d > 1e-5 && d < 1) deltas.push(d);
  }
  if (deltas.length < minSamples) return null;
  const sorted = [...deltas].sort((a, b) => a - b);
  const p10 = sorted[Math.floor(sorted.length * 0.1)]!;
  const cluster = sorted.filter((d) => d <= p10 * 1.5);
  if (cluster.length < Math.min(minSamples, 3)) return null;
  const m = median(cluster);
  // Reliability: nearly every delta should be a whole multiple of the frame interval.
  // Irregular timestamps (variable frame rate, broken metadata) → null.
  let onGrid = 0;
  let totalTime = 0;
  let totalFrames = 0;
  for (const d of deltas) {
    const r = d / m;
    const k = Math.round(r);
    if (k >= 1 && Math.abs(r - k) < 0.25) {
      onGrid++;
      totalTime += d;
      totalFrames += k;
    }
  }
  if (onGrid / deltas.length < 0.8 || totalFrames === 0) return null;
  // Refine: mean interval over all on-grid deltas averages out timestamp jitter, which the
  // median can't (needed to tell 29.97 from 30).
  const fps = totalFrames / totalTime;
  if (!Number.isFinite(fps) || fps < 1 || fps > 1000) return null;
  return snapToCommonFps(fps);
}
