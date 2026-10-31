/**
 * Landmark time series, gap handling, smoothing and finite-difference velocity.
 *
 * Conventions
 * - Positions are MediaPipe normalized image coordinates (x, y in [0, 1]).
 * - Before any distance/speed is computed, x is multiplied by `aspect` (= video width / height),
 *   so distances are in "image-height units" (1.0 = the full frame height) and are the same
 *   in every direction. Callers must supply the real aspect ratio; aspect = 1 is only correct
 *   for square video and is used by the plain `detectEvents` entry point (see detect.ts).
 * - A sample is `null` (a GAP) when the frame has no person, the landmark is missing, or its
 *   visibility is below MIN_RELIABLE_VISIBILITY. Gaps are never filled except by
 *   `fillShortGaps`, which only bridges gaps of at most `maxGapFrames` (default 2) frames that
 *   have reliable samples on BOTH sides, using straight-line interpolation.
 */
import { MIN_RELIABLE_VISIBILITY, type PoseFrame } from "../pose/types";

export interface LandmarkSeries {
  /** Landmark index (MediaPipe order). */
  landmark: number;
  frameIndex: number[];
  timeMs: number[];
  x: (number | null)[];
  y: (number | null)[];
  /**
   * The model's relative depth (MediaPipe z: same scale as x, origin at the hip midpoint, smaller =
   * closer to the camera; noisy, NOT a measurement). Null wherever x/y are, or where z is not a
   * finite number. Optional so hand-built series stay valid.
   */
  z?: (number | null)[];
  /** Raw visibility when a landmark exists (even if below threshold), else null. */
  visibility: (number | null)[];
  /** true where the sample is a straight-line bridge over a short gap (not observed). */
  interpolated: boolean[];
}

export interface ExtractOptions {
  minVisibility?: number;
}

/** Extracts one landmark's positions; unreliable samples become gaps (null). */
export function extractLandmarkSeries(frames: PoseFrame[], landmark: number, opts: ExtractOptions = {}): LandmarkSeries {
  const minVis = opts.minVisibility ?? MIN_RELIABLE_VISIBILITY;
  const z: (number | null)[] = [];
  const s: LandmarkSeries = { landmark, frameIndex: [], timeMs: [], x: [], y: [], z, visibility: [], interpolated: [] };
  for (const f of frames) {
    s.frameIndex.push(f.frameIndex);
    s.timeMs.push(f.timeMs);
    const lm = f.landmarks?.[landmark];
    const ok = lm !== undefined && Number.isFinite(lm.x) && Number.isFinite(lm.y) && lm.visibility >= minVis;
    s.x.push(ok ? lm.x : null);
    s.y.push(ok ? lm.y : null);
    z.push(ok && Number.isFinite(lm.z) ? lm.z : null);
    s.visibility.push(lm !== undefined ? lm.visibility : null);
    s.interpolated.push(false);
  }
  return s;
}

/**
 * Bridges gaps of ≤ maxGapFrames frames by linear interpolation between the reliable samples
 * on either side. Longer gaps, and gaps at the start or end of the clip, are left as null.
 */
export function fillShortGaps(series: LandmarkSeries, maxGapFrames = 2): LandmarkSeries {
  const out: LandmarkSeries = {
    ...series,
    x: [...series.x],
    y: [...series.y],
    ...(series.z ? { z: [...series.z] } : {}),
    interpolated: [...series.interpolated],
  };
  const z = out.z;
  const n = out.x.length;
  let i = 0;
  while (i < n) {
    if (out.x[i] !== null) { i++; continue; }
    const start = i;
    while (i < n && out.x[i] === null) i++;
    const end = i; // first non-null after the gap, or n
    const len = end - start;
    const before = start - 1;
    if (before < 0 || end >= n || len > maxGapFrames) continue;
    const x0 = out.x[before] as number, y0 = out.y[before] as number;
    const x1 = out.x[end] as number, y1 = out.y[end] as number;
    const z0 = z?.[before] ?? null, z1 = z?.[end] ?? null;
    for (let k = start; k < end; k++) {
      const u = (k - before) / (end - before);
      out.x[k] = x0 + (x1 - x0) * u;
      out.y[k] = y0 + (y1 - y0) * u;
      if (z) z[k] = z0 !== null && z1 !== null ? z0 + (z1 - z0) * u : null;
      out.interpolated[k] = true;
    }
  }
  return out;
}

/**
 * Smoothing half-width in frames for a given fps. Target: a centered window spanning roughly
 * 40 ms (half-width = round(0.02 s × fps)), so the filter blurs the same amount of *time*
 * regardless of frame rate. 120 fps → 2 (5-frame window), 240 fps → 5, 60 fps → 1, 30 fps → 1.
 */
export function smoothingHalfWidth(fps: number): number {
  if (!Number.isFinite(fps) || fps <= 0) return 0;
  return Math.max(0, Math.round(0.02 * fps));
}

/**
 * Centered moving average that never crosses a gap: each output sample averages the
 * non-null samples in [i − h, i + h] that belong to the same unbroken run as sample i. The
 * window is shrunk symmetrically near run edges so the filter does not shift the signal in
 * time. Gaps stay null.
 */
export function movingAverage(values: (number | null)[], halfWidth: number): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array<number | null>(n).fill(null);
  // run boundaries
  let i = 0;
  while (i < n) {
    if (values[i] === null) { i++; continue; }
    const runStart = i;
    while (i < n && values[i] !== null) i++;
    const runEnd = i - 1;
    for (let k = runStart; k <= runEnd; k++) {
      const h = Math.min(halfWidth, k - runStart, runEnd - k);
      let sum = 0;
      for (let j = k - h; j <= k + h; j++) sum += values[j] as number;
      out[k] = sum / (2 * h + 1);
    }
  }
  return out;
}

export interface SmoothedSeries extends LandmarkSeries {
  halfWidth: number;
}

/** Fills short gaps (≤ 2 frames) then applies the fps-scaled centered moving average. */
export function smoothSeries(series: LandmarkSeries, fps: number, maxGapFrames = 2): SmoothedSeries {
  const filled = fillShortGaps(series, maxGapFrames);
  const h = smoothingHalfWidth(fps);
  return {
    ...filled,
    x: movingAverage(filled.x, h),
    y: movingAverage(filled.y, h),
    ...(filled.z ? { z: movingAverage(filled.z, h) } : {}),
    halfWidth: h,
  };
}

/** Time step between two samples, from timestamps when sensible, else from fps. */
function dtSeconds(t0: number, t1: number, fps: number, frames: number): number {
  const fromTime = (t1 - t0) / 1000;
  if (Number.isFinite(fromTime) && fromTime > 0) return fromTime;
  return frames / fps;
}

/**
 * Central-difference speed (image-height units per second, x scaled by `aspect`).
 * speed[i] uses samples i−1 and i+1; null when either neighbour is a gap (one-sided
 * differences are used at the very first/last sample of a run).
 */
export function speedSeries(series: { x: (number | null)[]; y: (number | null)[]; timeMs: number[] }, fps: number, aspect: number): (number | null)[] {
  const n = series.x.length;
  const out: (number | null)[] = new Array<number | null>(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (series.x[i] === null) continue;
    let a = i - 1, b = i + 1;
    if (a < 0 || series.x[a] === null) a = i;
    if (b >= n || series.x[b] === null) b = i;
    if (a === b) continue;
    const dt = dtSeconds(series.timeMs[a] as number, series.timeMs[b] as number, fps, b - a);
    const dx = ((series.x[b] as number) - (series.x[a] as number)) * aspect;
    const dy = (series.y[b] as number) - (series.y[a] as number);
    out[i] = Math.hypot(dx, dy) / dt;
  }
  return out;
}

/** Central-difference derivative of a scalar series (units per second). */
export function derivative(values: (number | null)[], timeMs: number[], fps: number): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array<number | null>(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (values[i] === null) continue;
    let a = i - 1, b = i + 1;
    if (a < 0 || values[a] === null) a = i;
    if (b >= n || values[b] === null) b = i;
    if (a === b) continue;
    const dt = dtSeconds(timeMs[a] as number, timeMs[b] as number, fps, b - a);
    out[i] = ((values[b] as number) - (values[a] as number)) / dt;
  }
  return out;
}

/** Per-frame average of several series, using whichever are non-null (null if none). */
export function averageAvailable(seriesList: (number | null)[][]): (number | null)[] {
  const n = Math.max(0, ...seriesList.map((s) => s.length));
  const out: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    let sum = 0, c = 0;
    for (const s of seriesList) {
      const v = s[i];
      if (v !== null && v !== undefined) { sum += v; c++; }
    }
    out.push(c > 0 ? sum / c : null);
  }
  return out;
}
