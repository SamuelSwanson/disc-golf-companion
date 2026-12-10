import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getDrill } from "../../content/drills";
import { getSettings } from "../../data/repositories/settings";
import { Button, Card, Notice } from "../../ui/components";
import { VoiceSettings } from "../live-coach/components/VoiceSettings";
import live from "../live-coach/live.module.css";
import { formatValue, REASON_TEXT, STATUS_WORD, TEMPO_LABEL, VIEW_LABEL } from "../live-coach/lib/wording";
import { PlayerPicker } from "./components/PlayerPicker";
import { Results } from "./components/Results";
import { BusyBar, CameraLost, PermissionNote, StartProblem, Starting } from "./components/StartStatus";
import { downloadReport } from "./lib/report";
import { isNativeApp } from "../../platform/native";
import { GuidedSessionController, TEST_THROWS, TEST_VIEWS, type SessionSnapshot, type TestThrow } from "./lib/controller";
import { playerWords, SESSION_PLACEMENT, SESSION_PLACEMENT_AUTO, SESSION_VIEW_LABEL, SESSION_VIEW_NAME, type SessionView } from "./lib/wording";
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
      <label className={live.check}>
        <input type="checkbox" checked={!snap.prefs.voice.muted} disabled={!snap.speechSupported} onChange={(e) => controller.setVoicePrefs({ muted: !e.target.checked })} />
        Coach voice (turn off to just read the screen)
      </label>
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
