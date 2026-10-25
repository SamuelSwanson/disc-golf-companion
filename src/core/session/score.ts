/**
 * Guided Session — a 0–100 score for one throw, a session score from several throws, and a
 * before/after comparison.
 *
 * One throw's score: every ideal range (idealRanges.ts) that applies to the throwing style and
 * camera view, judged on its measurement: target = full points, watch = half, outside = none.
 * Ranges the view shows only roughly, and low-quality measurements, count for less. The score is
 * the weighted share of points. Filming-quality ranges ("clip" phase) aren't part of the score.
 *
 * Session score: the MEDIAN of the throws, so one odd throw doesn't swing it.
 *
 * ⚠ Weights and the noise rule are placeholders; the score inherits every caveat of the ranges.
 */
import { median } from "../live/classify";
import { classifyIdeal, IDEAL_RANGES, type IdealPhase, type IdealRange, type IdealVerdict, type ViewNote } from "../measurements/idealRanges";
import type { Measurement, MeasurementUnit } from "../measurements/types";
import type { ThrowSetup } from "../pose/types";

export const SCORE_PARAMS = {
  points: { target: 1, watch: 0.5, fault: 0 } satisfies Record<IdealVerdict, number>,
  viewWeight: { best: 1, usable: 0.75, rough: 0.5 } satisfies Record<ViewNote["visibility"], number>,
  /** Multiplier for a "low" quality measurement ("insufficient" ones aren't used at all). */
  lowQualityFactor: 0.5,
  /** Fewer judged ranges than this → no score (too little was seen). */
  minItems: 4,
  /** A before/after change smaller than this is never called clear, in points. */
  minClearChange: 8,
} as const;

export interface ScoreItem {
  /** Ideal-range key. */
  key: string;
  label: string;
  phase: IdealPhase;
  measurementId: string;
  value: number;
  unit: MeasurementUnit;
  verdict: IdealVerdict;
  points: number;
  weight: number;
}

export interface ThrowScore {
  /** 0–100, or null when too little could be judged. */
  score: number | null;
  items: ScoreItem[];
}

function usable(m: Measurement | undefined, setup: ThrowSetup): m is Measurement & { value: number } {
  return !!m && m.value !== null && Number.isFinite(m.value) && m.quality !== "insufficient" && m.view === setup.view;
}

export function scoreThrow(measurements: readonly Measurement[], setup: ThrowSetup): ThrowScore {
  const byId = new Map<string, Measurement>();
  for (const m of measurements) if (!byId.has(m.id)) byId.set(m.id, m);
  const items: ScoreItem[] = [];
  for (const r of Object.values(IDEAL_RANGES) as IdealRange[]) {
    if (r.phase === "clip" || !r.styles.includes(setup.style)) continue;
    const view = r.views[setup.view];
    if (!view) continue;
    // A range lists its single-frame measurement first, then window versions: first usable wins.
    const m = r.measurementIds.map((id) => byId.get(id)).find((x) => usable(x, setup));
    if (!usable(m, setup)) continue;
    const verdict = classifyIdeal(r, m.value);
    const weight = SCORE_PARAMS.viewWeight[view.visibility] * (m.quality === "low" ? SCORE_PARAMS.lowQualityFactor : 1);
    items.push({ key: r.key, label: r.label, phase: r.phase, measurementId: m.id, value: m.value, unit: r.unit, verdict, points: SCORE_PARAMS.points[verdict], weight });
  }
  if (items.length < SCORE_PARAMS.minItems) return { score: null, items };
  const total = items.reduce((s, i) => s + i.weight, 0);
  const got = items.reduce((s, i) => s + i.weight * i.points, 0);
  return { score: Math.round((100 * got) / total), items };
}

export interface SessionScore {
  /** Median of the scored throws, or null when none could be scored. */
  score: number | null;
  /** Throws that got a score. */
  n: number;
  /** Highest minus lowest throw score (null with fewer than 2). */
  spread: number | null;
}

export function sessionScore(scores: readonly (number | null)[]): SessionScore {
  const xs = scores.filter((x): x is number => x !== null && Number.isFinite(x));
  const m = median(xs);
  return {
    score: m === null ? null : Math.round(m),
    n: xs.length,
    spread: xs.length >= 2 ? Math.max(...xs) - Math.min(...xs) : null,
  };
}

export interface ScoreChange {
  delta: number;
  /**
   * Whether the change is bigger than the throw-to-throw wobble: at least `minClearChange`
   * points AND at least half the larger of the two sessions' spreads.
   */
  clear: boolean;
}

export function compareScores(before: SessionScore, after: SessionScore): ScoreChange | null {
  if (before.score === null || after.score === null) return null;
  const delta = after.score - before.score;
  const wobble = Math.max(before.spread ?? 0, after.spread ?? 0) / 2;
  return { delta, clear: Math.abs(delta) >= Math.max(SCORE_PARAMS.minClearChange, wobble) };
}
