/** Writing a 2-week plan from a Guided Session's throw test, and closing the plan it replaces. */
import { ALL_DRILLS } from "../../../content/drills";
import { COACHING_RULES } from "../../../content/rules";
import { generatePlan, planFixes, planProgress, PLAN_DAYS } from "../../../core/plan";
import { newId } from "../../../data/backup/backup";
import { listGuidedSessions } from "../../../data/repositories/guidedSessions";
import { completeDay, currentPlan, startPlan } from "../../../data/repositories/plans";
import type { GuidedSessionRecord, PlanRecord } from "../../../data/types";

export type PlanSource = Pick<GuidedSessionRecord, "id" | "style" | "focus" | "before">;

export function planRecord(session: PlanSource, now: Date = new Date(), id: string = newId()): PlanRecord {
  const plan = generatePlan({ fixes: planFixes(session.focus, COACHING_RULES), style: session.style, drills: ALL_DRILLS });
  return {
    id,
    createdAt: now.toISOString(),
    sessionId: session.id,
    style: plan.style,
    fixes: plan.fixes,
    startScore: session.before.score,
    days: plan.days.map((d) => ({ ...d, drills: d.drills.map((x) => ({ ...x })), completedAt: null })),
    retest: null,
    endedAt: null,
  };
}

/**
 * Writes and saves a new plan from the session. A running plan waiting for its day-14 throw test
 * is finished with this session as the retest; any other running plan is replaced.
 */
export async function startPlanFrom(session: PlanSource, now: Date = new Date()): Promise<PlanRecord> {
  const running = await currentPlan();
  if (running && planProgress(running.days, now).next === PLAN_DAYS) {
    await completeDay(running.id, now, { sessionId: session.id, score: session.before.score });
  }
  const plan = planRecord(session, now);
  await startPlan(plan);
  return plan;
}

/**
 * Day 14 ticks itself off when a throw test was saved after day 13 was done (the person pressed
 * Start on day 14 and finished the Guided Session). Returns the updated plan, or the plan as it was.
 */
export async function tickRetestIfDone(plan: PlanRecord, now: Date = new Date()): Promise<PlanRecord> {
  const progress = planProgress(plan.days, now);
  const day13 = plan.days.find((d) => d.day === PLAN_DAYS - 1)?.completedAt;
  if (plan.endedAt || progress.next !== PLAN_DAYS || !day13) return plan;
  const [latest] = await listGuidedSessions(1);
  if (!latest || Date.parse(latest.endedAt) <= Date.parse(day13) || latest.before.score === null) return plan;
  return (await completeDay(plan.id, new Date(latest.endedAt), { sessionId: latest.id, score: latest.before.score })) ?? plan;
}
