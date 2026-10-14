/** End-of-session summary: reps per view, pass rate per check, most common fault, next drill. */
import type { RepResult } from "./engine";
import type { LiveScript, LiveView } from "./types";

export interface CheckSummary {
  id: string;
  label: string;
  /** Reps where the check could be judged. */
  judged: number;
  passed: number;
  close: number;
  failed: number;
  /** Reps where the camera couldn't judge it. */
  unknown: number;
  /** passed ÷ judged, or null when nothing was judged. */
  passRate: number | null;
}

export interface LiveSessionSummary {
  drillId: string;
  startedAt: string;
  endedAt: string;
  totalReps: number;
  views: { view: LiveView; reps: number; target: number }[];
  checks: CheckSummary[];
  mostCommonFault: { id: string; label: string; count: number } | null;
  suggestedDrillId: string | null;
}

export function buildSummary(
  drillId: string,
  script: LiveScript,
  reps: readonly RepResult[],
  times: { startedAt: string; endedAt: string },
): LiveSessionSummary {
  const views = script.views
    .map((v) => ({ view: v.view, reps: reps.filter((r) => r.view === v.view).length, target: v.repTarget }))
    .filter((v) => v.reps > 0);
  const checks: CheckSummary[] = script.checks.map((c) => {
    const rs = reps.flatMap((r) => r.checks.filter((x) => x.id === c.id));
    const passed = rs.filter((x) => x.status === "pass").length;
    const close = rs.filter((x) => x.status === "warn").length;
    const failed = rs.filter((x) => x.status === "fail").length;
    const unknown = rs.filter((x) => x.status === "unknown").length;
    const judged = passed + close + failed;
    return { id: c.id, label: c.label, judged, passed, close, failed, unknown, passRate: judged ? passed / judged : null };
  });
  let worst: CheckSummary | null = null;
  for (const c of checks) if (c.failed > 0 && (!worst || c.failed > worst.failed)) worst = c; // ties: script priority order
  const tryId = worst ? script.checks.find((c) => c.id === worst!.id)?.tryDrillId : undefined;
  return {
    drillId,
    ...times,
    totalReps: reps.length,
    views,
    checks: checks.filter((c) => c.judged + c.unknown > 0),
    mostCommonFault: worst ? { id: worst.id, label: worst.label, count: worst.failed } : null,
    suggestedDrillId: tryId ?? script.nextDrillId ?? null,
  };
}
