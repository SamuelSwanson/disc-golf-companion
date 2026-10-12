/**
 * Span helpers for multi-frame checks (e.g. how long the throwing hand stays near full reach-back).
 * Pure: they work on a per-frame series (array index = frame position) and never invent data.
 */

export interface NearPeakSpan {
  /** Array indices (inclusive) of the span's first and last frame. */
  start: number;
  end: number;
  /** Indices inside the span that were bridged (below the threshold or missing), each a gap of ≤ maxGap frames. */
  bridged: number[];
  /** The span runs into the first / last frame of the series (it may continue outside it). */
  touchesStart: boolean;
  touchesEnd: boolean;
  /** Value the threshold was taken from (series[peakIdx]) and the threshold itself. */
  peak: number;
  threshold: number;
}

/**
 * The contiguous run of frames around `peakIdx` whose value is ≥ `fraction` × the value at
 * `peakIdx`. Gaps of at most `maxGap` frames (values below the threshold, or null = not reliably
 * seen) are bridged when the run continues right after them; a longer gap ends the span.
 * `peakValue` (optional) is the reference value when it was taken some other way (e.g. a smoothed
 * value at the peak frame); the peak frame itself always counts as inside the span.
 * Returns null when there is no peak value or it is not positive (a fraction of a non-positive
 * peak is meaningless).
 */
export function nearPeakSpan(series: ReadonlyArray<number | null>, peakIdx: number, fraction = 0.95, maxGap = 1, peakValue?: number): NearPeakSpan | null {
  if (peakIdx < 0 || peakIdx >= series.length) return null;
  const peak = peakValue ?? series[peakIdx];
  if (peak === null || peak === undefined || !Number.isFinite(peak) || peak <= 0) return null;
  const threshold = peak * fraction;
  const inside = (i: number) => {
    if (i === peakIdx) return true;
    const v = series[i];
    return v !== null && v !== undefined && Number.isFinite(v) && v >= threshold;
  };
  const bridged: number[] = [];
  const walk = (step: 1 | -1): number => {
    let edge = peakIdx;
    let i = peakIdx + step;
    while (i >= 0 && i < series.length) {
      if (inside(i)) { edge = i; i += step; continue; }
      // Look past a short gap: bridge it only if the run continues straight after.
      let j = i, gap = 0;
      while (j >= 0 && j < series.length && !inside(j) && gap <= maxGap) { j += step; gap++; }
      if (gap > maxGap || j < 0 || j >= series.length) break;
      for (let k = i; k !== j; k += step) bridged.push(k);
      edge = j;
      i = j + step;
    }
    return edge;
  };
  const start = walk(-1);
  const end = walk(1);
  bridged.sort((a, b) => a - b);
  return { start, end, bridged, touchesStart: start === 0, touchesEnd: end === series.length - 1, peak, threshold };
}

/**
 * Duration of a span of frames [start, end] (inclusive) in ms: each frame stands for one frame
 * interval, so a one-frame span lasts 1000/fps ms. ± is one frame at each end, combined like two
 * independent event times (√2 × one frame).
 */
export function spanDurationMs(start: number, end: number, fps: number): { ms: number; uncertaintyMs: number } {
  const frameMs = 1000 / fps;
  return { ms: (Math.abs(end - start) + 1) * frameMs, uncertaintyMs: Math.hypot(frameMs, frameMs) };
}
