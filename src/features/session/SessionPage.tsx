import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { getDrill } from "../../content/drills";
import { IDEAL_PHASE_LABELS, type IdealVerdict } from "../../core/measurements/idealRanges";
import type { MeasurementUnit } from "../../core/measurements/types";
import { getSettings } from "../../data/repositories/settings";
import { Button, Card, Notice } from "../../ui/components";
import { VoiceSettings } from "../live-coach/components/VoiceSettings";
import live from "../live-coach/live.module.css";
import { formatValue, REASON_TEXT, STATUS_WORD, TEMPO_LABEL, VIEW_LABEL } from "../live-coach/lib/wording";
import { KeyPositionsCard } from "./components/KeyPositionsCard";
import { WhipCard } from "./components/WhipCard";
import { BusyBar, CameraLost, PermissionNote, StartProblem, Starting } from "./components/StartStatus";
import { downloadReport } from "./lib/report";
import { sessionRecord } from "./lib/persistence";
import { MakePlanButton } from "../plan/MakePlanButton";
import { isNativeApp } from "../../platform/native";
import { GuidedSessionController, TEST_THROWS, TEST_VIEWS, type SessionSnapshot, type TestThrow } from "./lib/controller";
import { playerWords, SESSION_PLACEMENT, SESSION_PLACEMENT_AUTO, SESSION_VIEW_LABEL, SESSION_VIEW_NAME, VIEW_FROM, type SessionView } from "./lib/wording";
import s from "./session.module.css";

/** Route: /session — the hands-free Guided Session (issue #47): test throws → drills → retest. */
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
      .then((st) => controller.setDefaults(st.defaultStyle, st.defaultHandedness))
      .catch(() => undefined);
    return () => controller.dispose();
  }, [controller]);
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    controller.attach(videoRef.current, canvasRef.current);
  });

  const cameraOn = ["starting", "setup", "throwing", "analysing", "talking", "drill"].includes(snap.stage);
  const title = snap.stage !== "results" ? "Throw test" : snap.results?.after ? "Before and after" : "Your throw";

  return (
    <div className={`${live.page} ${live.session}`}>
      <h1 className={s.title}>{title}</h1>

      {snap.stage === "intro" && <Intro snap={snap} controller={controller} />}
      {snap.stage === "error" && snap.error && <StartProblem error={snap.error} onRetry={() => void controller.start()} />}
      {snap.stage === "starting" && <Starting step={snap.startStep} />}
      {snap.cameraLost && <CameraLost onRestart={() => void controller.restartCamera()} />}

      {cameraOn && snap.stage !== "starting" && <Steps snap={snap} />}

      <div className={cameraOn ? live.stageWrap : live.hidden}>
        <div className={live.stage} style={{ aspectRatio: `${snap.videoAspect}`, width: `min(100%, calc(58vh * ${snap.videoAspect}))` }}>
          <video ref={videoRef} className={`${live.video} ${snap.mirrored ? live.mirror : ""}`} muted playsInline autoPlay aria-label="Live camera preview" />
          <canvas ref={canvasRef} className={live.canvas} aria-hidden />
          <div className={`${live.edge} ${live[`edge_${snap.edge}`] ?? ""}`} aria-hidden />
          {snap.stage === "drill" && snap.drillHud && !snap.drillHud.personVisible && <div className={live.lostTag}>Step back into the picture</div>}
          {snap.paused && <div className={live.pausedLayer}>{snap.paused === "hidden" ? "Paused (app in background)" : "Paused"}</div>}
        </div>
      </div>

      {cameraOn && snap.stage !== "starting" && <Running snap={snap} controller={controller} />}
      {snap.stage === "results" && snap.results && <Results snap={snap} controller={controller} onAgain={onAgain} />}
    </div>
  );
}

function PlayerPicker({ snap, onPick }: { snap: SessionSnapshot; onPick: (style: SessionSnapshot["style"], hand: SessionSnapshot["handedness"]) => void }) {
  return (
    <>
      <div className={s.pickRow}>
        <span>Style</span>
        {(["backhand", "forehand"] as const).map((st) => (
          <Button key={st} size="small" aria-pressed={snap.style === st} onClick={() => onPick(st, snap.handedness)}>
            {st === "backhand" ? "Backhand" : "Forehand"}
          </Button>
        ))}
      </div>
      <div className={s.pickRow}>
        <span>Throwing hand</span>
        {(["right", "left"] as const).map((h) => (
          <Button key={h} size="small" aria-pressed={snap.handedness === h} onClick={() => onPick(snap.style, h)}>
            {h === "right" ? "Right" : "Left"}
          </Button>
        ))}
      </div>
    </>
  );
}

/** What the coach works out by itself, and what the person set. */
function autoLine(snap: SessionSnapshot): string {
  const player = snap.playerSource === "auto", view = snap.viewSource === "auto";
  if (player && view) return "Hand, style and camera angle are worked out from you automatically.";
  if (player) return "Hand and style are worked out from your throws; the camera angle is as you set it.";
  if (view) return "The camera angle is worked out from how you stand; hand and style are as you set them.";
  return "Hand, style and camera angle are as you set them.";
}

/**
 * Before the test: what happens in one line, how to set up, what the camera is for, and one Start.
 * Everything else (hand / style / view, camera and voice, hands-free control, testing tools) is
 * behind one tap.
 */
function Intro({ snap, controller }: { snap: SessionSnapshot; controller: GuidedSessionController }) {
  const allAuto = snap.playerSource === "auto" && snap.viewSource === "auto";
  return (
    <>
      <p className={s.lead}>
        {TEST_THROWS * TEST_VIEWS.length} throws ({TEST_THROWS} from the side, {TEST_THROWS} from behind), then two drills and the same throws again.
        About 10 minutes, hands-free: just listen.
      </p>
      <Card>
        <h2>Set up</h2>
        <p style={{ marginBottom: 0 }}>
          {snap.viewSource === "auto" ? SESSION_PLACEMENT_AUTO : SESSION_PLACEMENT[snap.view]} Throw into a net or away from the phone.
        </p>
      </Card>
      {snap.sourceName ? (
        <p className="muted">Testing: the session will play “{snap.sourceName}” instead of using the camera.</p>
      ) : (
        <PermissionNote microphone={snap.control.voiceCommands} />
      )}
      {!snap.speechSupported && <Notice tone="warning">This browser can&apos;t speak, so you&apos;ll need to read the screen.</Notice>}
      <Button variant="primary" className={`${live.bigButton} ${s.fullWidth}`} onClick={() => void controller.start()}>
        Start
      </Button>

      <details className={s.more}>
        <summary>Settings and testing tools</summary>
        <div className={s.moreBody}>
          <section>
            <h2>You</h2>
            <p>{autoLine(snap)}</p>
            <p className="muted">
              {allAuto ? "Pick any of these to set it yourself. Until then, the highlighted ones are only the coach's starting guess." : "The coach uses what you picked here."}
            </p>
            <PlayerPicker snap={snap} onPick={(st, h) => controller.setPlayer(st, h)} />
            <div className={s.pickRow}>
              <span>Start the test throws</span>
              {(["side", "rear"] as const).map((v: SessionView) => (
                <Button key={v} size="small" aria-pressed={snap.view === v} onClick={() => controller.setView(v)}>
                  {SESSION_VIEW_LABEL[v]}
                </Button>
              ))}
            </div>
            {!allAuto && (
              <Button
                size="small"
                onClick={() => {
                  controller.setAutoPlayer(true);
                  controller.setAutoView(true);
                }}
              >
                Work them all out for me again
              </Button>
            )}
          </section>
          <section>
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
          </section>
          <HandsFree snap={snap} controller={controller} />
          <TestingTools snap={snap} controller={controller} />
        </div>
      </details>
    </>
  );
}

/** Hands-free control: the raise-hand gesture and (opt-in) spoken commands. */
function HandsFree({ snap, controller }: { snap: SessionSnapshot; controller: GuidedSessionController }) {
  const c = snap.control;
  return (
    <section>
      <h2>Hands-free control</h2>
      <label className={live.check}>
        <input type="checkbox" checked={c.gesture} onChange={(e) => controller.setControl({ gesture: e.target.checked })} />
        Raise a hand above your head and hold it to move on (next drill, or skip what the coach is saying)
      </label>
      <label className={live.check}>
        <input type="checkbox" checked={c.voiceCommands} disabled={!c.speechSupported} onChange={(e) => controller.setControl({ voiceCommands: e.target.checked })} />
        Spoken commands: “next”, “repeat”, “pause”, “carry on”, “finish”, “you missed it”, and “forehand” / “left hand” to correct the coach
      </label>
      {c.speechSupported ? (
        <p className="muted" style={{ marginBottom: 0 }}>
          {isNativeApp()
            ? "Spoken commands use your phone's speech recognition. Many phones do this on the device; some send the microphone audio to Google to turn it into text. "
            : "Spoken commands use your browser's speech recognition. In Chrome and Edge, that sends the microphone audio to Google or Microsoft to turn it into text (Safari may send it to Apple). "}
          The camera picture never leaves this device. Earbuds work best: the coach's voice from a speaker can be mistaken for you.
        </p>
      ) : (
        <p className="muted" style={{ marginBottom: 0 }}>
          This browser has no speech recognition, so spoken commands aren't available. The raise-hand signal works everywhere.
        </p>
      )}
    </section>
  );
}

const scoredCount = (ts: TestThrow[]) => ts.filter((t) => t.measured.score.score !== null).length;

/** The session's steps, with where we are. */
function Steps({ snap }: { snap: SessionSnapshot }) {
  const plan = snap.plan;
  const inBefore = snap.set === "before" && !plan;
  // The retest repeats the views the test throws scored; until then, assume both.
  const retestViews = snap.set === "after" ? snap.legs.after.length : snap.legs.before.length;
  const items: { label: string; state: "done" | "now" | "todo" | "skipped" }[] = [
    { label: `Test throws ${scoredCount(snap.before)}/${TEST_THROWS * snap.legs.before.length}`, state: inBefore ? "now" : "done" },
    ...(plan?.drills ?? [{ name: "Drills", status: "todo" as const }]).map((d) => ({ label: d.name, state: d.status })),
    { label: `Retest ${scoredCount(snap.after)}/${TEST_THROWS * retestViews}`, state: snap.set === "after" ? "now" : "todo" },
  ];
  return (
    <ol className={s.steps} aria-label="Session steps">
      {items.map((it, i) => (
        <li key={i} className={s[`step_${it.state}`]}>
          {it.label}
        </li>
      ))}
    </ol>
  );
}

function Running({ snap, controller }: { snap: SessionSnapshot; controller: GuidedSessionController }) {
  const set = snap.set === "before" ? snap.before : snap.after;
  const drill = snap.plan?.drills[snap.drillIndex];
  const inDrill = !!drill && drill.status === "now";
  const hud = snap.drillHud;
  return (
    <>
      {snap.stage === "setup" && snap.setup && (
        <Card className={live.setupBox}>
          {inDrill && (
            <p style={{ margin: 0 }}>
              <strong>{drill.name}</strong> · {VIEW_LABEL[drill.view]} · {snap.setup.framing}
            </p>
          )}
          <p className={live.setupIssue} aria-live="polite">
            {snap.setup.text}
          </p>
          <div className={live.progress} aria-label="Setup progress">
            <div style={{ width: `${Math.round(snap.setup.progress * 100)}%` }} />
          </div>
          {snap.orientation === "side" && (
            <>
              <p style={{ marginBottom: 0 }}>
                <strong>Where is the target?</strong> As you stand facing the phone, the target is on your…
                {snap.targetSideSource === "auto" && <span className="muted"> (detected)</span>}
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
            {snap.stage === "analysing"
              ? "Scoring that throw…"
              : `${snap.set === "after" ? "Retest" : "Test"} · ${SESSION_VIEW_NAME[snap.view]} view, throw ${scoredCount(set.filter((t) => t.view === snap.view)) + 1} of ${TEST_THROWS}: whenever you're ready`}
          </p>
          {snap.stage === "analysing" && <BusyBar label="Scoring that throw" />}
          <ThrowChips throws={set} />
        </Card>
      )}
      {snap.stage === "talking" && <p className={live.setupIssue}>{snap.caption}</p>}
      {snap.plan && snap.set === "before" && (snap.choosingDrill || snap.plan.drills.some((d) => d.status === "todo")) && (
        <Card>
          {snap.plan.focus[0] && <p className="muted" style={{ marginTop: 0 }}>Working on: {snap.plan.focus[0].title}</p>}
          <p style={{ marginTop: 0 }}>{snap.choosingDrill ? "Which drill first? Say it, or tap one:" : "Drills"}</p>
          <div className={live.actions}>
            {snap.plan.drills.map((d, i) => (
              <Button key={d.id} size="small" variant={snap.choosingDrill && i === 0 ? "primary" : "default"} disabled={d.status === "now" || snap.paused !== null} onClick={() => controller.goToDrill(i)}>
                {i + 1}. {d.name}
                {d.status === "done" ? " (again)" : d.status === "now" ? " (now)" : ""}
              </Button>
            ))}
          </div>
        </Card>
      )}
      {snap.stage === "drill" && drill && hud && (
        <Card>
          <p style={{ margin: 0 }}>
            <strong>{drill.name}</strong>
            {hud.tempo ? ` · ${TEMPO_LABEL[hud.tempo]}` : ""}
          </p>
          <p className={s.repCount} aria-live="polite">
            {hud.count}
            <small>/{hud.target}</small>
          </p>
          {hud.stepCue && <p className={live.setupIssue}>{hud.stepCue}</p>}
          <ul className={live.checkRows}>
            {hud.checks.map((c) => (
              <li key={c.id}>
                <span>{c.label}</span>
                <span>
                  {STATUS_WORD[c.status]} {c.value !== null ? formatValue(c.value, c.unit) : c.reason ? `— ${REASON_TEXT[c.reason]}` : ""}
                  {c.afterRep ? " (last rep)" : ""}
                </span>
              </li>
            ))}
          </ul>
          {/* The coach only says "Go.": what to do stays on screen. */}
          <p className="muted" style={{ marginBottom: 0 }}>
            {getDrill(drill.id)?.live?.views[drill.viewIndex]?.instructions}
          </p>
        </Card>
      )}
      {snap.caption && snap.stage !== "talking" && <p className="muted">{snap.caption}</p>}
      {snap.control.voiceCommands && (
        <p className="muted" aria-live="polite">
          {snap.control.micBlocked
            ? "Spoken commands are off: the microphone is blocked for this site. Allow it next to the web address, or raise a hand instead."
            : `Listening for commands${snap.control.heard ? ` · heard: “${snap.control.heard}”` : ""}`}
        </p>
      )}
      {/* One main action (Pause / Resume); the rest are plain buttons. */}
      <div className={live.controls}>
        {snap.paused === "user" ? (
          <Button variant="primary" onClick={() => controller.resume()} disabled={snap.cameraLost}>
            Resume
          </Button>
        ) : (
          <Button variant="primary" onClick={() => controller.pause()}>
            Pause
          </Button>
        )}
        {snap.stage === "throwing" && <Button onClick={() => controller.scoreLastSeconds()}>It missed my throw: score the last 3 seconds</Button>}
        {inDrill && (snap.stage === "drill" || snap.stage === "setup" || snap.stage === "talking") && <Button onClick={() => controller.nextDrill()}>Next drill</Button>}
        {snap.set === "before" && snap.plan && <Button onClick={() => controller.finishNow()}>Skip to the retest</Button>}
        {(snap.set === "after" || !snap.plan) && <Button onClick={() => controller.finishNow()}>Finish</Button>}
        <Button onClick={() => controller.setVoicePrefs({ muted: !snap.prefs.voice.muted })}>{snap.prefs.voice.muted ? "Unmute" : "Mute"}</Button>
      </div>
      <details>
        <summary>
          Throwing: {playerWords(snap.style, snap.handedness)} ({snap.playerSource === "auto" ? (snap.guess?.confidence === "high" ? "worked out from your throws" : "not sure yet") : "your choice"})
        </summary>
        <PlayerPicker snap={snap} onPick={(st, h) => controller.setPlayer(st, h)} />
        {snap.playerSource === "user" && (
          <Button size="small" onClick={() => controller.setAutoPlayer(true)}>
            Work it out from my throws instead
          </Button>
        )}
        {snap.guess && snap.guess.doubts.length > 0 && <p className="muted">{snap.guess.doubts.join(" ")}</p>}
      </details>
      <p className={live.meta}>Keep this screen in front: the coach pauses when you switch away.</p>
      <details onToggle={(e) => controller.setDiagnostics((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>Testing tools</summary>
        <p className={live.meta}>
          {snap.cameraFps ? `Camera ${Math.round(snap.cameraFps)} fps` : "Camera –"}
          {snap.liveFps !== null ? ` · live tracking ${Math.round(snap.liveFps)} poses/s` : ""}
          {snap.sourceName ? ` · playing “${snap.sourceName}” instead of the camera` : ""}
        </p>
        {snap.stage === "throwing" && snap.diag && <DiagStrip diag={snap.diag} />}
        <Button size="small" onClick={() => downloadReport(controller.report())}>
          Download session report
        </Button>
      </details>
    </>
  );
}

/** Live wrist speed against the throw trigger's line, and the peak of the last 3 seconds. */
function DiagStrip({ diag }: { diag: NonNullable<SessionSnapshot["diag"]> }) {
  const max = Math.max(diag.threshold * 2.5, diag.peak ?? 0);
  const pct = (v: number | null) => `${Math.min(100, ((v ?? 0) / max) * 100)}%`;
  return (
    <div className={s.diag}>
      <p style={{ margin: 0 }}>
        Wrist speed: <strong>{diag.speed === null ? "–" : diag.speed.toFixed(1)}</strong> · last 3 s peak{" "}
        <strong>{diag.peak === null ? "–" : diag.peak.toFixed(1)}</strong> · a throw needs {diag.threshold} body heights/s
      </p>
      <div className={s.meter} aria-hidden>
        <div className={s.meterPeak} style={{ width: pct(diag.peak) }} />
        <div className={s.meterNow} style={{ width: pct(diag.speed) }} />
        <div className={s.meterLine} style={{ left: pct(diag.threshold) }} />
      </div>
    </div>
  );
}

/** Testing aid: run the session on a recorded clip instead of the camera. */
function TestingTools({ snap, controller }: { snap: SessionSnapshot; controller: GuidedSessionController }) {
  return (
    <section>
      <h2>Testing tools</h2>
      <p>
        Use a recorded clip instead of the camera, to try the session or compare changes on the same throws. Use a normal-speed clip filmed like the
        test throws (whole body, side-on or from behind). It loops, so one throw can be scored several times.
      </p>
      <div className={live.actions}>
        <label className={live.field}>
          Video file
          <input type="file" accept="video/*" onChange={(e) => controller.setSourceFile(e.target.files?.[0] ?? null)} />
        </label>
        {snap.sourceName && (
          <Button size="small" onClick={() => controller.setSourceFile(null)}>
            Use the camera again
          </Button>
        )}
      </div>
      {snap.sourceName && <p className="muted">The session will play “{snap.sourceName}” instead of using the camera.</p>}
    </section>
  );
}

function ThrowChips({ throws }: { throws: TestThrow[] }) {
  if (throws.length === 0) return null;
  return (
    <ul className={s.chips}>
      {throws.map((t) => (
        <li key={t.attempt} className={t.measured.score.score === null ? s.chipMissed : undefined}>
          {t.measured.score.score ?? "Not scored"}
          <small>{SESSION_VIEW_NAME[t.view]}</small>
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

function Results({ snap, controller, onAgain }: { snap: SessionSnapshot; controller: GuidedSessionController; onAgain: () => void }) {
  const r = snap.results!;
  const b = r.before.score, a = r.after?.score ?? null;
  const views = TEST_VIEWS.filter((v) => r.before.views[v] || r.after?.views[v]);
  return (
    <>
      <Card>
        {r.after ? (
          <div className={s.beforeAfter}>
            <div>
              <p className={s.scoreLabel}>Before</p>
              <p className={s.score}>{b.score ?? "–"}</p>
            </div>
            <div aria-hidden className={s.arrow}>
              →
            </div>
            <div>
              <p className={s.scoreLabel}>After</p>
              <p className={s.score}>{a?.score ?? "–"}</p>
            </div>
          </div>
        ) : (
          <>
            <p className={s.scoreLabel}>Your score</p>
            <p className={s.score}>{b.score ?? "–"}</p>
          </>
        )}
        {r.change && (
          <p style={{ marginTop: "var(--space-3)" }}>
            <strong>
              {r.change.delta > 0 ? "+" : ""}
              {r.change.delta} points.
            </strong>{" "}
            {r.change.clear ? "That's more than your throws usually vary." : "That's within your normal throw-to-throw wobble, so it may be noise."}
          </p>
        )}
        {views.length > 0 && (
          <table className={s.viewTable} aria-label="Score from each side">
            <thead>
              <tr>
                <th>
                  <span className={s.srOnly}>View</span>
                </th>
                <th>{r.after ? "Before" : "Score"}</th>
                {r.after && <th>After</th>}
              </tr>
            </thead>
            <tbody>
              {views.map((v) => (
                <tr key={v}>
                  <th scope="row">{SESSION_VIEW_NAME[v]}</th>
                  <ViewCell score={r.before.views[v]?.score ?? null} throws={snap.before.filter((t) => t.view === v)} />
                  {r.after && <ViewCell score={r.after.views[v]?.score ?? null} throws={snap.after.filter((t) => t.view === v)} change={r.viewChanges[v]} />}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted" style={{ marginBottom: 0 }}>
          Out of 100, from all your throws. Side and Back are your middle throw from each side. The scoring is still being tuned, so compare it with
          your own throws, not with other players.
        </p>
      </Card>

      <KeyPositionsCard throws={snap.before} aspect={snap.videoAspect} drillIds={snap.plan?.drills.map((d) => d.id)} />

      <WhipCard throws={snap.before} />

      {/* The one main action here; going again is the quiet alternative. */}
      <div className={s.resultActions}>
        <MakePlanButton getSession={() => sessionRecord(snap, new Date().toISOString(), controller.sessionId)} className={`${live.bigButton} ${s.fullWidth}`} />
        <Button onClick={onAgain} className={s.fullWidth}>
          Do the test again
        </Button>
        <p className="muted" style={{ margin: 0 }}>
          {snap.saved === "saved" ? "Saved to Progress on this device." : snap.saved === "failed" ? "Couldn’t save this session on this device." : ""}
        </p>
      </div>

      {r.items.length > 0 && (
        <Card>
          <h2>What changed</h2>
          <div className={s.tableWrap}>
            <table className={live.summaryTable}>
              <thead>
                <tr>
                  <th>What</th>
                  <th>Before</th>
                  <th>After</th>
                </tr>
              </thead>
              <tbody>
                {r.items.map((x) => (
                  <tr key={x.key}>
                    <td>
                      {x.label}
                      {(x.view === "side" || x.view === "rear") && (
                        <>
                          <br />
                          <small className="muted">{VIEW_FROM[x.view]}</small>
                        </>
                      )}
                    </td>
                    <td>{pointsWord(x.before)}</td>
                    <td className={x.delta > 0.2 ? s.target : x.delta < -0.2 ? s.fault : undefined}>{pointsWord(x.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card>
        <h2>What to work on</h2>
        {r.before.focus.length === 0 ? (
          <p style={{ marginBottom: 0 }}>Nothing stood out across your test throws.</p>
        ) : (
          <ol className={live.list}>
            {r.before.focus.map((f) => (
              <li key={f.ruleId}>
                <strong>{f.title}</strong>{" "}
                <span className="muted">
                  (seen in {f.seenIn} of {f.throws} test throws{f.view === "side" || f.view === "rear" ? ` ${VIEW_FROM[f.view]}` : ""})
                </span>
                <br />
                {f.explanation}
              </li>
            ))}
          </ol>
        )}
        {snap.plan && snap.plan.drills.length > 0 && (
          <>
            <h3>Drills</h3>
            <ul className={live.list}>
              {snap.plan.drills.map((d) => (
                <li key={d.id}>
                  <Link to={`/drills/${d.id}`}>{d.name}</Link> — {d.status === "done" ? `done, ${d.reps} reps` : d.status === "skipped" ? "skipped" : "not reached"}
                  {getDrill(d.id)?.live && (
                    <>
                      {" · "}
                      <Link to={`/live/${d.id}`}>Practise it again with Live Coach</Link>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card>
        <details>
          <summary>
            Scored as a <strong>{playerWords(snap.style, snap.handedness)}</strong>
            {snap.playerSource === "auto" ? " (worked out from your throws)" : ""}. Wrong? Fix it and every throw is re-scored.
          </summary>
          <PlayerPicker snap={snap} onPick={(st, h) => controller.setPlayer(st, h)} />
        </details>
      </Card>

      <ThrowTable title="Test throws, one by one" throws={snap.before} />
      {snap.after.length > 0 && <ThrowTable title="Retest throws, one by one" throws={snap.after} />}

      <details className={s.more}>
        <summary>Testing tools</summary>
        <div className={s.moreBody}>
          <p className="muted" style={{ margin: 0 }}>
            The session report is a file for tuning the coach: what it heard and said, when it saw throws, and each throw&apos;s skeleton and score. No
            camera pictures. Nothing is sent anywhere unless you send the file yourself.
          </p>
          <Button onClick={() => downloadReport(controller.report())}>Download session report</Button>
        </div>
      </details>
    </>
  );
}

/** One view's score in the Side / Back breakdown, with its throws' scores (and the change, after). */
function ViewCell({ score, throws, change }: { score: number | null; throws: TestThrow[]; change?: { delta: number; clear: boolean } | undefined }) {
  return (
    <td>
      <strong className={s.viewScore}>{score ?? "–"}</strong>
      {change && (
        <span className={change.clear ? (change.delta > 0 ? s.target : s.fault) : "muted"}>
          {" "}
          ({change.delta > 0 ? "+" : ""}
          {change.delta})
        </span>
      )}
      {throws.length > 0 && (
        <>
          <br />
          <small className="muted">{throws.map((t) => t.measured.score.score ?? "–").join(" · ")}</small>
        </>
      )}
    </td>
  );
}

function pointsWord(p: number): string {
  if (p >= 0.85) return "● On target";
  if (p >= 0.4) return "◐ Close";
  return "○ Off target";
}

function ThrowTable({ title, throws }: { title: string; throws: TestThrow[] }) {
  const scored = throws.filter((t) => t.measured.score.score !== null);
  const rows = new Map<string, { label: string; phase: string }>();
  for (const t of scored) for (const i of t.measured.score.items) if (!rows.has(i.key)) rows.set(i.key, { label: i.label, phase: IDEAL_PHASE_LABELS[i.phase] });
  if (rows.size === 0) return null;
  return (
    <Card>
      <details>
        <summary>
          <strong>{title}</strong>
        </summary>
        <div className={s.tableWrap}>
          <table className={live.summaryTable}>
            <thead>
              <tr>
                <th>What</th>
                {scored.map((t) => (
                  <th key={t.attempt}>
                    {SESSION_VIEW_NAME[t.view]} {scored.filter((x) => x.view === t.view).indexOf(t) + 1}
                  </th>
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
                    const it = t.measured.score.items.find((x) => x.key === key);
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
      </details>
    </Card>
  );
}
