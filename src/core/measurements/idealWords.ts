/**
 * Plain-language wording around the IDEAL_RANGES table, shared by the review cards, the
 * measurements tables and the accuracy/benchmark reports. Every number comes from idealRanges.ts;
 * this file only words it.
 */
import type { ThrowStyle } from "../pose/types";
import { catalogEntry } from "./catalog";
import { classifyIdeal, describeBands, describeTarget, idealFor, VERDICT_WORDS, type Band, type IdealRange, type IdealVerdict } from "./idealRanges";

/**
 * True when the TARGET numbers themselves are hand-picked. "Owner" targets come from the owner's
 * coaching model; "biomechanics" targets only know the direction of an effect, so their numbers are
 * hand-picked too (their notes say so) and are shown as provisional.
 */
export function isProvisionalTarget(r: IdealRange): boolean {
  return r.source.target !== "owner";
}

/** Short source words, e.g. "your coaching model; watch/outside edges provisional". */
export function targetSourceWords(r: IdealRange): string {
  const edges = r.source.edges === "provisional" ? "; the watch / outside edges are provisional" : "";
  switch (r.source.target) {
    case "owner":
      return `target from your coaching model${edges}`;
    case "biomechanics":
      return "provisional — the direction comes from general biomechanics reasoning, the numbers are hand-picked starting values";
    case "provisional":
      return "provisional — a hand-picked starting value, to be tuned from labelled throws";
  }
}

/** Short band names for chips (no "good"/"bad"). */
export const VERDICT_SHORT: Record<IdealVerdict, string> = {
  target: "On target",
  watch: "Just outside target",
  fault: "Outside watch range",
};

/** Traffic-light colour for each band. */
export const VERDICT_TONE: Record<IdealVerdict, "green" | "amber" | "red"> = {
  target: "green",
  watch: "amber",
  fault: "red",
};

export interface IdealReading {
  range: IdealRange;
  /** null when there is no usable value to judge. */
  verdict: IdealVerdict | null;
  /** e.g. "target 90° or more". */
  targetText: string;
  /** e.g. "target 80° to 115°; watch 70° to 130°; outside that = fault". */
  bandsText: string;
  provisional: boolean;
  sourceText: string;
}

/** The range for a measurement (by style) and where a value sits in it; undefined when no range judges it. */
export function idealReading(id: string, value: number | null | undefined, style?: ThrowStyle): IdealReading | undefined {
  const range = idealFor(id, style);
  if (!range) return undefined;
  const usable = value !== null && value !== undefined && Number.isFinite(value);
  return {
    range,
    verdict: usable ? classifyIdeal(range, value) : null,
    targetText: describeTarget(range),
    bandsText: describeBands(range),
    provisional: isProvisionalTarget(range),
    sourceText: targetSourceWords(range),
  };
}

/**
 * Ratio measurements shown as a share of a window ("82% of the late pull"). Other ratios (e.g. the
 * shoulder/hip width proxy) stay plain numbers.
 */
export const PERCENT_OF: Record<string, string> = {
  "shoulder-arm-angle-pull-in-range": "of the late pull",
  "elbow-ahead-share-pull": "of the late pull",
};

/** True for ratio measurements that read as a percentage. */
export function isPercentMeasurement(id: string): boolean {
  return id in PERCENT_OF || id === "pose-detection-rate";
}

/** "82% of the late pull" for the share measurements; undefined for others. */
export function percentOfText(id: string, v: number): string | undefined {
  const of = PERCENT_OF[id];
  return of ? `${Math.round(v * 100)}% ${of}` : undefined;
}

/** "the median and spread" helpers for the benchmark/accuracy reports. */
export interface ValueSummary {
  n: number;
  median: number;
  /** Middle half of the values (25th → 75th percentile). */
  p25: number;
  p75: number;
  min: number;
  max: number;
  counts: Record<IdealVerdict, number>;
}

function q(sorted: number[], p: number): number {
  if (sorted.length === 1) return sorted[0] as number;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return (sorted[lo] as number) + ((sorted[hi] as number) - (sorted[lo] as number)) * (pos - lo);
}

export function summarizeValues(values: readonly number[], range?: IdealRange): ValueSummary | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const counts: Record<IdealVerdict, number> = { target: 0, watch: 0, fault: 0 };
  if (range) for (const x of v) counts[classifyIdeal(range, x)]++;
  return { n: v.length, median: q(v, 0.5), p25: q(v, 0.25), p75: q(v, 0.75), min: v[0] as number, max: v[v.length - 1] as number, counts };
}

/** Value with its unit for reports ("82%", "94°", "0.04 BH", "35 ms"). */
export function formatReportValue(v: number, unit: string): string {
  switch (unit) {
    case "deg":
      return `${Math.round(v)}°`;
    case "ms":
      return `${Math.round(v)} ms`;
    case "ratio":
      return `${Math.round(v * 100)}%`;
    case "bodyHeights":
      return `${v.toFixed(3)} BH`;
    default:
      return v.toFixed(2);
  }
}

/** Short band text for reports, e.g. "≥ 90°" or "80°–115°". */
export function bandShort(b: Band, unit: string): string {
  const f = (x: number) => formatReportValue(x, unit);
  if (b.min !== undefined && b.max !== undefined) return `${f(b.min)} to ${f(b.max)}`;
  if (b.min !== undefined) return `≥ ${f(b.min)}`;
  if (b.max !== undefined) return `≤ ${f(b.max)}`;
  return "any";
}

/** Label for a measurement id (catalog label, else the id). */
export function measurementLabel(id: string): string {
  return catalogEntry(id)?.label ?? id;
}

export { VERDICT_WORDS };
