import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { aimCell, initialNetState, netStep, summaryOf, type NetEvent, type NetMode, type NetState } from "./lib/netFlow";
import { cellCenter, cellName, discInsights, driftWords, pairByTime } from "../../core/net";
import { listThrows } from "../../data/repositories/throws";
import type { ImpactSuggestion } from "../../core/net";
import { startAutoHit, type AutoHit } from "./lib/autoHit";
import { openCamera, stopStream, cameraErrorFrom, type CameraError } from "../../video/liveCamera";
import { DEFAULT_VOICE, Voice } from "../live-coach/lib/voice";
import { Button, Notice } from "../../ui/components";
import s from "./net.module.css";

interface NetBox {
  state: NetState;
  /** The line to speak for the latest event; `n` counts events so an equal line is spoken again. */
  say: string | null;
  n: number;
}

function netBox(cur: NetBox, e: NetEvent): NetBox {
  const step = netStep(cur.state, e);
  return { state: step.state, say: step.say, n: cur.n + 1 };
}

const MODES: { mode: NetMode; label: string; hint: string }[] = [
  { mode: "target", label: "One target", hint: "Tap the corners of a 1 ft square, then tap where each throw hit." },
  { mode: "game", label: "Game", hint: "Tap the corners of a 3 ft square (9 cells). The coach calls a cell: hit it." },
];

/**
 * Route: /net — net accuracy (issues #63, #64). Phone behind the thrower, facing a practice net.
 * Camera only; nothing is saved or uploaded. The hit point is a tap on the picture for now.
 */
export default function NetPage() {
  const voiceRef = useRef<Voice | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [camera, setCamera] = useState<"off" | "starting" | "on">("off");
  const [problem, setProblem] = useState<CameraError | null>(null);
  const [aspect, setAspect] = useState(16 / 9);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  const [box, send] = useReducer(netBox, { state: initialNetState(), say: null, n: 0 });
  const state = box.state;

  const say = useCallback((t: string) => {
    voiceRef.current ??= new Voice();
    voiceRef.current.speak(t, { ...DEFAULT_VOICE, muted: mutedRef.current });
  }, []);

  // Speak the line each event produced.
  useEffect(() => {
    if (box.say) say(box.say);
  }, [box.n, box.say, say]);

  useEffect(
    () => () => {
      stopStream(streamRef.current);
      voiceRef.current?.cancel();
    },
    [],
  );

  async function start() {
    voiceRef.current ??= new Voice();
    voiceRef.current.unlock();
    setCamera("starting");
    setProblem(null);
    try {
      const stream = await openCamera("environment");
      streamRef.current = stream;
      const v = videoRef.current;
      if (v) {
        v.srcObject = stream;
        await v.play().catch(() => undefined);
        if (v.videoWidth && v.videoHeight) setAspect(v.videoWidth / v.videoHeight);
      }
      setCamera("on");
      say("Tap two opposite corners of the target.");
    } catch (e) {
      setProblem(cameraErrorFrom(e));
      setCamera("off");
    }
  }

  function onTap(ev: React.PointerEvent<HTMLDivElement>) {
    const r = ev.currentTarget.getBoundingClientRect();
    send({ kind: "tap", point: { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height }, aspect, atMs: Date.now() });
  }

  // Experimental: suggest the hit from the camera picture; the person accepts it or taps the real spot.
  const [auto, setAuto] = useState(false);
  const [suggestion, setSuggestion] = useState<ImpactSuggestion | null>(null);
  const autoRef = useRef<AutoHit | null>(null);
  const haveZone = !!state.zone;
  useEffect(() => {
    const v = videoRef.current;
    if (!auto || camera !== "on" || !haveZone || !v) return;
    const watcher = startAutoHit(v, aspect, setSuggestion);
    autoRef.current = watcher;
    return () => {
      watcher.stop();
      autoRef.current = null;
    };
  }, [auto, camera, haveZone, aspect]);
  function useSuggestion() {
    if (!suggestion) return;
    send({ kind: "tap", point: { x: suggestion.x, y: suggestion.y }, aspect, atMs: Date.now() });
    setSuggestion(null);
    autoRef.current?.clear();
  }

  const [discLines, setDiscLines] = useState<string[] | null>(null);
  async function matchDisc() {
    const discs = (await listThrows()).map((t) => ({ atMs: Date.parse(t.thrownAt), numbers: t.metrics }));
    const pairs = pairByTime(state.throws.map((t) => ({ atMs: t.atMs, hit: t.hit })), discs);
    const lines = discInsights(pairs).map((i) => i.text);
    setDiscLines(lines.length ? lines : [pairs.length ? `Matched ${pairs.length} throws, not enough yet to see a pattern (about 5 or more).` : "No TechDisc throws from this session found. Import them on the Throws page first."]);
  }

  const summary = summaryOf(state);
  const drift = driftWords(summary);
  const mode = MODES.find((m) => m.mode === state.mode)!;
  const cell = aimCell(state);
  const last = state.throws[state.throws.length - 1];
  const over = !!state.game && state.game.call === null;

  return (
    <div className={s.page}>
      <h1>Net accuracy</h1>
      <p className={s.lead}>Stand with the phone behind you, facing a practice net. Nothing is recorded or uploaded.</p>

      <div className={s.modes} role="group" aria-label="Mode">
        {MODES.map((m) => (
          <Button key={m.mode} aria-pressed={state.mode === m.mode} onClick={() => send({ kind: "mode", mode: m.mode })}>
            {m.label}
          </Button>
        ))}
      </div>

      <div className={s.stage} style={{ aspectRatio: String(aspect) }}>
        <video ref={videoRef} className={s.video} playsInline muted aria-label="Camera view of the net" />
        {camera === "on" && (
          <div className={s.tapLayer} onPointerDown={onTap} role="application" aria-label="Tap the picture to set the target or mark where the disc hit">
            {state.corners.map((c, i) => (
              <span key={i} className={s.corner} style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }} />
            ))}
            {state.zone && <ZoneOverlay state={state} aspect={aspect} />}
            {suggestion && <span className={s.suggest} style={{ left: `${suggestion.x * 100}%`, top: `${suggestion.y * 100}%` }} />}
            {state.throws.map((t, i) => (
              <span key={i} className={t.hit.hit ? s.dotHit : s.dotMiss} style={{ left: `${t.point.x * 100}%`, top: `${t.point.y * 100}%` }} />
            ))}
          </div>
        )}
        {camera !== "on" && (
          <div className={s.cover}>
            <Button variant="primary" onClick={start} disabled={camera === "starting"}>
              {camera === "starting" ? "Starting the camera…" : "Start the camera"}
            </Button>
          </div>
        )}
      </div>

      {problem && <Notice tone="error">{problem.message}</Notice>}

      {camera === "on" && (
        <section className={s.panel} aria-live="polite">
          {!state.zone ? (
            <p className={s.big}>{mode.hint}</p>
          ) : over ? (
            <p className={s.big}>
              Game over: {state.game!.hits} of {state.game!.rounds} hit, {state.game!.points} points, best streak {state.game!.bestStreak}.
            </p>
          ) : state.mode === "game" ? (
            <p className={s.big}>
              Hit the <strong>{cell && state.zone ? cellName(state.zone, cell.col, cell.row) : ""}</strong> cell. Throw {state.game!.played + 1} of {state.game!.rounds}.
            </p>
          ) : (
            <p className={s.big}>{last ? (last.hit.hit ? "Hit." : "Missed.") : "Throw, then tap where it hit."}</p>
          )}

          {summary.throws > 0 && (
            <p className={s.stats}>
              {summary.hits} of {summary.throws} hit
              {state.game ? ` · ${state.game.points} points · streak ${state.game.streak}` : ""}
            </p>
          )}
          {drift && <p className={s.drift}>{drift}</p>}

          {discLines && (
            <ul className={s.insights}>
              {discLines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          )}

          {suggestion && !over && (
            <p className={s.drift}>
              Hit spotted. <Button size="small" onClick={useSuggestion}>Use it</Button> <Button size="small" onClick={() => setSuggestion(null)}>Ignore</Button>
            </p>
          )}

          <div className={s.actions}>
            {state.zone && <Button onClick={() => send({ kind: "retarget" })}>Move the target</Button>}
            {state.zone && state.mode === "target" && state.throws.length > 0 && <Button onClick={() => send({ kind: "undo" })}>Undo last</Button>}
            {state.zone && (over || state.mode === "target") && state.throws.length > 0 && <Button onClick={() => send({ kind: "again" })}>{over ? "Play again" : "Clear throws"}</Button>}
            {summary.throws >= 1 && <Button onClick={() => void matchDisc()}>Match with TechDisc numbers</Button>}
            {state.zone && (
              <Button aria-pressed={auto} onClick={() => { setAuto(!auto); setSuggestion(null); }} title="Experimental: looks for the disc reaching the net">
                Auto-detect (beta)
              </Button>
            )}
            <Button aria-pressed={muted} onClick={() => { mutedRef.current = !muted; setMuted(!muted); }}>
              {muted ? "Voice off" : "Voice on"}
            </Button>
          </div>
        </section>
      )}

      <p className={s.note}>Distances are estimates from one flat picture. Keep the phone level, behind you and square to the net.</p>
    </div>
  );
}

/** The zone's outline and cell grid, with the called cell lit. */
function ZoneOverlay({ state, aspect }: { state: NetState; aspect: number }) {
  const z = state.zone!;
  const cell = aimCell(state);
  const wPct = ((z.cell * z.cols) / aspect) * 100;
  const hPct = z.cell * z.rows * 100;
  const cellW = (z.cell / aspect) * 100;
  const cellH = z.cell * 100;
  const cells = [];
  for (let row = 0; row < z.rows; row++) {
    for (let col = 0; col < z.cols; col++) {
      const c = cellCenter(z, col, row);
      const on = !!cell && cell.col === col && cell.row === row;
      cells.push(<span key={`${col}-${row}`} className={on ? s.cellOn : s.cell} style={{ left: `${c.x * 100 - cellW / 2}%`, top: `${c.y * 100 - cellH / 2}%`, width: `${cellW}%`, height: `${cellH}%` }} />);
    }
  }
  return (
    <>
      <div className={s.zone} style={{ left: `${z.center.x * 100 - wPct / 2}%`, top: `${z.center.y * 100 - hPct / 2}%`, width: `${wPct}%`, height: `${hPct}%` }} />
      {cells}
    </>
  );
}
