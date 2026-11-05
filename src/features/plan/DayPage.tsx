import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { PLAN_DAYS, planProgress } from "../../core/plan";
import { currentPlan, getPlan } from "../../data/repositories/plans";
import { getSettings } from "../../data/repositories/settings";
import type { PlanDayRecord, PlanRecord } from "../../data/types";
import live from "../live-coach/live.module.css";
import { TEMPO_LABEL } from "../live-coach/lib/wording";
import { GuidedSessionController, type SessionSnapshot } from "../session/lib/controller";
import { DayDone } from "./Today";
import s from "./plan.module.css";

interface DayToRun {
  plan: PlanRecord;
  day: PlanDayRecord & { tempo: NonNullable<PlanDayRecord["tempo"]> };
  handedness: "right" | "left";
}

/** The running plan's next practice day, or null (no plan, or the throw test is next). */
async function loadDay(): Promise<DayToRun | null> {
  const [plan, settings] = await Promise.all([currentPlan(), getSettings()]);
  if (!plan) return null;
  const next = planProgress(plan.days, new Date()).next;
  const day = plan.days.find((d) => d.day === next);
  if (!day || day.kind !== "practice" || !day.tempo || day.drills.length === 0) return null;
  return { plan, day: { ...day, tempo: day.tempo }, handedness: settings.defaultHandedness };
}

/**
 * Route: /day — today's plan day, hands-free (issue #57): no test throws, the day's drills in
 * order at its tempo and rep counts, then the day is ticked off and the Day-done screen shows.
 * From Today's Start it begins straight away; opened directly, it waits for a tap on Start.
 */
export default function DayPage() {
  const [found, setFound] = useState<DayToRun | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    loadDay()
      .then((d) => alive && setFound(d))
      .catch(() => alive && setFound(null));
    return () => {
      alive = false;
    };
  }, []);
  if (found === undefined) return <p className={s.cardText}>Loading today's drills…</p>;
  if (found === null)
    return (
      <section className={`${s.today} ${s.center}`}>
        <h1 className={s.title}>No practice day to run</h1>
        <p className={s.cardText}>There's no plan running, or the throw test is next.</p>
        <div className={s.actions}>
          <Link to="/" className={s.start}>
            Back to Today
          </Link>
        </div>
      </section>
    );
  return <DayRun found={found} />;
}

function DayRun({ found }: { found: DayToRun }) {
  const { plan, day } = found;
  const location = useLocation();
  const navigate = useNavigate();
  const [controller] = useState(() => {
    const c = new GuidedSessionController();
    c.setDefaults(plan.style, found.handedness);
    c.setPlanDay({ planId: plan.id, day: day.day, tempo: day.tempo, drills: day.drills.map((x) => ({ drillId: x.drillId, reps: x.reps })) });
    return c;
  });
  useEffect(() => {
    controller.activate();
    return () => controller.dispose();
  }, [controller]);
  // From Today's Start: begin straight away (after StrictMode's test unmount, hence the timer).
  const autostart = (location.state as { autostart?: boolean } | null)?.autostart === true;
  useEffect(() => {
    if (!autostart) return;
    const id = setTimeout(() => void controller.start(), 0);
    return () => clearTimeout(id);
  }, [autostart, controller]);
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    controller.attach(videoRef.current, canvasRef.current);
  });

  // The day is ticked off: show it from the saved plan.
  const [donePlan, setDonePlan] = useState<PlanRecord | null>(null);
  useEffect(() => {
    if (snap.saved !== "saved") return;
    let alive = true;
    void getPlan(plan.id).then((p) => alive && setDonePlan(p));
    return () => {
      alive = false;
    };
  }, [snap.saved, plan.id]);

  if (snap.stage === "results") {
    if (donePlan)
      return <DayDone plan={donePlan} day={day.day} onAhead={() => void navigate(day.day + 1 === PLAN_DAYS ? "/session" : "/", { state: { ahead: true } })} />;
    return (
      <section className={`${s.today} ${s.center}`} aria-live="polite">
        <h1 className={s.title}>{snap.saved === "empty" ? "No reps today" : snap.saved === "failed" ? "Couldn't tick the day off" : `Day ${day.day} done`}</h1>
        <p className={s.cardText}>{snap.caption}</p>
        {(snap.saved === "empty" || snap.saved === "failed") && (
          <div className={s.actions}>
            <Link to="/" className={s.start}>
              Back to Today
            </Link>
          </div>
        )}
      </section>
    );
  }

  const cameraOn = ["starting", "setup", "talking", "drill"].includes(snap.stage);
  return (
    <section className={s.run} aria-labelledby="day-title">
      {snap.stage === "intro" && <Ready found={found} onStart={() => void controller.start()} />}
      {snap.stage === "error" && snap.error && (
        <div className={s.card} role="alert">
          <h2 className={s.cardTitle}>{snap.error.code === "model" ? "The pose model didn't load" : "The camera didn't start"}</h2>
          <p className={s.cardText}>{snap.error.message}</p>
          <div className={s.actions}>
            <button type="button" className={s.start} onClick={() => void controller.start()}>
              Try again
            </button>
          </div>
        </div>
      )}
      {cameraOn && <RunHeader snap={snap} found={found} />}
      <div className={cameraOn ? live.stageWrap : live.hidden}>
        <div className={live.stage} style={{ aspectRatio: `${snap.videoAspect}`, width: `min(100%, calc(42vh * ${snap.videoAspect}))` }}>
          <video ref={videoRef} className={`${live.video} ${snap.mirrored ? live.mirror : ""}`} muted playsInline autoPlay aria-label="Live camera preview" />
          <canvas ref={canvasRef} className={live.canvas} aria-hidden />
          <div className={`${live.edge} ${live[`edge_${snap.edge}`] ?? ""}`} aria-hidden />
          {snap.stage === "drill" && snap.drillHud && !snap.drillHud.personVisible && <div className={live.lostTag}>Step back into the picture</div>}
          {snap.paused && <div className={live.pausedLayer}>{snap.paused === "hidden" ? "Paused (app in background)" : "Paused"}</div>}
        </div>
      </div>
      {cameraOn && <RunBody snap={snap} controller={controller} />}
    </section>
  );
}

/** Opened without Today's Start: one tap to begin (it also lets the voice play). */
function Ready({ found, onStart }: { found: DayToRun; onStart: () => void }) {
  const { day } = found;
  return (
    <>
      <h1 id="day-title" className={s.title}>
        Day {day.day} of {PLAN_DAYS}
      </h1>
      <p className={s.cardText}>
        {day.drills.length} drills · {TEMPO_LABEL[day.tempo]} · about {day.minutes} min. Prop the phone up, step back and listen: the phone stays put,
        you turn.
      </p>
      <div className={s.actions}>
        <button type="button" className={s.start} onClick={onStart}>
          Start
        </button>
      </div>
    </>
  );
}

/** Drill name and "Drill 1 of 3 · slow". */
function RunHeader({ snap, found }: { snap: SessionSnapshot; found: DayToRun }) {
  const drills = snap.plan?.drills ?? [];
  const drill = drills[snap.drillIndex];
  return (
    <header className={s.runHeader}>
      <h1 id="day-title" className={s.runTitle}>
        {drill?.name ?? `Day ${found.day.day}`}
      </h1>
      <p className={s.runMeta}>
        {drill ? `Drill ${snap.drillIndex + 1} of ${drills.length}` : "Starting the camera…"} · {TEMPO_LABEL[found.day.tempo].toLowerCase()}
      </p>
    </header>
  );
}

/** Rep x of y, the last cue big, the day's progress, Pause. */
function RunBody({ snap, controller }: { snap: SessionSnapshot; controller: GuidedSessionController }) {
  const drills = snap.plan?.drills ?? [];
  const drill = drills[snap.drillIndex];
  const hud = snap.stage === "drill" ? snap.drillHud : null;
  const now = drill?.status === "now" ? (hud?.count ?? 0) : 0;
  const total = drills.reduce((n, d) => n + d.repTarget, 0);
  const done = Math.min(total, drills.reduce((n, d) => n + Math.min(d.reps, d.repTarget), 0) + now);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const cue = snap.stage === "setup" && snap.setup && !snap.caption ? snap.setup.text : snap.caption;
  return (
    <>
      {drill && (
        <p className={s.repCount} aria-live="polite">
          {hud ? hud.count : 0} <small>of {hud?.target ?? drill.repTarget}</small>
        </p>
      )}
      <p className={s.cue} aria-live="polite">
        {cue}
      </p>
      {snap.stage === "setup" && snap.setup && snap.caption && <p className={s.cardText}>{snap.setup.text}</p>}
      <div className={s.dayBar} role="progressbar" aria-label="Today's reps" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <div style={{ width: `${pct}%` }} />
      </div>
      <div className={s.actions}>
        {snap.paused === "user" ? (
          <>
            <button type="button" className={s.start} onClick={() => controller.resume()}>
              Resume
            </button>
            <button type="button" className={s.quiet} onClick={() => controller.finishNow()}>
              End the day here
            </button>
          </>
        ) : (
          <>
            <button type="button" className={s.start} onClick={() => controller.pause()} disabled={snap.stage === "starting"}>
              Pause
            </button>
            {/* Same as raising a hand: skip the how-to, or move on to the next drill. */}
            <button type="button" className={s.quiet} onClick={() => controller.command({ kind: "next" })} disabled={snap.stage === "starting"}>
              Skip
            </button>
          </>
        )}
      </div>
    </>
  );
}
