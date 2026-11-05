import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, useParams } from "react-router";
import { getDrill } from "../../content/drills";
import type { Drill } from "../../content/schema";
import { getSettings } from "../../data/repositories/settings";
import { Button, Card, Notice } from "../../ui/components";
import { IntroPanel } from "./components/IntroPanel";
import { SummaryView } from "./components/SummaryView";
import { VoiceSettings } from "./components/VoiceSettings";
import { LiveSessionController, type Snapshot } from "./lib/controller";
import { sessionStyle } from "./lib/sessionStyle";
import { formatValue, FREE_REPS_TEXT, REASON_TEXT, SAFETY_LINE, STATUS_WORD, TEMPO_HELP, TEMPO_LABEL, VIEW_LABEL } from "./lib/wording";
import { FRAMING_TEXT, TEMPOS, viewFraming, type Tempo } from "../../core/live";
import s from "./live.module.css";

/** Route: /live/:id — one Live Coach session for a drill with a `live` script. */
export default function LiveSessionPage() {
  const { id = "" } = useParams();
  const drill = getDrill(id);
  const [run, setRun] = useState(0);
  if (!drill?.live) {
    return (
      <div className={s.page}>
        <Link to="/live" className={s.back}>
          ← Live Coach
        </Link>
        <h1>No live script for this drill</h1>
        <Notice tone="warning">There is no Live Coach script for “{id}”.</Notice>
      </div>
    );
  }
  // A new key gives a fresh session (camera, counters) for "Go again".
  return <Session key={`${drill.id}-${run}`} drill={drill} onAgain={() => setRun((r) => r + 1)} />;
}

function Session({ drill, onAgain }: { drill: Drill; onAgain: () => void }) {
  // One controller per mounted session. activate()/dispose() pair up, so React StrictMode's
  // mount → unmount → mount in development leaves a working controller.
  const [controller] = useState(() => new LiveSessionController(drill));
  useEffect(() => {
    controller.activate();
    getSettings()
      .then((st) => controller.setPlayer(sessionStyle(drill.styles, st.defaultStyle), st.defaultHandedness))
      .catch(() => undefined);
    return () => controller.dispose();
  }, [controller, drill.styles]);

  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    controller?.attach(videoRef.current, canvasRef.current);
  });

  const live = drill.live!;
  const view = live.views[snap.viewIndex]!;
  const cameraOn = snap.stage === "starting" || snap.stage === "setup" || snap.stage === "brief" || snap.stage === "reps" || snap.stage === "moving";

  const fullscreen = () => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void el.requestFullscreen?.().catch(() => undefined);
  };

  if (snap.stage === "summary" && snap.summary) return <SummaryView summary={snap.summary} saved={snap.saved} onAgain={onAgain} />;

  const voiceSettings = (
    <VoiceSettings
      voice={snap.prefs.voice}
      model={snap.prefs.model}
      speechSupported={snap.speechSupported}
      onVoice={(p) => controller.setVoicePrefs(p)}
      onModel={(m) => void controller.setModelPref(m)}
    />
  );

  return (
    <div className={`${s.page} ${s.session}`} ref={rootRef}>
      <Link to={`/drills/${drill.id}`} className={s.back}>
        ← {drill.name}
      </Link>

      {snap.stage === "intro" && (
        <IntroPanel drill={drill} speechSupported={snap.speechSupported} freeReps={snap.freeReps} onStart={() => void controller.start()}>
          <Card>
            <h2>Camera &amp; voice</h2>
            <div className={s.actions} style={{ marginBottom: "var(--space-3)" }}>
              <span>Camera: {snap.prefs.facing === "user" ? "front (selfie)" : "back"}</span>
              <Button size="small" onClick={() => void controller.switchCamera()}>
                Use the {snap.prefs.facing === "user" ? "back" : "front"} camera
              </Button>
            </div>
            {voiceSettings}
          </Card>
          {live.sequence && <FreeRepsSwitch on={snap.freeReps} onChange={(on) => controller.setFreeReps(on)} />}
          {live.sequence && !snap.freeReps && <TempoPicker tempo={snap.tempo} onTempo={(t) => controller.setTempo(t)} />}
        </IntroPanel>
      )}

      {snap.stage === "error" && snap.error && <ErrorPanel code={snap.error.code} message={snap.error.message} onRetry={() => void controller.start()} />}

      <div className={cameraOn ? s.stageWrap : s.hidden}>
        <div className={s.stage} style={{ aspectRatio: `${snap.videoAspect}`, width: `min(100%, calc(72vh * ${snap.videoAspect}))` }}>
          <video ref={videoRef} className={`${s.video} ${snap.mirrored ? s.mirror : ""}`} muted playsInline autoPlay aria-label="Live camera preview" />
          <canvas ref={canvasRef} className={s.canvas} aria-hidden />
          <Hud snap={snap} />
        </div>
      </div>

      {cameraOn && (
        <>
          {snap.stage === "starting" && <p className={s.setupIssue}>Starting the camera and loading the pose model…</p>}
          {snap.stage === "setup" && snap.setup && (
            <Card className={s.setupBox}>
              <h2>
                Camera setup — {VIEW_LABEL[view.view]} (view {snap.viewIndex + 1} of {live.views.length})
              </h2>
              <p style={{ margin: 0 }}>
                <strong>Framing: {FRAMING_TEXT[viewFraming(view)].show}.</strong> {FRAMING_TEXT[viewFraming(view)].say}
              </p>
              <p className={s.setupIssue} aria-live="polite">
                {snap.setup.text}
              </p>
              <div className={s.progress} aria-label="Setup progress">
                <div style={{ width: `${Math.round(snap.setup.progress * 100)}%` }} />
              </div>
              <p>{view.placement}</p>
              {view.needsTarget && (
                <>
                  <p style={{ marginBottom: 0 }}>
                    <strong>Where is the target?</strong> As you stand facing the phone, the target is on your…
                    {snap.targetSideSource === "auto" && <span className="muted"> (detected from your stance)</span>}
                  </p>
                  <div className={s.targetButtons}>
                    {(["left", "right"] as const).map((side) => (
                      <Button key={side} aria-pressed={snap.targetSide === side} onClick={() => controller.setTargetSide(side)}>
                        {side === "left" ? "← my left" : "my right →"}
                      </Button>
                    ))}
                  </div>
                </>
              )}
              <p className="muted" style={{ marginBottom: 0 }}>
                {SAFETY_LINE}
              </p>
            </Card>
          )}
          {(snap.stage === "brief" || snap.stage === "moving") && <p className={s.setupIssue}>{snap.caption}</p>}
          {snap.stage === "reps" && snap.hud && (
            <Card>
              <ul className={s.checkRows}>
                {snap.hud.checks.map((c) => (
                  <li key={c.id}>
                    <span>{c.label}</span>
                    <span>
                      {STATUS_WORD[c.status]} {c.value !== null ? formatValue(c.value, c.unit) : c.reason ? `— ${REASON_TEXT[c.reason]}` : ""}
                      {c.afterRep ? " (last rep)" : ""}
                    </span>
                  </li>
                ))}
              </ul>
              {/* Read out before the reps; kept on screen as a reminder. */}
              <p className="muted" style={{ marginBottom: 0 }}>
                {view.instructions}
              </p>
            </Card>
          )}
          <div className={s.controls}>
            {snap.paused ? (
              <Button variant="primary" onClick={() => controller.resume()}>
                Resume
              </Button>
            ) : (
              <Button onClick={() => controller.pause()}>Pause</Button>
            )}
            <Button onClick={() => controller.skipView()}>{snap.stage === "brief" ? "Start now" : snap.viewIndex + 1 < live.views.length ? "Next view" : "Skip to summary"}</Button>
            <Button onClick={() => controller.finishNow()}>Finish</Button>
            {snap.cameraCount !== 1 && <Button onClick={() => void controller.switchCamera()}>Switch camera</Button>}
            <Button onClick={() => controller.setVoicePrefs({ muted: !snap.prefs.voice.muted })}>{snap.prefs.voice.muted ? "Unmute" : "Mute"}</Button>
            <Button aria-pressed={snap.prefs.overlay === "minimal"} onClick={() => controller.setOverlayPref(snap.prefs.overlay === "minimal" ? "standard" : "minimal")}>
              {snap.prefs.overlay === "minimal" ? "Show count & cue" : "Minimal screen"}
            </Button>
            <Button onClick={fullscreen}>Full screen</Button>
          </div>
          {live.sequence && snap.stage !== "starting" && <FreeRepsSwitch on={snap.freeReps} onChange={(on) => controller.setFreeReps(on)} />}
          {live.sequence && snap.stage !== "starting" && !snap.freeReps && <TempoPicker tempo={snap.tempo} onTempo={(t) => controller.setTempo(t)} />}
          {snap.notices.map((n) => (
            <Notice key={n}>{n}</Notice>
          ))}
          <details>
            <summary>Voice &amp; model settings</summary>
            {voiceSettings}
          </details>
          <p className={s.meta}>
            {snap.model ? `Pose model: ${snap.model} (${snap.backend})` : ""}
            {snap.fps !== null ? ` · ${Math.round(snap.fps)} frames/s` : ""}
            {snap.speechDelayMs !== null ? ` · voice delay ${snap.speechDelayMs} ms` : ""} · Keep the screen on and this tab in front; the coach pauses when you switch away.
          </p>
        </>
      )}
    </div>
  );
}

/**
 * On-video HUD. The person must stay visible: status is a coloured glow around the screen edge,
 * and the rep count + current cue share one slim translucent bar on whichever edge (top or
 * bottom) has more free space around the body. "Minimal" hides the bar (glow + angle arc only).
 */
function Hud({ snap }: { snap: Snapshot }) {
  const L = snap.layout;
  const minimal = snap.prefs.overlay === "minimal";
  const seq = snap.hud?.sequence ?? null;
  const cue = snap.caption || (snap.stage === "setup" ? (snap.setup?.text ?? "") : "");
  const edgeClass = s[`edge_${snap.edge}`] ?? "";
  const flash = snap.flashKind ? (snap.flashKind === "good" ? s.flashGood : s.flashFix) : "";
  const vars = (o: Record<string, string | number>) => o as React.CSSProperties;
  const barStyle = L
    ? { [L.side]: 0, height: L.bar.h, ...vars({ "--count-px": `${L.countPx}px`, "--cue-px": `${L.cuePx}px`, "--cue-lines": L.cueLines }) }
    : { top: 0 };
  return (
    <>
      <div className={`${s.edge} ${edgeClass} ${flash}`} style={L ? vars({ "--edge-px": `${L.borderPx}px` }) : undefined} aria-hidden />
      {!minimal && (snap.hud || cue) && (
        <div className={s.bar} style={barStyle} data-side={L?.side ?? "top"}>
          {snap.hud && (
            <div className={s.barCount} aria-live="polite" aria-label={`Rep ${snap.hud.count} of ${snap.hud.target}`}>
              {snap.hud.count}
              <small>/{snap.hud.target}</small>
            </div>
          )}
          {seq && seq.stepIndex >= 0 && (
            <div className={s.barSteps} aria-label={`Step ${seq.stepIndex + 1} of ${seq.total}`}>
              {Array.from({ length: seq.total }, (_, i) => (
                <span key={i} className={i < seq.stepIndex ? s.stepDone : i === seq.stepIndex ? s.stepNow : ""} />
              ))}
            </div>
          )}
          <div className={s.barCue}>{cue}</div>
        </div>
      )}
      {snap.hud && !snap.hud.personVisible && <div className={s.lostTag}>Step back into the picture</div>}
      {snap.paused && <div className={s.pausedLayer}>{snap.paused === "hidden" ? "Paused (app in background)" : "Paused"}</div>}
    </>
  );
}

/** Coached-sequence drills: switch the step calls off ("Free reps"). Remembered per drill. */
function FreeRepsSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Card>
      <label className={s.switchRow}>
        <input type="checkbox" role="switch" checked={on} aria-checked={on} onChange={(e) => onChange(e.target.checked)} />
        <span>
          <strong>{FREE_REPS_TEXT.label}</strong>
          <br />
          <span className="muted">{on ? FREE_REPS_TEXT.on : FREE_REPS_TEXT.off}</span>
        </span>
      </label>
    </Card>
  );
}

function TempoPicker({ tempo, onTempo }: { tempo: Tempo; onTempo: (t: Tempo) => void }) {
  return (
    <Card>
      <h2>Tempo</h2>
      <div className={s.targetButtons} style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        {TEMPOS.map((t) => (
          <Button key={t} aria-pressed={tempo === t} onClick={() => onTempo(t)}>
            {TEMPO_LABEL[t]}
          </Button>
        ))}
      </div>
      <p className="muted" style={{ marginBottom: 0 }}>
        {TEMPO_HELP[tempo]}
      </p>
    </Card>
  );
}

const ERROR_TEXT: Record<string, { title: string; help: string }> = {
  denied: {
    title: "Camera permission was blocked",
    help: "Allow the camera for this site (tap the camera or lock icon next to the address, or check the browser's site settings), then try again.",
  },
  "no-camera": { title: "No camera found", help: "This device doesn't seem to have a camera the browser can use." },
  "in-use": { title: "The camera is busy", help: "Another app or tab may be using it. Close it and try again." },
  insecure: { title: "The camera needs a secure page", help: "Open the app from its https:// address." },
  unsupported: { title: "This browser can't use the camera", help: "Try a current version of Chrome, Safari, Edge or Firefox." },
  model: { title: "The pose model didn't load", help: "Check the internet connection for the first load, then try again." },
  failed: { title: "The camera didn't start", help: "Try again, or reload the page." },
};

function ErrorPanel({ code, message, onRetry }: { code: string; message: string; onRetry: () => void }) {
  const t = ERROR_TEXT[code] ?? ERROR_TEXT.failed!;
  return (
    <Notice tone="error">
      <strong>{t.title}</strong>
      <p>{t.help}</p>
      <p className="muted" style={{ fontSize: "0.85rem" }}>
        Details: {message}
      </p>
      <Button variant="primary" onClick={onRetry}>
        Try again
      </Button>
    </Notice>
  );
}
