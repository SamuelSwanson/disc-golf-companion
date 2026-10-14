import type { ReactNode } from "react";
import type { Drill } from "../../../content/schema";
import { Button, Card, Notice } from "../../../ui/components";
import { FRAMING_TEXT, viewFraming } from "../../../core/live";
import { VIEW_LABEL, SAFETY_LINE } from "../lib/wording";
import s from "../live.module.css";

/** What the drill does, which views and why, limits, safety, and the Start button. */
export function IntroPanel({
  drill,
  speechSupported,
  freeReps = false,
  onStart,
  children,
}: {
  drill: Drill;
  speechSupported: boolean;
  /** Coached-sequence drills: free reps on (the steps are watched, not called). */
  freeReps?: boolean;
  onStart: () => void;
  children?: ReactNode;
}) {
  const live = drill.live!;
  return (
    <>
      <header>
        <h1>{drill.name}</h1>
        <p className={s.intro}>{drill.objective}</p>
      </header>
      <Notice tone="warning">
        <strong>Safety</strong>
        <ul className={s.list}>
          <li>{SAFETY_LINE}</li>
          {drill.safety.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </Notice>
      {!speechSupported && <Notice>This browser can't speak, so cues will appear as big captions on the screen instead.</Notice>}
      <Card>
        <h2>Camera views (in this order)</h2>
        <ol className={s.list}>
          {live.views.map((v) => (
            <li key={v.view}>
              <strong>{VIEW_LABEL[v.view]}</strong> — {v.repTarget} reps. Frame: {FRAMING_TEXT[viewFraming(v)].show.toLowerCase()}. {v.placement}
              <br />
              <span className="muted">Checks: {live.checks.filter((c) => c.views.includes(v.view)).map((c) => c.label).join(", ")}</span>
            </li>
          ))}
        </ol>
      </Card>
      {live.sequence && (
        <Card>
          <h2>{freeReps ? "Free reps: the coach watches for these steps without calling them" : "The coach calls each step and waits for you"}</h2>
          <ol className={s.list}>
            {live.sequence.steps.map((st) => (
              <li key={st.id}>“{st.cue}”</li>
            ))}
          </ol>
        </Card>
      )}
      <Card>
        <h2>What the camera checks</h2>
        <ul className={s.list}>
          {live.checks.map((c) => (
            <li key={c.id}>
              <strong>{c.label}</strong> ({c.views.map((v) => VIEW_LABEL[v]).join(", ")}): {c.measures}
            </li>
          ))}
        </ul>
        <p className="muted" style={{ marginBottom: 0 }}>
          <strong>Limits:</strong> {live.limits}
        </p>
      </Card>
      {children}
      <div className={s.actions}>
        <Button variant="primary" className={s.bigButton} onClick={onStart}>
          Start camera &amp; coach
        </Button>
        <span className="muted">The browser will ask for camera permission. Nothing is recorded or uploaded.</span>
      </div>
    </>
  );
}
