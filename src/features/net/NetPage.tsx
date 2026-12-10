import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { aimCell, initialNetState, netStep, summaryOf, type NetEvent, type NetMode, type NetState } from "./lib/netFlow";
import { cellCenter, cellName, discInsights, driftWords, pairByTime } from "../../core/net";
import { listThrows } from "../../data/repositories/throws";
import { learnFromTap, startDiscWatch } from "./lib/autoDisc";
import type { DiscProfile } from "../../core/net";
import { openCamera, stopStream, cameraErrorFrom, type CameraError } from "../../video/liveCamera";
import { DEFAULT_VOICE, Voice } from "../live-coach/lib/voice";
import { Button, Notice } from "../../ui/components";
import s from "./net.module.css";

/** A hit only counts within this distance of the target (picture heights); a miss can be a fair way off. */
const AUTO_RADIUS = 0.6;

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
  { mode: "target", label: "One target", hint: "Tap two opposite corners of a 1 ft square. Then tap your disc once so the camera learns it." },
  { mode: "game", label: "Game", hint: "Tap two opposite corners of a 3 ft square (9 cells). The coach calls a cell: hit it." },
];

/**
 * Route: /net — net accuracy (issues #63, #64). Phone behind the thrower, facing a practice net.
 * Camera only; nothing is saved or uploaded. The camera spots where each throw lands; tapping the picture is the fallback.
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

  // Automatic by default: the camera finds where each throw landed. Turn it off to tap the spot yourself.
  const [auto, setAuto] = useState(true);
  /** What the disc looks like (its colour), learned from one tap; the camera follows only that. */
  const [disc, setDisc] = useState<DiscProfile | null>(null);
  /** Where the camera sees the disc right now, drawn as a ring so you can tell it is watching. */
  const [seen, setSeen] = useState<{ x: number; y: number } | null>(null);
  function onTap(ev: React.PointerEvent<HTMLDivElement>) {
    if (auto && state.zone) {
      // The camera scores the throws. This one tap teaches it what the disc looks like.
      if (!disc && videoRef.current) {
        const r = ev.currentTarget.getBoundingClientRect();
        const p = learnFromTap(videoRef.current, (ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height);
        if (p) {
          setDisc(p);
          say("Got it. Throw.");
        }
      }
      return;
    }
    const r = ev.currentTarget.getBoundingClientRect();
    send({ kind: "tap", point: { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height }, aspect, atMs: Date.now() });
  }

  // The camera follows the learned disc and records each throw when it hits the net (stops or bounces).
  const haveZone = !!state.zone;
  const zx = state.zone?.center.x;
  const zy = state.zone?.center.y;
  useEffect(() => {
    const v = videoRef.current;
    if (!auto || camera !== "on" || !haveZone || !disc || !v) {
      setSeen(null);
      return;
    }
    const near = zx !== undefined && zy !== undefined ? { x: zx, y: zy, radius: AUTO_RADIUS } : undefined;
    const watcher = startDiscWatch(v, disc, (hit) => send({ kind: "tap", point: { x: hit.x, y: hit.y }, aspect, atMs: Date.now() }), { aspect, near, onSeen: setSeen });
    return () => watcher.stop();
  }, [auto, camera, haveZone, disc, aspect, zx, zy]);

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
          <div className={s.tapLayer} onPointerDown={onTap} role="application" aria-label={auto && state.zone ? "Camera view; throws are spotted automatically" : "Tap the picture to set the target or mark where the disc hit"}>
            {state.corners.map((c, i) => (
              <span key={i} className={s.corner} style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }} />
            ))}
            {state.zone && <ZoneOverlay state={state} aspect={aspect} />}
            {auto && disc && seen && <span className={s.seen} style={{ left: `${seen.x * 100}%`, top: `${seen.y * 100}%` }} />}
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
          ) : auto && !disc ? (
            <p className={s.big}>Hold your disc up in the picture and tap it, so the camera learns what it looks like.</p>
          ) : over ? (
            <p className={s.big}>
              Game over: {state.game!.hits} of {state.game!.rounds} hit, {state.game!.points} points, best streak {state.game!.bestStreak}.
            </p>
          ) : state.mode === "game" ? (
            <p className={s.big}>
              Hit the <strong>{cell && state.zone ? cellName(state.zone, cell.col, cell.row) : ""}</strong> cell. Throw {state.game!.played + 1} of {state.game!.rounds}.
            </p>
          ) : (
            <p className={s.big}>{last ? (last.hit.hit ? "Hit." : "Missed.") : auto ? "Ready. Throw." : "Throw, then tap where it hit."}</p>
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

          <div className={s.actions}>
            {state.zone && <Button onClick={() => send({ kind: "retarget" })}>Move the target</Button>}
            {state.zone && state.mode === "target" && state.throws.length > 0 && <Button onClick={() => send({ kind: "undo" })}>Undo last</Button>}
            {state.zone && (over || state.mode === "target") && state.throws.length > 0 && <Button onClick={() => send({ kind: "again" })}>{over ? "Play again" : "Clear throws"}</Button>}
            {summary.throws >= 1 && <Button onClick={() => void matchDisc()}>Match with TechDisc numbers</Button>}
            {state.zone && auto && disc && <Button onClick={() => setDisc(null)}>Pick the disc again</Button>}
            {state.zone && (
              <Button aria-pressed={auto} onClick={() => setAuto(!auto)} title="On: the camera spots each throw. Off: you tap where it hit.">
                {auto ? "Camera spots throws" : "Tapping throws"}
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
