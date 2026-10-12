/**
 * Descriptive statistics for repeated throws. Non-finite values (NaN, ±Infinity) are ignored.
 * Functions return null when there are not enough values rather than inventing a number.
 */

/** Below this many throws a summary is flagged as a small sample ("too few throws"). */
export const SMALL_SAMPLE_N = 5;

function clean(values: readonly number[]): number[] {
  return values.filter((v) => Number.isFinite(v));
}

export function mean(values: readonly number[]): number | null {
  const v = clean(values);
  if (v.length === 0) return null;
  return v.reduce((a, b) => a + b, 0) / v.length;
}

/**
 * Quantile with linear interpolation between order statistics (the common "type 7" definition
 * used by spreadsheets and R's default). p in [0, 1].
 */
export function quantile(values: readonly number[], p: number): number | null {
  const v = clean(values).sort((a, b) => a - b);
  if (v.length === 0 || !(p >= 0 && p <= 1)) return null;
  const pos = (v.length - 1) * p;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  const a = v[lo] as number, b = v[hi] as number;
  return a + (b - a) * (pos - lo);
}

export function median(values: readonly number[]): number | null {
  return quantile(values, 0.5);
}

/** Sample standard deviation (n − 1 denominator). Null for fewer than 2 values. */
export function sd(values: readonly number[]): number | null {
  const v = clean(values);
  if (v.length < 2) return null;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  const ss = v.reduce((a, b) => a + (b - m) ** 2, 0);
  return Math.sqrt(ss / (v.length - 1));
}

/** Interquartile range (Q3 − Q1). Null for fewer than 2 values. */
export function iqr(values: readonly number[]): number | null {
  if (clean(values).length < 2) return null;
  const q1 = quantile(values, 0.25), q3 = quantile(values, 0.75);
  return q1 === null || q3 === null ? null : q3 - q1;
}

/**
 * Coefficient of variation = SD ÷ |mean|. Only meaningful for ratio-scale quantities (e.g.
 * durations); null when the mean is 0 or SD is unavailable. Not meaningful for signed angles.
 */
export function coefficientOfVariation(values: readonly number[]): number | null {
  const s = sd(values), m = mean(values);
  if (s === null || m === null || m === 0) return null;
  return s / Math.abs(m);
}

export interface Summary {
  n: number;
  median: number | null;
  mean: number | null;
  sd: number | null;
  q1: number | null;
  q3: number | null;
  iqr: number | null;
  cv: number | null;
  min: number | null;
  max: number | null;
  /** true when n < SMALL_SAMPLE_N. */
  smallSample: boolean;
}

export function summarize(values: readonly number[]): Summary {
  const v = clean(values);
  return {
    n: v.length,
    median: median(v),
    mean: mean(v),
    sd: sd(v),
    q1: quantile(v, 0.25),
    q3: quantile(v, 0.75),
    iqr: iqr(v),
    cv: coefficientOfVariation(v),
    min: v.length ? Math.min(...v) : null,
    max: v.length ? Math.max(...v) : null,
    smallSample: v.length < SMALL_SAMPLE_N,
  };
}

export interface SampleComparison {
  baseline: Summary;
  followUp: Summary;
  /** followUp median − baseline median; null if either is empty. */
  medianDifference: number | null;
  nBaseline: number;
  nFollowUp: number;
  /** true when the two interquartile ranges overlap (the change may be within normal spread). */
  iqrOverlap: boolean | null;
  /** Plain-language cautions; empty when none apply. */
  warnings: string[];
}

/**
 * Baseline vs follow-up comparison. Reports the median difference and whether the spreads
 * overlap. This is descriptive only — no significance test is performed.
 */
export function compareSamples(baseline: readonly number[], followUp: readonly number[]): SampleComparison {
  const b = summarize(baseline), f = summarize(followUp);
  const warnings: string[] = [];
  const medianDifference = b.median !== null && f.median !== null ? f.median - b.median : null;
  if (b.n === 0 || f.n === 0) {
    warnings.push(`Cannot compare: ${b.n === 0 ? "baseline" : "follow-up"} has no throws.`);
  } else if (b.smallSample || f.smallSample) {
    warnings.push(
      `Too few throws to judge a change (baseline ${b.n}, follow-up ${f.n}; at least ${SMALL_SAMPLE_N} each recommended).`,
    );
  }
  let iqrOverlap: boolean | null = null;
  if (b.q1 !== null && b.q3 !== null && f.q1 !== null && f.q3 !== null && b.n >= 2 && f.n >= 2) {
    iqrOverlap = b.q1 <= f.q3 && f.q1 <= b.q3;
    if (iqrOverlap && medianDifference !== null && medianDifference !== 0) {
      warnings.push("The middle halves of the two sets overlap, so the difference may be normal throw-to-throw variation.");
    }
  }
  return { baseline: b, followUp: f, medianDifference, nBaseline: b.n, nFollowUp: f.n, iqrOverlap, warnings };
}
