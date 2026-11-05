import { useEffect, useState } from "react";
import { Link } from "react-router";
import { PLAN_DAYS, planProgress, PRACTICE_DAYS } from "../../core/plan";
import { listPlans } from "../../data/repositories/plans";
import type { PlanRecord } from "../../data/types";
import { Card } from "../../ui/components";
import { RecentLiveSessions } from "../live-coach/components/LiveHistory";
import { DayStrip } from "../plan/DayStrip";
import { SessionHistory } from "../session/components/SessionHistory";
import s from "./progress.module.css";

function dateText(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** One plan: its strip, days done, and the throw test before → after once there is one. */
function PlanCard({ plan, now }: { plan: PlanRecord; now: Date }) {
  const p = planProgress(plan.days, now);
  const running = plan.endedAt === null;
  const practiced = plan.days.filter((d) => d.kind === "practice" && d.completedAt).length;
  const title = plan.fixes.length ? plan.fixes.map((f) => f.title).join(" · ") : "All-round form";
  return (
    <Card>
      <h3 className={s.planTitle}>{title}</h3>
      <p className="muted">
        {running ? "Running" : p.state === "finished" ? "Done" : "Replaced by a newer plan"} · started {dateText(plan.createdAt)} · {practiced} of {PRACTICE_DAYS} practice
        days done
      </p>
      <DayStrip days={plan.days} today={running && p.state === "todo" ? p.day : null} />
      {plan.startScore !== null && (
        <p className={s.scores}>
          Throw test: {plan.startScore}
          {plan.retest?.score != null ? ` → ${plan.retest.score}` : running ? ` → day ${PLAN_DAYS}` : ""}
        </p>
      )}
    </Card>
  );
}

/** Route: /progress — your plans, then your Guided and Live Coach session history. */
export default function ProgressPage() {
  const [plans, setPlans] = useState<PlanRecord[] | null>(null);
  const [now] = useState(() => new Date());
  useEffect(() => {
    let alive = true;
    listPlans()
      .then((p) => alive && setPlans(p))
      .catch(() => alive && setPlans([]));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className={s.page}>
      <h1>Progress</h1>
      {plans && plans.length === 0 && (
        <Card className={s.empty}>
          <h2>Nothing here yet</h2>
          <p className="muted">Your plans and scores show here after your first throw test.</p>
          <Link to="/session" className={s.cta}>
            Start the throw test
          </Link>
        </Card>
      )}
      {plans && plans.length > 0 && (
        <section aria-labelledby="plans-title" className={s.section}>
          <h2 id="plans-title">Your plans</h2>
          {plans.map((p) => (
            <PlanCard key={p.id} plan={p} now={now} />
          ))}
        </section>
      )}
      <SessionHistory />
      <RecentLiveSessions />
      <p className="muted" style={{ margin: 0 }}>
        Filmed throws are in <Link to="/analyze">Video Analysis</Link>.
      </p>
    </div>
  );
}
