import { useCallback, useEffect, useState } from "react";
import { sameLocalDay } from "../../../core/plan";
import { getGuidedSession } from "../../../data/repositories/guidedSessions";
import { latestPlan } from "../../../data/repositories/plans";
import type { GuidedSessionRecord, PlanRecord } from "../../../data/types";
import { tickRetestIfDone } from "./planRecord";

export interface PlanHome {
  plan: PlanRecord;
  /** The day-14 throw test's session, once the plan is finished (to write the next plan from). */
  retestSession: GuidedSessionRecord | null;
}

/** The plan home leads with: the running one, or one finished today ("Plan done" until tomorrow). */
export async function loadPlanHome(now: Date = new Date()): Promise<PlanHome | null> {
  const latest = await latestPlan();
  const plan = latest ? await tickRetestIfDone(latest, now) : null;
  if (!plan) return null;
  const finishedToday = !!plan.endedAt && plan.days.every((d) => d.completedAt) && sameLocalDay(new Date(plan.endedAt), now);
  if (plan.endedAt && !finishedToday) return null;
  const retestSession = plan.retest?.sessionId ? await getGuidedSession(plan.retest.sessionId) : null;
  return { plan, retestSession };
}

/** `home` is undefined while loading and null when no plan is running. */
export function usePlanHome(): { home: PlanHome | null | undefined; setPlan: (p: PlanRecord) => void; reload: () => void } {
  const [home, setHome] = useState<PlanHome | null | undefined>(undefined);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    loadPlanHome()
      .then((h) => alive && setHome(h))
      .catch(() => alive && setHome(null));
    return () => {
      alive = false;
    };
  }, [version]);
  const setPlan = useCallback((plan: PlanRecord) => setHome((h) => (h ? { ...h, plan } : h)), []);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { home, setPlan, reload };
}
