/**
 * WINDOW (multi-frame) analysis — pure helpers. A window measurement looks at a span of frames
 * anchored on events instead of at one event frame, so an event that is a frame or two off barely
 * changes it. See docs/MEASUREMENTS.md §5 for the plain-language version.
 *
 * Anchoring rules (used by windowMeasures.ts):
 *  - EVENT SLACK: windows that start at an event that may be early start `eventSlackFrames(fps)`
 *    frames AFTER it (max(2 frames, 20 ms)), so a slightly early mark doesn't pull in frames from
 *    before the movement.
 *  - FRACTIONAL ANCHORS: the late pull starts a fixed fraction of the way from full reach-back to
 *    release, so an error of k frames at either end moves the start by only about k/2 frames.
 *  - ROBUST STATISTICS: medians, shares of frames, ranges of a 3-frame running median and
 *    reference positions taken as medians of a small group of frames — never one raw frame.
 *  - SIGNAL ANCHORS: where a window describes a peak (reach-back hold) or a timing between two
 *    curves (hips → shoulders), the peak / lag is found in the signal itself; the event only
 *    bounds the search.
 *  - GAPS: frames whose landmarks are below the reliability threshold are left out (never filled);
 *    the share of usable frames lowers quality (see WINDOW_PARAMS).
 */

/** Placeholder tuning for every window measurement (untuned first guesses). */
export const WINDOW_PARAMS = {
  /** Event slack: max(minSlackFrames, round(slackS × fps)) frames. */
  slackS: 0.02,
  minSlackFrames: 2,
  /** Brace window: plant (+ slack) → plant + this (s). */
  braceWindowS: 0.15,
  /** The late pull starts this fraction of the way from full reach-back (or plant) to release. */
  latePullStartFraction: 0.5,
  /** Without a marked release, the pull ends this long after the power pocket (s). */
  pullAfterPocketS: 0.15,
  /** Without a marked release, the head window ends this long after plant (s). */
  headNoReleaseS: 0.35,
  /** Follow-through hold: starts this long after release (or at a hand-marked follow-through)… */
  followStartS: 0.25,
  /** …and lasts this long (s), clipped to the clip; at least followMinS must be left. */
  followLengthS: 0.4,
  followMinS: 0.2,
  /** Hips → shoulders lag: search plant − before → plant + after (s), lags up to ± maxLag (s). */
  rotationBeforePlantS: 0.3,
  rotationAfterPlantS: 0.4,
  rotationMaxLagS: 0.15,
  /** Both width-change rates must reach this (body heights/s) to count as a real turn. */
  rotationMinRateBHps: 0.3,
  /** Correlation of the lined-up curves below this caps quality at low. */
  rotationMinCorrelation: 0.5,
  /** Usable-frame share: below min → insufficient; below moderate → low; below high → moderate. */
  minUsableShare: 0.4,
  moderateUsableShare: 0.7,
  highUsableShare: 0.9,
  /**
   * An estimated / low-confidence anchor caps a window at MODERATE (instead of low) when its ±
   * uncertainty moves the window by at most this fraction of the window's length.
   */
  anchorShiftFraction: 0.25,
} as const;

/** Frames a window keeps clear of an event that may be early: max(2 frames, 20 ms). */
export function eventSlackFrames(fps: number): number {
  if (!(fps > 0)) return WINDOW_PARAMS.minSlackFrames;
  return Math.max(WINDOW_PARAMS.minSlackFrames, Math.round(WINDOW_PARAMS.slackS * fps));
}

/** Linear-interpolation quantile ("type 7") of an ascending array; p in [0, 1]. */
export function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const h = (sorted.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(h), hi = Math.ceil(h);
  return (sorted[lo] as number) + ((sorted[hi] as number) - (sorted[lo] as number)) * (h - lo);
}

export interface WindowStats {
  /** Frames in the window and frames with a usable value. */
  total: number;
  usable: number;
  median: number;
  min: number;
  max: number;
  /** 10th / 90th percentile (a "robust" min / max). */
  p10: number;
  p90: number;
  /** Share (0–1) of usable frames for which `inside` is true (when given). */
  share: number | null;
}

/** Statistics of values[from..to] (inclusive, clipped), skipping gaps (null / non-finite). */
export function windowStats(values: ReadonlyArray<number | null>, from: number, to: number, inside?: (v: number) => boolean): WindowStats | null {
  const a = Math.max(0, from), z = Math.min(values.length - 1, to);
  if (z < a) return null;
  const vals: number[] = [];
  for (let i = a; i <= z; i++) {
    const v = values[i];
    if (v !== null && v !== undefined && Number.isFinite(v)) vals.push(v);
  }
  if (vals.length === 0) return { total: z - a + 1, usable: 0, median: NaN, min: NaN, max: NaN, p10: NaN, p90: NaN, share: null };
  const s = [...vals].sort((x, y) => x - y);
  return {
    total: z - a + 1,
    usable: vals.length,
    median: quantile(s, 0.5),
    min: s[0] as number,
    max: s[s.length - 1] as number,
    p10: quantile(s, 0.1),
    p90: quantile(s, 0.9),
    share: inside ? vals.filter(inside).length / vals.length : null,
  };
}

/**
 * Running median of 3 (the median of 2 is their mean). Removes one-frame jumps. A gap stays a gap:
 * frames whose own value is missing are never filled in.
 */
export function rollingMedian3(values: ReadonlyArray<number | null>): (number | null)[] {
  return values.map((c, i) => {
    if (c === null || c === undefined || !Number.isFinite(c)) return null;
    const w: number[] = [];
    for (let j = i - 1; j <= i + 1; j++) {
      const v = values[j];
      if (v !== null && v !== undefined && Number.isFinite(v)) w.push(v);
    }
    if (w.length < 2) return null;
    w.sort((x, y) => x - y);
    return w.length === 3 ? (w[1] as number) : ((w[0] as number) + (w[1] as number)) / 2;
  });
}

/** Median of the usable values in [from, to]; null when fewer than `minUsable` are usable. */
export function groupMedian(values: ReadonlyArray<number | null>, from: number, to: number, minUsable = 1): number | null {
  const st = windowStats(values, from, to);
  if (!st || st.usable < Math.max(1, minUsable)) return null;
  return st.median;
}

/** Longest run (in frames) inside [from, to] where `pred` holds; gaps (null) end a run. */
export function longestRun<T>(values: ReadonlyArray<T | null>, from: number, to: number, pred: (v: T) => boolean): number {
  let best = 0, cur = 0;
  for (let i = Math.max(0, from); i <= Math.min(values.length - 1, to); i++) {
    const v = values[i];
    if (v !== null && v !== undefined && pred(v)) { cur++; best = Math.max(best, cur); }
    else cur = 0;
  }
  return best;
}

/** Pearson correlation of paired values (both usable); null with fewer than 3 pairs or no spread. */
function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = (xs[i] as number) - mx, dy = (ys[i] as number) - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

export interface LagResult {
  /** Lag in frames (sub-frame, parabolic refinement): + = `b` happens AFTER `a`. */
  lag: number;
  /** Correlation at the best whole-frame lag. */
  correlation: number;
}

/**
 * The delay that best lines up curve `b` with curve `a` inside [from, to]: the lag L (|L| ≤ maxLag
 * frames) maximising the correlation of a[i] with b[i + L], refined to a fraction of a frame with
 * a parabola through the neighbouring lags. Uses the whole shape of both curves, so it doesn't
 * hinge on any single frame or on where the window starts. Needs ≥ half the window in pairs.
 */
export function bestLag(a: ReadonlyArray<number | null>, b: ReadonlyArray<number | null>, from: number, to: number, maxLag: number): LagResult | null {
  const lo = Math.max(0, from), hi = Math.min(a.length - 1, b.length - 1, to);
  if (hi - lo < 4) return null;
  const minPairs = Math.max(3, Math.ceil((hi - lo + 1) / 2));
  const scores = new Map<number, number>();
  for (let L = -maxLag; L <= maxLag; L++) {
    const xs: number[] = [], ys: number[] = [];
    for (let i = lo; i <= hi; i++) {
      const j = i + L;
      if (j < lo || j > hi) continue;
      const x = a[i], y = b[j];
      if (x === null || x === undefined || y === null || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      xs.push(x); ys.push(y);
    }
    if (xs.length < minPairs) continue;
    const r = pearson(xs, ys);
    if (r !== null) scores.set(L, r);
  }
  let best: number | null = null;
  for (const [L, r] of scores) if (best === null || r > (scores.get(best) as number) || (r === scores.get(best) && Math.abs(L) < Math.abs(best))) best = L;
  if (best === null) return null;
  const r0 = scores.get(best) as number, rm = scores.get(best - 1), rp = scores.get(best + 1);
  let lag = best;
  if (rm !== undefined && rp !== undefined) {
    const denom = rm - 2 * r0 + rp;
    if (denom < 0) lag = best + Math.max(-0.5, Math.min(0.5, (0.5 * (rm - rp)) / denom));
  }
  return { lag, correlation: r0 };
}

/** Late-pull window: from `fraction` of the way from start to end, through end (array indices). */
export function latePullBounds(startIdx: number, endIdx: number, fraction: number = WINDOW_PARAMS.latePullStartFraction): { from: number; to: number } {
  return { from: startIdx + Math.round(fraction * (endIdx - startIdx)), to: endIdx };
}

/**
 * Brace window after plant: [plant + slack, plant + braceWindowS], plus the two groups of frames
 * compared (first `g` and last `g` frames, g = slack + 1 at 120 fps or more, else 2). Null when the
 * window is too short at this frame rate to keep the groups apart.
 */
export function braceWindowBounds(plantIdx: number, frameCount: number, fps: number): { from: number; to: number; group: number } | null {
  const s = eventSlackFrames(fps);
  const g = Math.max(2, Math.round(WINDOW_PARAMS.slackS * fps) + 1);
  const from = plantIdx + s;
  const to = Math.min(frameCount - 1, plantIdx + Math.round(WINDOW_PARAMS.braceWindowS * fps));
  if (to - g + 1 <= from + g - 1) return null;
  return { from, to, group: g };
}
