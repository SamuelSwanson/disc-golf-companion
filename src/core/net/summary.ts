/** A set of net throws: hit rate, where the misses drift, and how tight the group is (issue #63). */
import type { Hit } from "./geometry";

export interface NetSummary {
  throws: number;
  hits: number;
  /** 0–1. */
  hitRate: number;
  /** The average miss, in feet: + is right / above the middle. */
  meanDxFt: number;
  meanDyFt: number;
  /** How spread out the throws are around their own average, in feet (0 = every throw landed together). */
  spreadFt: number;
}

export function summarise(hits: readonly Hit[]): NetSummary {
  const n = hits.length;
  if (n === 0) return { throws: 0, hits: 0, hitRate: 0, meanDxFt: 0, meanDyFt: 0, spreadFt: 0 };
  const meanDxFt = hits.reduce((s, h) => s + h.dxFt, 0) / n;
  const meanDyFt = hits.reduce((s, h) => s + h.dyFt, 0) / n;
  const spreadFt = Math.sqrt(hits.reduce((s, h) => s + (h.dxFt - meanDxFt) ** 2 + (h.dyFt - meanDyFt) ** 2, 0) / n);
  const count = hits.filter((h) => h.hit).length;
  return { throws: n, hits: count, hitRate: count / n, meanDxFt, meanDyFt, spreadFt };
}

/** Fewer throws than this say nothing about a drift. */
export const MIN_THROWS_FOR_DRIFT = 4;
/** An average miss under this many inches is not worth mentioning. */
export const DRIFT_INCHES = 2;

/**
 * One plain sentence about the pattern, or null when there isn't one yet: "Your throws drift right
 * by about 4 in." The bias (average miss) is the aim or release being off the same way each time;
 * the spread is just how much the throws vary. When the group is tight but off-centre, the fix is
 * aim; when it is wide, it is repeatability.
 */
export function driftWords(s: NetSummary): string | null {
  if (s.throws < MIN_THROWS_FOR_DRIFT) return null;
  const dx = Math.round(Math.abs(s.meanDxFt) * 12);
  const dy = Math.round(Math.abs(s.meanDyFt) * 12);
  const parts: string[] = [];
  if (dx >= DRIFT_INCHES) parts.push(`${s.meanDxFt < 0 ? "left" : "right"} by about ${dx} in`);
  if (dy >= DRIFT_INCHES) parts.push(`${s.meanDyFt < 0 ? "low" : "high"} by about ${dy} in`);
  return parts.length ? `Your throws drift ${parts.join(" and ")}.` : null;
}
