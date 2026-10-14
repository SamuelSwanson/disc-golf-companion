/**
 * A simple trend over saved Live Coach sessions: the pass rate of each check, session by session.
 * Pure; the sessions come from the database (src/data/repositories/liveSessions.ts).
 */
import type { LiveSessionSummary } from "./summary";

export type TrendWord = "improving" | "slipping" | "steady";

export interface CheckTrend {
  id: string;
  label: string;
  /** Pass rate per session, oldest → newest (null = not judged in that session). */
  rates: (number | null)[];
  /** The most recent pass rate, or null. */
  latest: number | null;
  /** Latest vs the average of the earlier sessions; null with fewer than two judged sessions. */
  trend: TrendWord | null;
}

/** A change in pass rate smaller than this (0–1) counts as "steady". */
export const TREND_STEP = 0.1;

/**
 * Pass-rate trend per check over the last `maxSessions` sessions (any order in; sorted by end time).
 * Checks are listed in the order of the newest session that has them.
 */
export function checkTrends(sessions: readonly Pick<LiveSessionSummary, "endedAt" | "checks">[], maxSessions = 5): CheckTrend[] {
  const recent = [...sessions].sort((a, b) => a.endedAt.localeCompare(b.endedAt)).slice(-maxSessions);
  const order: { id: string; label: string }[] = [];
  for (const s of [...recent].reverse()) {
    for (const c of s.checks) if (!order.some((o) => o.id === c.id)) order.push({ id: c.id, label: c.label });
  }
  return order.map(({ id, label }) => {
    const rates = recent.map((s) => s.checks.find((c) => c.id === id)?.passRate ?? null);
    const judged = rates.filter((r): r is number => r !== null);
    const latest = judged.length ? judged[judged.length - 1]! : null;
    let trend: TrendWord | null = null;
    if (judged.length >= 2 && latest !== null) {
      const earlier = judged.slice(0, -1);
      const avg = earlier.reduce((a, b) => a + b, 0) / earlier.length;
      trend = latest - avg >= TREND_STEP ? "improving" : avg - latest >= TREND_STEP ? "slipping" : "steady";
    }
    return { id, label, rates, latest, trend };
  });
}
