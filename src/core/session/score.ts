/**
 * Guided Session — a 0–100 score for one throw, a session score from several throws, and a
 * before/after comparison.
 *
 * One throw's score: every ideal range (idealRanges.ts) that applies to the throwing style and
 * camera view, judged on its measurement: target = full points, watch = half, outside = none.
 * Ranges the view shows only roughly, and low-quality measurements, count for less. The score is
 * the weighted share of points. Filming-quality ranges ("clip" phase) aren't part of the score, and
 * neither are PROPOSED ranges (not yet approved by the owner; proposedItems judges them for display).
 *
 * Session score: the MEDIAN of the throws, so one odd throw doesn't swing it.
 *
 * A test set has throws from two camera views (3 side-on, 3 from behind). Each view gets its own
 * session score (the median of its throws), and the set gets one COMBINED ("overall") score that
 * counts every ideal range once:
 * - from the view that sees it best (the range's `views[view].visibility`: best > usable > rough;
 *   a tie goes to the view that measured it in more throws, then side before rear);
 * - its points are the MEDIAN of that view's per-throw points for the range, and its weight the
 *   median of their weights (view visibility × low-quality factor, as for one throw);
 * - the overall score is the weighted share of points, like one throw's score (at least
 *   `minItems` ranges).
 * Only scored throws count, so a view without any just doesn't contribute.
 *
 * Before/after: the overall scores are compared, and each view's own scores. When the two sets
 * scored different views (one was skipped), both overall scores are rebuilt from the views they
 * share, so the comparison stays like-for-like. The noise rule needs a throw-to-throw spread: the
 * overall score uses the larger of its views' spreads.
 *
 * ⚠ Weights and the noise rule are placeholders; the score inherits every caveat of the ranges.
 */
import { median } from "../live/classify";
import { classifyIdeal, IDEAL_RANGES, type IdealPhase, type IdealRange, type IdealVerdict, type ViewNote } from "../measurements/idealRanges";
import type { Measurement, MeasurementUnit } from "../measurements/types";
import type { CameraView, ThrowSetup } from "../pose/types";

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
  /** The camera view the throw was filmed from. */
  view: CameraView;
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

/** Judges every range `which` picks (that applies to the style and view) on its first usable measurement. */
function judgeRanges(measurements: readonly Measurement[], setup: ThrowSetup, which: (r: IdealRange) => boolean): ScoreItem[] {
  const byId = new Map<string, Measurement>();
  for (const m of measurements) if (!byId.has(m.id)) byId.set(m.id, m);
  const items: ScoreItem[] = [];
  for (const r of Object.values(IDEAL_RANGES) as IdealRange[]) {
    if (!which(r) || r.phase === "clip" || !r.styles.includes(setup.style)) continue;
    const view = r.views[setup.view];
    if (!view) continue;
    // A range lists its single-frame measurement first, then window versions: first usable wins.
    const m = r.measurementIds.map((id) => byId.get(id)).find((x) => usable(x, setup));
    if (!usable(m, setup)) continue;
    const verdict = classifyIdeal(r, m.value);
    const weight = SCORE_PARAMS.viewWeight[view.visibility] * (m.quality === "low" ? SCORE_PARAMS.lowQualityFactor : 1);
    items.push({ key: r.key, view: setup.view, label: r.label, phase: r.phase, measurementId: m.id, value: m.value, unit: r.unit, verdict, points: SCORE_PARAMS.points[verdict], weight });
  }
  return items;
}

/** One throw's score. PROPOSED ranges (idealRanges `proposed: true`, not yet approved by the owner) are left out. */
export function scoreThrow(measurements: readonly Measurement[], setup: ThrowSetup): ThrowScore {
  const items = judgeRanges(measurements, setup, (r) => !r.proposed);
  if (items.length < SCORE_PARAMS.minItems) return { score: null, items };
  const total = items.reduce((s, i) => s + i.weight, 0);
  const got = items.reduce((s, i) => s + i.weight * i.points, 0);
  return { score: Math.round((100 * got) / total), items };
}

/**
 * The PROPOSED ranges judged exactly as scoreThrow judges approved ones — for display only (the Your
 * angles card). They are never part of a ThrowScore, so no score, before/after or plan uses them.
 */
export function proposedItems(measurements: readonly Measurement[], setup: ThrowSetup): ScoreItem[] {
  return judgeRanges(measurements, setup, (r) => !!r.proposed);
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

// ---------- a test set from two views ----------

/** One test throw and the view it was filmed from. */
export interface ViewThrow {
  view: CameraView;
  score: ThrowScore;
}

/** One ideal range in the combined score. */
export interface CombinedRange {
  key: string;
  label: string;
  /** The view it was taken from (the one that sees it best). */
  view: CameraView;
  /** Median points over that view's throws (0 off target … 1 on target). */
  points: number;
  weight: number;
  /** In how many of that view's throws it was measured. */
  throws: number;
}

export interface SetScore {
  /** The combined score: every range once, from the view that sees it best (see the header). */
  overall: SessionScore;
  /** Per camera view: the median of its scored throws. Views without one are left out. */
  views: Partial<Record<CameraView, SessionScore>>;
  /** The ranges behind `overall`. */
  ranges: CombinedRange[];
}

const VISIBILITY_RANK: Record<ViewNote["visibility"], number> = { best: 3, usable: 2, rough: 1 };
/** Tie-break when two views see a range equally well and measured it equally often. */
const VIEW_ORDER: readonly CameraView[] = ["side", "rear", "front-oblique", "other"];

/** Of the views that measured a range (and in how many throws), the one that sees it best. */
export function bestRangeView(key: string, measured: readonly { view: CameraView; n: number }[]): CameraView | null {
  const r = (IDEAL_RANGES as Record<string, IdealRange>)[key];
  const rank = (v: CameraView) => {
    const note = r?.views[v];
    return note ? VISIBILITY_RANK[note.visibility] : 0;
  };
  const sorted = [...measured].sort((a, b) => rank(b.view) - rank(a.view) || b.n - a.n || VIEW_ORDER.indexOf(a.view) - VIEW_ORDER.indexOf(b.view));
  return sorted[0]?.view ?? null;
}

/**
 * A test set's scores. `overallViews` limits the combined score to those views (for a like-for-like
 * before/after); the per-view scores always cover every view.
 */
export function setScore(throws: readonly ViewThrow[], overallViews?: readonly CameraView[]): SetScore {
  const scored = throws.filter((t) => t.score.score !== null);
  const views: Partial<Record<CameraView, SessionScore>> = {};
  for (const v of VIEW_ORDER) {
    const own = scored.filter((t) => t.view === v);
    if (own.length) views[v] = sessionScore(own.map((t) => t.score.score));
  }
  const counted = overallViews ? scored.filter((t) => overallViews.includes(t.view)) : scored;
  // Range → view → that view's items for it.
  const byKey = new Map<string, Map<CameraView, ScoreItem[]>>();
  for (const t of counted)
    for (const i of t.score.items) {
      const perView = byKey.get(i.key) ?? new Map<CameraView, ScoreItem[]>();
      perView.set(t.view, [...(perView.get(t.view) ?? []), i]);
      byKey.set(i.key, perView);
    }
  const ranges: CombinedRange[] = [];
  for (const [key, perView] of byKey) {
    const view = bestRangeView(key, [...perView].map(([v, items]) => ({ view: v, n: items.length })));
    const items = view ? perView.get(view) : undefined;
    if (!view || !items?.length) continue;
    ranges.push({ key, label: items[0]!.label, view, points: median(items.map((i) => i.points))!, weight: median(items.map((i) => i.weight))!, throws: items.length });
  }
  const total = ranges.reduce((s, r) => s + r.weight, 0);
  const got = ranges.reduce((s, r) => s + r.weight * r.points, 0);
  const spreads = (Object.entries(views) as [CameraView, SessionScore][])
    .filter(([v]) => !overallViews || overallViews.includes(v))
    .map(([, s]) => s.spread)
    .filter((x): x is number => x !== null);
  return {
    overall: {
      score: ranges.length >= SCORE_PARAMS.minItems && total > 0 ? Math.round((100 * got) / total) : null,
      n: counted.length,
      spread: spreads.length ? Math.max(...spreads) : null,
    },
    views,
    ranges,
  };
}

export interface SetComparison {
  before: SetScore;
  after: SetScore;
  /** Before → after of the combined scores (from the views both sets scored). */
  overall: ScoreChange | null;
  /** Before → after for each view both sets scored. */
  views: Partial<Record<CameraView, ScoreChange>>;
  /** The views the comparison rests on. */
  sharedViews: CameraView[];
}

/** Compares two test sets like-for-like (see the header). */
export function compareSets(before: readonly ViewThrow[], after: readonly ViewThrow[]): SetComparison {
  let b = setScore(before), a = setScore(after);
  const vb = Object.keys(b.views) as CameraView[], va = Object.keys(a.views) as CameraView[];
  const shared = vb.filter((v) => va.includes(v));
  if (shared.length > 0 && (shared.length < vb.length || shared.length < va.length)) {
    b = setScore(before, shared);
    a = setScore(after, shared);
  }
  const views: Partial<Record<CameraView, ScoreChange>> = {};
  for (const v of shared) {
    const c = compareScores(b.views[v]!, a.views[v]!);
    if (c) views[v] = c;
  }
  return { before: b, after: a, overall: shared.length ? compareScores(b.overall, a.overall) : null, views, sharedViews: shared };
}
