/**
 * Saved 2-week plans (issues #55, #56). At most one plan runs at a time: the newest one without an
 * `endedAt`. Starting a new plan ends the one still running.
 */
import { completeNextDay } from "../../core/plan/progress";
import { db } from "../db";
import type { PlanDaySummary, PlanRecord } from "../types";

/** Saves a new plan and ends any plan still running (in one transaction). */
export async function startPlan(plan: PlanRecord): Promise<void> {
  await db.transaction("rw", db.plans, async () => {
    await db.plans
      .filter((p) => p.endedAt === null && p.id !== plan.id)
      .modify((p: PlanRecord) => {
        p.endedAt = plan.createdAt;
      });
    await db.plans.put(plan);
  });
}

/** The newest plan (running or not), or null. */
export async function latestPlan(): Promise<PlanRecord | null> {
  return (await db.plans.orderBy("createdAt").last()) ?? null;
}

/** The running plan, or null. */
export async function currentPlan(): Promise<PlanRecord | null> {
  const p = await latestPlan();
  return p && p.endedAt === null ? p : null;
}

export async function getPlan(id: string): Promise<PlanRecord | null> {
  return (await db.plans.get(id)) ?? null;
}

/**
 * A practice day run hands-free (issue #57) is over: ticks it off (keeping an earlier tick) and
 * keeps its summary. Returns the updated plan (null if there is no such plan or day).
 */
export async function finishPlanDay(id: string, day: number, summary: PlanDaySummary, at: Date = new Date()): Promise<PlanRecord | null> {
  return db.transaction("rw", db.plans, async () => {
    const plan = await db.plans.get(id);
    if (!plan?.days.some((d) => d.day === day)) return null;
    const next: PlanRecord = { ...plan, days: plan.days.map((d) => (d.day === day ? { ...d, completedAt: d.completedAt ?? at.toISOString(), summary } : d)) };
    await db.plans.put(next);
    return next;
  });
}

/** Newest first. */
export async function listPlans(): Promise<PlanRecord[]> {
  return db.plans.orderBy("createdAt").reverse().toArray();
}

/**
 * Ticks off the plan's next day. Ticking off day 14 (the retest) finishes the plan; it can carry
 * the retest's session and score. Returns the updated plan (null if there is no such plan).
 */
export async function completeDay(id: string, at: Date = new Date(), retest?: NonNullable<PlanRecord["retest"]>): Promise<PlanRecord | null> {
  return db.transaction("rw", db.plans, async () => {
    const plan = await db.plans.get(id);
    if (!plan) return null;
    const days = completeNextDay(plan.days, at);
    const finished = days.every((d) => d.completedAt);
    const next: PlanRecord = {
      ...plan,
      days,
      ...(finished ? { endedAt: plan.endedAt ?? at.toISOString(), retest: retest ?? plan.retest ?? { sessionId: null, score: null } } : {}),
    };
    await db.plans.put(next);
    return next;
  });
}
