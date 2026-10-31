/**
 * Guided Session — what to work on, from the coaching results of several test throws.
 *
 * One throw is not a pattern, so an observation that shows up in more of the throws ranks higher
 * (ties keep the coaching engine's own order from the first throw it appeared in). Filming-quality
 * observations are left out: they are about the camera, not the throw.
 *
 * Throws from two camera views: some things can only be seen from one of them, so an observation
 * is ranked by its share of the throws from the view it was seen in most (3 of 3 from behind beats
 * 2 of 3 from the side), then by how many throws it was seen in overall.
 */
import type { CoachingResult } from "../coaching/types";
import type { CameraView } from "../pose/types";

/** Rules about the footage rather than the throw. */
export const NOT_TECHNIQUE_RULES: readonly string[] = ["low-pose-detection"];

export interface SessionFocus {
  ruleId: string;
  title: string;
  /** Explanation from the first throw it appeared in. */
  explanation: string;
  /** In how many of the throws it was seen (from `view`, when the throws' views are known). */
  seenIn: number;
  throws: number;
  /** The view it was seen from most, when the throws' views are known. */
  view?: CameraView;
  /** Suggested drills, most suggested first. */
  drillIds: string[];
}

/** `views`: the camera view of each result (same order), when the throws came from more than one. */
export function combineFindings(results: readonly (CoachingResult | null)[], max = 2, views?: readonly CameraView[]): SessionFocus[] {
  const throws = results.flatMap((r, i) => (r ? [{ r, view: views?.[i] }] : []));
  const perView = new Map<CameraView | undefined, number>();
  for (const t of throws) perView.set(t.view, (perView.get(t.view) ?? 0) + 1);
  interface Entry {
    focus: SessionFocus;
    order: number;
    drills: Map<string, number>;
    seen: Map<CameraView | undefined, number>;
  }
  const byRule = new Map<string, Entry>();
  let order = 0;
  for (const { r, view } of throws) {
    r.observations.forEach((o, rank) => {
      if (NOT_TECHNIQUE_RULES.includes(o.ruleId)) return;
      let e = byRule.get(o.ruleId);
      if (!e) {
        e = { focus: { ruleId: o.ruleId, title: o.title, explanation: o.explanation, seenIn: 0, throws: throws.length, drillIds: [] }, order: order++ * 100 + rank, drills: new Map(), seen: new Map() };
        byRule.set(o.ruleId, e);
      }
      e.focus.seenIn++;
      e.seen.set(view, (e.seen.get(view) ?? 0) + 1);
      for (const rec of r.recommendations) if (rec.observationId === o.id) e.drills.set(rec.drillId, (e.drills.get(rec.drillId) ?? 0) + 1);
    });
  }
  // The view it was seen from most, as a share of that view's throws.
  const best = (e: Entry) => {
    let top: { view: CameraView | undefined; seen: number; of: number } | null = null;
    for (const [view, seen] of e.seen) {
      const of = perView.get(view) ?? 1;
      if (!top || seen / of > top.seen / top.of) top = { view, seen, of };
    }
    return top!;
  };
  return [...byRule.values()]
    .map((e) => ({ e, b: best(e) }))
    .sort((p, q) => q.b.seen / q.b.of - p.b.seen / p.b.of || q.e.focus.seenIn - p.e.focus.seenIn || p.e.order - q.e.order)
    .slice(0, max)
    .map(({ e, b }) => ({
      ...e.focus,
      ...(views ? { seenIn: b.seen, throws: b.of, ...(b.view ? { view: b.view } : {}) } : {}),
      drillIds: [...e.drills.entries()].sort((x, y) => y[1] - x[1]).map(([id]) => id),
    }));
}

/** Drills for the focus list without repeats, taking turns so every focus gets its best drill first. */
export function focusDrills(focus: readonly SessionFocus[], max = 3): string[] {
  const out: string[] = [];
  const longest = Math.max(0, ...focus.map((f) => f.drillIds.length));
  for (let i = 0; i < longest; i++) {
    for (const f of focus) {
      const id = f.drillIds[i];
      if (id !== undefined && !out.includes(id)) out.push(id);
    }
  }
  return out.slice(0, max);
}
