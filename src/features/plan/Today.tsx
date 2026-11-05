import { useState } from "react";
import { Link, useLocation } from "react-router";
import { getDrill } from "../../content/drills";
import { PLAN_DAYS, planProgress } from "../../core/plan";
import { completeDay } from "../../data/repositories/plans";
import type { PlanRecord } from "../../data/types";
import { primeSpeech } from "../live-coach/lib/voice";
import { TEMPO_LABEL } from "../live-coach/lib/wording";
import { DayStrip } from "./DayStrip";
import { MakePlanButton } from "./MakePlanButton";
import type { PlanHome } from "./lib/usePlanHome";
import s from "./plan.module.css";

/**
 * Home while a plan runs (issue #56): one screen, one main action. "Day 4 of 14", the 14-day strip,
 * today's drills and Start; after ticking off, "Day 4 done"; after day 14, "Plan done".
 */
export function Today({ home, onPlan, onReload }: { home: PlanHome; onPlan: (p: PlanRecord) => void; onReload: () => void }) {
  const { plan } = home;
  const [now] = useState(() => new Date());
  // "Start day 5 now" on the Day-done screen (here, or at the end of a day's session): show the
  // next day without waiting for tomorrow.
  const location = useLocation();
  const [aheadOk, setAheadOk] = useState(() => (location.state as { ahead?: boolean } | null)?.ahead === true);
  const progress = planProgress(plan.days, now);

  if (progress.state === "finished") return <PlanDone home={home} onReload={onReload} />;
  if (progress.state === "done" && !aheadOk) return <DayDone plan={plan} day={progress.day} onAhead={() => setAheadOk(true)} />;

  const day = plan.days.find((d) => d.day === progress.next) ?? plan.days[0]!;
  const markDone = async () => {
    const next = await completeDay(plan.id);
    if (next) {
      setAheadOk(false);
      onPlan(next);
    }
  };

  return (
    <section className={s.today} aria-labelledby="today-title">
      <p className={s.eyebrow}>{fixesLine(plan)}</p>
      <h1 id="today-title" className={s.title}>
        Day {day.day} of {PLAN_DAYS}
      </h1>
      <DayStrip days={plan.days} today={day.day} />

      {day.kind === "retest" ? (
        <div className={s.card}>
          <h2 className={s.cardTitle}>Throw test · about {day.minutes} min</h2>
          <p className={s.cardText}>The same test throws as on day 1, then your before and after.</p>
        </div>
      ) : (
        <div className={s.card}>
          <h2 className={s.cardTitle}>
            Today · {day.minutes} min · {day.tempo ? TEMPO_LABEL[day.tempo] : ""}
          </h2>
          <ul className={s.drills}>
            {day.drills.map((x) => (
              <li key={x.drillId}>
                <Link to={`/drills/${x.drillId}`} className={s.drillName}>
                  {getDrill(x.drillId)?.name ?? x.drillId}
                </Link>
                <span className={s.drillMeta}>
                  {x.minutes} min · {x.reps} reps
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className={s.actions}>
        {/* A practice day runs hands-free at /day and starts straight away (the tap primes the voice);
            day 14 is the throw test. */}
        {day.kind === "retest" || !day.drills[0] ? (
          <Link to="/session" className={s.start}>
            Start
          </Link>
        ) : (
          <Link to="/day" state={{ autostart: true }} className={s.start} onClick={primeSpeech}>
            Start
          </Link>
        )}
        {day.kind === "practice" && (
          <button type="button" className={s.quiet} onClick={() => void markDone()}>
            Mark today done
          </button>
        )}
      </div>
    </section>
  );
}

function fixesLine(plan: PlanRecord): string {
  return plan.fixes.length ? `Working on: ${plan.fixes.map((f) => f.title).join(" · ")}` : "Working on: all-round form";
}

/** Practice minutes in the days done so far. */
function minutesDone(plan: PlanRecord): number {
  return plan.days.filter((d) => d.kind === "practice" && d.completedAt).reduce((n, d) => n + d.minutes, 0);
}

/** "Day 4 done": the strip, minutes practised, and what's next (also the end of a day's session). */
export function DayDone({ plan, day, onAhead }: { plan: PlanRecord; day: number; onAhead: () => void }) {
  const next = day + 1;
  return (
    <section className={`${s.today} ${s.center}`} aria-labelledby="today-title">
      <span className={s.check} aria-hidden>
        <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      </span>
      <h1 id="today-title" className={s.title}>
        Day {day} done
      </h1>
      <DayStrip days={plan.days} today={null} />
      <p className={s.bigNumber}>
        {minutesDone(plan)} <small>min practised</small>
      </p>
      <p className={s.cardText}>
        {next === PLAN_DAYS ? "The throw test is next, to see what changed." : `Day ${next} tomorrow.`}{" "}
        <button type="button" className={s.quiet} onClick={onAhead}>
          {next === PLAN_DAYS ? "Do it now" : `Start day ${next} now`}
        </button>
      </p>
    </section>
  );
}

function PlanDone({ home, onReload }: { home: PlanHome; onReload: () => void }) {
  const { plan, retestSession } = home;
  const before = plan.startScore, after = plan.retest?.score ?? null;
  return (
    <section className={`${s.today} ${s.center}`} aria-labelledby="today-title">
      <h1 id="today-title" className={s.title}>
        Plan done
      </h1>
      <DayStrip days={plan.days} today={null} />
      {before !== null && after !== null && (
        <div className={s.beforeAfter} aria-label={`Throw test: ${before} before, ${after} after`}>
          <span>
            <small>Before</small>
            {before}
          </span>
          <span aria-hidden className={s.arrow}>
            →
          </span>
          <span>
            <small>After</small>
            {after}
          </span>
        </div>
      )}
      <div className={s.actions}>
        {retestSession ? (
          <MakePlanButton getSession={() => retestSession} label="Make my next plan" onMade={onReload} />
        ) : (
          <Link to="/session" className={s.start}>
            Do the throw test
          </Link>
        )}
      </div>
    </section>
  );
}
