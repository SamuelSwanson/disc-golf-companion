import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { getDrill } from "../../content/drills";
import { IDEAL_PHASE_LABELS, type IdealVerdict } from "../../core/measurements/idealRanges";
import type { MeasurementUnit } from "../../core/measurements/types";
import { getSettings } from "../../data/repositories/settings";
import { Button, Card, Notice } from "../../ui/components";
import { VoiceSettings } from "../live-coach/components/VoiceSettings";
import live from "../live-coach/live.module.css";
import { GuidedSessionController, TEST_THROWS, type SessionSnapshot, type TestThrow } from "./lib/controller";
import { SESSION_PLACEMENT, SESSION_VIEW_LABEL, type SessionView } from "./lib/wording";
import s from "./session.module.css";

/** Route: /session — the hands-free Guided Session (issue #47). This step: scored test throws (#48). */
export default function SessionPage() {
  const [run, setRun] = useState(0);
  // A new key gives a fresh session (camera, throws) for "Go again".
  return <Session key={run} onAgain={() => setRun((r) => r + 1)} />;
}

function Session({ onAgain }: { onAgain: () => void }) {
  const [controller] = useState(() => new GuidedSessionController());
  useEffect(() => {
    controller.activate();
    getSettings()
      .then((st) => controller.setPlayer(st.defaultStyle, st.defaultHandedness))
      .catch(() => undefined);
    return () => controller.dispose();
  }, [controller]);
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    controller.attach(videoRef.current, canvasRef.current);
  });

  const cameraOn = snap.stage === "starting" || snap.stage === "setup" || snap.stage === "throwing" || snap.stage === "analysing";

  return (
    <div className={`${live.page} ${live.session}`}>
      <h1>Guided Session</h1>

      {snap.stage === "intro" && <Intro snap={snap} controller={controller} />}
      {snap.stage === "error" && snap.error && (
        <Notice tone="error">
          <strong>{snap.error.code === "model" ? "The pose model didn't load" : "The camera didn't start"}</strong>
          <p>{snap.error.message}</p>
          <Button variant="primary" onClick={() => void controller.start()}>
            Try again
          </Button>
        </Notice>
      )}

      <div className={cameraOn ? live.stageWrap : live.hidden}>
        <div className={live.stage} style={{ aspectRatio: `${snap.videoAspect}`, width: `min(100%, calc(62vh * ${snap.videoAspect}))` }}>
          <video ref={videoRef} className={`${live.video} ${snap.mirrored ? live.mirror : ""}`} muted playsInline autoPlay aria-label="Live camera preview" />
          <canvas ref={canvasRef} className={live.canvas} aria-hidden />
          <div className={`${live.edge} ${live[`edge_${snap.edge}`] ?? ""}`} aria-hidden />
          {snap.paused && <div className={live.pausedLayer}>Paused (app in background)</div>}
        </div>
      </div>

      {cameraOn && <Running snap={snap} controller={controller} />}
      {snap.stage === "results" && snap.results && <Results snap={snap} onAgain={onAgain} />}
    </div>
  );
}

function Intro({ snap, controller }: { snap: SessionSnapshot; controller: GuidedSessionController }) {
  return (
    <>
      <p className={live.intro}>
        Hands-free: prop your phone or laptop up, step back, and listen. The coach gets you into the picture, then you make {TEST_THROWS} throws at
        your normal speed. Each one is scored automatically, and at the end you hear your score, the main thing to work on, and drills that help.
      </p>
      <Card>
        <h2>You</h2>
        <div className={s.pickRow}>
          <span>Style</span>
          {(["backhand", "forehand"] as const).map((st) => (
            <Button key={st} size="small" aria-pressed={snap.style === st} onClick={() => controller.setPlayer(st, snap.handedness)}>
              {st === "backhand" ? "Backhand" : "Forehand"}
            </Button>
          ))}
        </div>
        <div className={s.pickRow}>
          <span>Throwing hand</span>
          {(["right", "left"] as const).map((h) => (
            <Button key={h} size="small" aria-pressed={snap.handedness === h} onClick={() => controller.setPlayer(snap.style, h)}>
              {h === "right" ? "Right" : "Left"}
            </Button>
          ))}
        </div>
        <div className={s.pickRow}>
          <span>Camera</span>
          {(["side", "rear"] as const).map((v: SessionView) => (
            <Button key={v} size="small" aria-pressed={snap.view === v} onClick={() => controller.setView(v)}>
              {SESSION_VIEW_LABEL[v]}
            </Button>
          ))}
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>
          {SESSION_PLACEMENT[snap.view]} Throw into a net or away from the phone.
        </p>
      </Card>
      <Card>
        <h2>Camera &amp; voice</h2>
        <div className={live.actions} style={{ marginBottom: "var(--space-3)" }}>
          <span>Camera: {snap.prefs.facing === "user" ? "front (selfie)" : "back"}</span>
          <Button size="small" onClick={() => controller.setFacing(snap.prefs.facing === "user" ? "environment" : "user")}>
            Use the {snap.prefs.facing === "user" ? "back" : "front"} camera
          </Button>
        </div>
        <VoiceSettings
          voice={snap.prefs.voice}
          model={snap.prefs.model}
          speechSupported={snap.speechSupported}
          onVoice={(p) => controller.setVoicePrefs(p)}
          onModel={(m) => controller.setModelPref(m)}
        />
        {!snap.speechSupported && <Notice tone="warning">This browser can't speak, so you'll need to read the screen.</Notice>}
      </Card>
      <div>
        <Button variant="primary" className={live.bigButton} onClick={() => void controller.start()}>
          Start
        </Button>
      </div>
    </>
  );
}

function Running({ snap, controller }: { snap: SessionSnapshot; controller: GuidedSessionController }) {
  const scored = snap.throws.filter((t) => t.score !== null).length;
  return (
    <>
      {snap.stage === "starting" && <p className={live.setupIssue}>Starting the camera and loading the pose models…</p>}
      {snap.stage === "setup" && snap.setup && (
        <Card className={live.setupBox}>
          <p className={live.setupIssue} aria-live="polite">
            {snap.setup.text}
          </p>
          <div className={live.progress} aria-label="Setup progress">
            <div style={{ width: `${Math.round(snap.setup.progress * 100)}%` }} />
          </div>
          {snap.view === "side" && (
            <>
              <p style={{ marginBottom: 0 }}>
                <strong>Where is the target?</strong> As you stand facing the phone, the target is on your…
                {snap.targetSideSource === "auto" && <span className="muted"> (detected from your stance)</span>}
              </p>
              <div className={live.targetButtons}>
                {(["left", "right"] as const).map((side) => (
                  <Button key={side} aria-pressed={snap.targetSide === side} onClick={() => controller.setTargetSide(side)}>
                    {side === "left" ? "← my left" : "my right →"}
                  </Button>
                ))}
              </div>
            </>
          )}
        </Card>
      )}
      {(snap.stage === "throwing" || snap.stage === "analysing") && (
        <Card>
          <p className={live.setupIssue} aria-live="polite">
            {snap.stage === "analysing" ? "Scoring that throw…" : `Throw ${scored + 1} of ${TEST_THROWS}: whenever you're ready`}
          </p>
          <ThrowChips throws={snap.throws} />
        </Card>
      )}
      {snap.caption && <p className="muted">“{snap.caption}”</p>}
      <div className={live.controls}>
        {snap.stage === "throwing" && <Button onClick={() => controller.scoreLastSeconds()}>It missed my throw: score the last 3 seconds</Button>}
        <Button onClick={() => controller.setVoicePrefs({ muted: !snap.prefs.voice.muted })}>{snap.prefs.voice.muted ? "Unmute" : "Mute"}</Button>
        <Button onClick={() => controller.finishNow()}>Finish</Button>
      </div>
      <p className={live.meta}>
        {snap.cameraFps ? `Camera ${Math.round(snap.cameraFps)} fps` : ""}
        {snap.liveFps !== null ? ` · live tracking ${Math.round(snap.liveFps)} poses/s` : ""} · Keep this tab in front; the coach pauses when you switch away.
      </p>
    </>
  );
}

function ThrowChips({ throws }: { throws: TestThrow[] }) {
  if (throws.length === 0) return null;
  return (
    <ul className={s.chips}>
      {throws.map((t) => (
        <li key={t.attempt} className={t.score === null ? s.chipMissed : undefined}>
          {t.score === null ? "Not scored" : t.score}
          <small>{Math.round(t.fps)} fps</small>
        </li>
      ))}
    </ul>
  );
}

const VERDICT_MARK: Record<IdealVerdict, { mark: string; cls: string; word: string }> = {
  target: { mark: "●", cls: "target", word: "On target" },
  watch: { mark: "◐", cls: "watch", word: "Close" },
  fault: { mark: "○", cls: "fault", word: "Off target" },
};

function fmt(v: number, unit: MeasurementUnit): string {
  switch (unit) {
    case "deg":
      return `${Math.round(v)}°`;
    case "ms":
      return `${Math.round(v)} ms`;
    case "ratio":
      return `${Math.round(v * 100)}%`;
    case "bodyHeights":
      return `${v.toFixed(2)} bh`;
    default:
      return v.toFixed(2);
  }
}

function Results({ snap, onAgain }: { snap: SessionSnapshot; onAgain: () => void }) {
  const r = snap.results!;
  const scored = snap.throws.filter((t) => t.score !== null);
  const rows = new Map<string, { label: string; phase: string }>();
  for (const t of scored) for (const i of t.items) if (!rows.has(i.key)) rows.set(i.key, { label: i.label, phase: IDEAL_PHASE_LABELS[i.phase] });
  return (
    <>
      <Card>
        <p className={s.scoreLabel}>Your score</p>
        <p className={s.score}>{r.score.score ?? "–"}</p>
        <p className="muted" style={{ marginBottom: 0 }}>
          Median of {r.score.n} scored throw{r.score.n === 1 ? "" : "s"}
          {r.score.spread !== null ? ` (they ranged over ${r.score.spread} points)` : ""}. The score is the share of the app's target ranges your
          throws hit, from what this camera view can see. The ranges are early, hand-picked placeholders, so use it to compare your own throws, not
          against other players.
        </p>
        <ThrowChips throws={snap.throws} />
      </Card>

      <Card>
        <h2>What to work on</h2>
        {r.focus.length === 0 ? (
          <p style={{ marginBottom: 0 }}>Nothing stood out across your throws from this view.</p>
        ) : (
          <ol className={live.list}>
            {r.focus.map((f) => (
              <li key={f.ruleId}>
                <strong>{f.title}</strong> <span className="muted">(seen in {f.seenIn} of {f.throws} throws)</span>
                <br />
                {f.explanation}
              </li>
            ))}
          </ol>
        )}
      </Card>

      {r.drillIds.length > 0 && (
        <Card>
          <h2>Drills that help</h2>
          <ol className={live.list}>
            {r.drillIds.map((id) => {
              const d = getDrill(id);
              if (!d) return null;
              return (
                <li key={id}>
                  <Link to={`/drills/${id}`}>{d.name}</Link>
                  {d.live && (
                    <>
                      {" · "}
                      <Link to={`/live/${id}`}>Start with Live Coach</Link>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        </Card>
      )}

      {rows.size > 0 && (
        <Card>
          <h2>Throw by throw</h2>
          <div className={s.tableWrap}>
            <table className={live.summaryTable}>
              <thead>
                <tr>
                  <th>What</th>
                  {scored.map((t, i) => (
                    <th key={t.attempt}>Throw {i + 1}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...rows.entries()].map(([key, row]) => (
                  <tr key={key}>
                    <td>
                      {row.label}
                      <br />
                      <small className="muted">{row.phase}</small>
                    </td>
                    {scored.map((t) => {
                      const it = t.items.find((x) => x.key === key);
                      if (!it) return <td key={t.attempt} className="muted">–</td>;
                      const v = VERDICT_MARK[it.verdict];
                      return (
                        <td key={t.attempt} className={s[v.cls]} title={v.word}>
                          {v.mark} {fmt(it.value, it.unit)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ marginBottom: 0 }}>
            ● on target · ◐ close · ○ off target. Every number is a 2D estimate from one camera.
          </p>
        </Card>
      )}

      <div className={live.actions}>
        <Button variant="primary" onClick={onAgain}>
          Go again
        </Button>
      </div>
    </>
  );
}
