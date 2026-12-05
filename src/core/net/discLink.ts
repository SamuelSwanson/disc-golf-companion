/**
 * Joins net throws (where the disc hit) with the disc's own numbers (speed, nose, hyzer…, e.g. from
 * TechDisc) by time, and says what the pairing shows (issue #66). It never guesses physics: it only
 * compares the numbers a throw had with where it went, so it needs no flight model and is honest
 * about how little a few throws can say.
 */
import type { Hit } from "./geometry";

/** The disc numbers the link understands; each is optional (a source may not have it). */
export interface DiscNumbers {
  speedMps?: number;
  spinRpm?: number;
  launchDeg?: number;
  noseDeg?: number;
  hyzerDeg?: number;
  wobbleDeg?: number;
}

export type DiscMetric = keyof DiscNumbers;

export const DISC_METRIC_LABEL: Record<DiscMetric, string> = {
  speedMps: "speed",
  spinRpm: "spin",
  launchDeg: "launch angle",
  noseDeg: "nose angle",
  hyzerDeg: "hyzer angle",
  wobbleDeg: "wobble",
};

const UNIT: Record<DiscMetric, string> = { speedMps: " m/s", spinRpm: " rpm", launchDeg: "°", noseDeg: "°", hyzerDeg: "°", wobbleDeg: "°" };

/** A net throw with the time it was marked. */
export interface TimedHit {
  atMs: number;
  hit: Hit;
}

/** A disc throw with the time it was thrown. */
export interface TimedDisc {
  atMs: number;
  numbers: DiscNumbers;
}

export interface Pairing {
  hit: Hit;
  numbers: DiscNumbers;
}

/** Disc and net clocks differ by a little (the net tap comes after the throw). */
export const MATCH_WITHIN_MS = 20_000;

/** One-to-one pairing: each net throw takes the nearest unused disc throw within the window. Order of throws is kept. */
export function pairByTime(hits: readonly TimedHit[], discs: readonly TimedDisc[], withinMs = MATCH_WITHIN_MS): Pairing[] {
  const used = new Set<number>();
  const out: Pairing[] = [];
  for (const h of hits) {
    let best = -1, bestGap = Infinity;
    discs.forEach((d, i) => {
      if (used.has(i)) return;
      const gap = Math.abs(d.atMs - h.atMs);
      if (gap <= withinMs && gap < bestGap) { best = i; bestGap = gap; }
    });
    if (best >= 0) {
      used.add(best);
      out.push({ hit: h.hit, numbers: discs[best]!.numbers });
    }
  }
  return out;
}

/** Fewer pairs than this say nothing. */
export const MIN_PAIRS = 5;
/** A difference smaller than this correlation isn't worth a sentence. */
export const MIN_CORRELATION = 0.5;

function pearson(a: number[], b: number[]): number | null {
  const n = a.length;
  if (n < 3) return null;
  const ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
  let cov = 0, va = 0, vb = 0;
  for (let i = 0; i < n; i++) {
    cov += (a[i]! - ma) * (b[i]! - mb);
    va += (a[i]! - ma) ** 2;
    vb += (b[i]! - mb) ** 2;
  }
  return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : null;
}

export interface DiscInsight {
  metric: DiscMetric;
  /** Which way the misses go with this number: "right" / "left" (sideways) or "high" / "low". */
  axis: "sideways" | "height";
  /** −1…1: + means a bigger number goes right / high. */
  correlation: number;
  text: string;
}

function direction(axis: "sideways" | "height", positive: boolean) {
  return axis === "sideways" ? (positive ? "right" : "left") : positive ? "high" : "low";
}

/**
 * What the disc numbers say about where the throws went: for each number the throws have, if it
 * lines up with the sideways or height miss (|correlation| ≥ 0.5, with at least 5 throws), one
 * plain sentence. Strongest first. Empty when there isn't enough, which is the honest answer for
 * a small set.
 */
export function discInsights(pairs: readonly Pairing[]): DiscInsight[] {
  if (pairs.length < MIN_PAIRS) return [];
  const out: DiscInsight[] = [];
  for (const metric of Object.keys(DISC_METRIC_LABEL) as DiscMetric[]) {
    const have = pairs.filter((p) => typeof p.numbers[metric] === "number");
    if (have.length < MIN_PAIRS) continue;
    const values = have.map((p) => p.numbers[metric] as number);
    for (const axis of ["sideways", "height"] as const) {
      const miss = have.map((p) => (axis === "sideways" ? p.hit.dxFt : p.hit.dyFt));
      const r = pearson(values, miss);
      if (r === null || Math.abs(r) < MIN_CORRELATION) continue;
      // Compare the throws with the biggest and smallest numbers: the average value in each half.
      const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
      const half = Math.floor(order.length / 2);
      const avg = (idx: number[], arr: number[]) => idx.reduce((s, i) => s + arr[i]!, 0) / idx.length;
      const low = order.slice(0, half), high = order.slice(order.length - half);
      const dLow = avg(low, miss), dHigh = avg(high, miss);
      const word = r > 0 ? direction(axis, true) : direction(axis, false);
      const gapIn = Math.round(Math.abs(dHigh - dLow) * 12);
      out.push({
        metric,
        axis,
        correlation: r,
        text: `Throws with more ${DISC_METRIC_LABEL[metric]} (${fmt(avg(high, values), metric)} vs ${fmt(avg(low, values), metric)}) went ${word}, by about ${gapIn} in more.`,
      });
    }
  }
  return out.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
}

function fmt(v: number, metric: DiscMetric): string {
  return `${Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10}${UNIT[metric]}`;
}
