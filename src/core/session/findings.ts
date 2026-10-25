/**
 * Guided Session — what to work on, from the coaching results of several test throws.
 *
 * One throw is not a pattern, so an observation that shows up in more of the throws ranks higher
 * (ties keep the coaching engine's own order from the first throw it appeared in). Filming-quality
 * observations are left out: they are about the camera, not the throw.
 */
import type { CoachingResult } from "../coaching/types";

/** Rules about the footage rather than the throw. */
export const NOT_TECHNIQUE_RULES: readonly string[] = ["low-pose-detection"];

export interface SessionFocus {
  ruleId: string;
  title: string;
  /** Explanation from the first throw it appeared in. */
  explanation: string;
  /** In how many of the throws it was seen. */
  seenIn: number;
  throws: number;
  /** Suggested drills, most suggested first. */
  drillIds: string[];
}

export function combineFindings(results: readonly (CoachingResult | null)[], max = 2): SessionFocus[] {
  const throws = results.filter((r): r is CoachingResult => r !== null);
  const byRule = new Map<string, { focus: SessionFocus; order: number; drills: Map<string, number> }>();
  let order = 0;
  for (const r of throws) {
    r.observations.forEach((o, rank) => {
      if (NOT_TECHNIQUE_RULES.includes(o.ruleId)) return;
      let e = byRule.get(o.ruleId);
      if (!e) {
        e = { focus: { ruleId: o.ruleId, title: o.title, explanation: o.explanation, seenIn: 0, throws: throws.length, drillIds: [] }, order: order++ * 100 + rank, drills: new Map() };
        byRule.set(o.ruleId, e);
      }
      e.focus.seenIn++;
      for (const rec of r.recommendations) if (rec.observationId === o.id) e.drills.set(rec.drillId, (e.drills.get(rec.drillId) ?? 0) + 1);
    });
  }
  return [...byRule.values()]
    .sort((a, b) => b.focus.seenIn - a.focus.seenIn || a.order - b.order)
    .slice(0, max)
    .map((e) => ({ ...e.focus, drillIds: [...e.drills.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id) }));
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
