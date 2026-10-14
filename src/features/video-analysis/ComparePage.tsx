import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { THROW_EVENT_LABELS, THROW_EVENT_TYPES, type ThrowEventType } from "../../core/events/types";
import type { Measurement } from "../../core/measurements/types";
import { listAnalyses } from "../../data/repositories/analyses";
import type { VideoAnalysisRecord } from "../../data/types";
import { Accordion, AccordionItem } from "../../ui/Accordion";
import { Button, Card, Notice, QualityBadge } from "../../ui/components";
import { captureFpsOf } from "../../data/dataset/dataset";
import { FpsSummary } from "./components/FpsSummary";
import { Player } from "./components/Player";
import { ShortcutHelp } from "./components/PlayerControls";
import { Timeline } from "./components/Timeline";
import s from "./components/va.module.css";
import { usePlayback, type PlaybackController } from "./hooks/usePlayback";
import { usePlayerShortcuts } from "./hooks/usePlayerShortcuts";
import { compareRows, compareWarnings, eventFrame, frameAtOffset, type CompareRow } from "./lib/compare";
import { completeEvents } from "./lib/events";
import { formatDate, formatValue, groupOf, setupSummary } from "./lib/format";
import { IdealBand } from "./components/IdealBand";
import { frameCountFor } from "./lib/frameMath";
import { poseFrameCount } from "./lib/poseFrames";

export default function ComparePage() {
  const [params, setParams] = useSearchParams();
  const [all, setAll] = useState<VideoAnalysisRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const idA = params.get("a") ?? "";
  const idB = params.get("b") ?? "";
  const selId = useId();

  useEffect(() => {
    let alive = true;
    listAnalyses()
      .then((items) => alive && setAll(items))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, []);

  const choose = (key: "a" | "b", value: string) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  };

  const recA = all?.find((r) => r.id === idA) ?? null;
  const recB = all?.find((r) => r.id === idB) ?? null;

  return (
    <div className={s.page}>
      <h1>Compare throws</h1>
      {error && <Notice tone="error">Couldn't load saved analyses: {error}</Notice>}
      {all && all.length < 2 && (
        <Notice>
          You need at least two saved analyses to compare. <Link to="/analyze">Analyse a throw</Link>.
        </Notice>
      )}
      {all && (
        <Card>
          <div className={s.formGrid}>
            {(["a", "b"] as const).map((key) => (
              <div className={s.field} key={key}>
                <label htmlFor={`${selId}-${key}`}>Throw {key.toUpperCase()}</label>
                <select id={`${selId}-${key}`} value={key === "a" ? idA : idB} onChange={(e) => choose(key, e.target.value)}>
                  <option value="">Choose a saved analysis…</option>
                  {all.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title || "Untitled"} — {formatDate(r.createdAt)} ({setupSummary(r.setup)})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          {((idA && all && !recA) || (idB && all && !recB)) && <Notice tone="warning">One of the selected analyses no longer exists.</Notice>}
        </Card>
      )}
      {recA && recB && <CompareView key={`${recA.id}|${recB.id}`} a={recA} b={recB} />}
    </div>
  );
}

function frameCountOf(r: VideoAnalysisRecord) {
  return Math.max(poseFrameCount(r.frames), frameCountFor(r.video.durationMs, r.fps), 1);
}

function CompareView({ a, b }: { a: VideoAnalysisRecord; b: VideoAnalysisRecord }) {
  const ctrlA = usePlayback({ fps: a.fps, frameCount: frameCountOf(a), hasVideo: false });
  const ctrlB = usePlayback({ fps: b.fps, frameCount: frameCountOf(b), hasVideo: false });
  const eventsA = useMemo(() => completeEvents(a.events), [a.events]);
  const eventsB = useMemo(() => completeEvents(b.events), [b.events]);
  const [alignEvent, setAlignEvent] = useState<ThrowEventType>("plant-foot-contact");
  const [offsetMs, setOffsetMs] = useState(0);
  const [synced, setSynced] = useState(false);
  const alignId = useId();

  const anchorA = eventFrame(eventsA, alignEvent);
  const anchorB = eventFrame(eventsB, alignEvent);
  const canAlign = anchorA != null && anchorB != null;
  // Offsets are in REAL-WORLD ms ("filmed at" rate), so slow-motion and normal clips line up.
  const capA = captureFpsOf(a), capB = captureFpsOf(b);
  // Shared step = the finer of the two (real-time) frame intervals.
  const stepMs = 1000 / Math.max(capA, capB);

  const { seek: seekA, pause: pauseA } = ctrlA;
  const { seek: seekB, pause: pauseB } = ctrlB;
  const applyOffset = useCallback(
    (ms: number) => {
      if (anchorA == null || anchorB == null) return;
      pauseA();
      pauseB();
      setOffsetMs(ms);
      seekA(frameAtOffset(anchorA, ms, capA));
      seekB(frameAtOffset(anchorB, ms, capB));
    },
    [anchorA, anchorB, capA, capB, seekA, seekB, pauseA, pauseB],
  );

  const syncStep = useCallback((d: number) => applyOffset(offsetMs + d * stepMs), [applyOffset, offsetMs, stepMs]);
  const toggleBoth = useCallback(() => {
    if (ctrlA.playing || ctrlB.playing) {
      ctrlA.pause();
      ctrlB.pause();
    } else {
      ctrlA.play();
      ctrlB.play();
    }
  }, [ctrlA, ctrlB]);
  usePlayerShortcuts(synced && canAlign, syncStep, toggleBoth);

  const warnings = compareWarnings(a.setup, b.setup, capA, capB);
  const rows = useMemo(() => compareRows(a.measurements, b.measurements, a.setup, b.setup), [a, b]);
  const timingRows = rows.filter((r) => groupOf((r.a ?? r.b)!) === "timing");
  const mainRows = rows.filter((r) => groupOf((r.a ?? r.b)!) !== "timing");

  return (
    <>
      {warnings.map((w) => (
        <Notice key={w.text} tone={w.tone}>
          {w.text}
        </Notice>
      ))}

      <Card>
        <div className={s.stack}>
          <h2>Synchronise</h2>
          <div className={s.row}>
            <div className={s.field}>
              <label htmlFor={alignId}>Align both throws at</label>
              <select id={alignId} value={alignEvent} onChange={(e) => setAlignEvent(e.target.value as ThrowEventType)}>
                {THROW_EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {THROW_EVENT_LABELS[t]}
                    {eventFrame(eventsA, t) == null || eventFrame(eventsB, t) == null ? " (not marked in both)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <Button
              variant="primary"
              disabled={!canAlign}
              onClick={() => {
                applyOffset(0);
                setSynced(true);
              }}
            >
              Align
            </Button>
          </div>
          {!canAlign && <p className={s.hint}>Mark “{THROW_EVENT_LABELS[alignEvent]}” in both analyses to align on it.</p>}
          {canAlign && (
            <>
              <label className={s.row}>
                <input type="checkbox" checked={synced} onChange={(e) => setSynced(e.target.checked)} />
                <span className={s.small}>Step together (keyboard shortcuts move both)</span>
              </label>
              <div className={s.controls} role="group" aria-label="Step both throws together">
                <Button disabled={!synced} onClick={() => syncStep(-10)} aria-label="Both back 10 steps">
                  −10
                </Button>
                <Button disabled={!synced} onClick={() => syncStep(-1)} aria-label="Both back 1 step">
                  −1
                </Button>
                <Button disabled={!synced} onClick={toggleBoth}>
                  {ctrlA.playing || ctrlB.playing ? "Pause both" : "Play both"}
                </Button>
                <Button disabled={!synced} onClick={() => syncStep(1)} aria-label="Both forward 1 step">
                  +1
                </Button>
                <Button disabled={!synced} onClick={() => syncStep(10)} aria-label="Both forward 10 steps">
                  +10
                </Button>
                <span className={s.readout}>
                  {offsetMs >= 0 ? "+" : "−"}
                  {Math.abs(Math.round(offsetMs))} ms from {THROW_EVENT_LABELS[alignEvent].toLowerCase()}
                </span>
              </div>
              <p className={s.hint}>One step = {stepMs.toFixed(1)} ms (one frame of the higher frame-rate clip).</p>
              {synced && <ShortcutHelp />}
            </>
          )}
        </div>
      </Card>

      <div className={s.compareGrid}>
        <CompareSide label="A" record={a} controller={ctrlA} events={eventsA} />
        <CompareSide label="B" record={b} controller={ctrlB} events={eventsB} />
      </div>

      <Card>
        <div className={s.stack}>
          <h2 style={{ margin: 0 }}>Comparison</h2>
          {rows.length === 0 ? (
            <p className={s.small}>Neither analysis has measurements yet.</p>
          ) : (
            <>
              {mainRows.length > 0 ? (
                <CompareTable rows={mainRows} a={a} b={b} label="Measurement" />
              ) : (
                <p className={s.small}>No posture measurements to compare.</p>
              )}
              {timingRows.length > 0 && (
                <Accordion>
                  <AccordionItem title={<strong>Advanced timing ({timingRows.length} intervals)</strong>}>
                    <CompareTable rows={timingRows} a={a} b={b} label="Interval" />
                  </AccordionItem>
                </Accordion>
              )}
            </>
          )}
          <p className={s.hint}>
            A difference smaller than the timing uncertainty (see the precision badges) or between low-quality values may just be noise. One
            throw each is not enough to judge a trend.
          </p>
        </div>
      </Card>
    </>
  );
}

function CompareTable({ rows, a, b, label }: { rows: CompareRow[]; a: VideoAnalysisRecord; b: VideoAnalysisRecord; label: string }) {
  return (
    <div className={s.tableWrap}>
      <table className={s.table}>
        <thead>
          <tr>
            <th scope="col">{label}</th>
            <th scope="col">A — {a.title || "Untitled"}</th>
            <th scope="col">B — {b.title || "Untitled"}</th>
            <th scope="col">Difference (B − A)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row" style={{ fontWeight: 500, color: "var(--text)" }}>
                {r.label}
              </th>
              <td>
                <Cell m={r.a} record={a} />
              </td>
              <td>
                <Cell m={r.b} record={b} />
              </td>
              <td>
                {r.diff != null ? (
                  <span className={s.mono}>
                    {r.diff >= 0 ? "+" : "−"}
                    {formatValue(Math.abs(r.diff), (r.a ?? r.b)!.unit, r.id, true)}
                  </span>
                ) : (
                  <span className={s.hint}>— {r.diffNote}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Cell({ m, record }: { m: Measurement | null; record: VideoAnalysisRecord }) {
  if (!m) return <span className={s.hint}>Not measured</span>;
  const usable = !(m.quality === "insufficient" || m.value == null);
  return (
    <div className={s.stack} style={{ gap: 2 }}>
      {m.quality === "insufficient" || m.value == null ? (
        <span className={s.hint}>Not enough data</span>
      ) : (
        <span className={s.mono}>{formatValue(m.value, m.unit, m.id)}</span>
      )}
      <IdealBand id={m.id} value={m.value} style={record.setup.style} usable={usable} />
      <span>
        <QualityBadge quality={m.quality} reasons={m.qualityReasons} />
      </span>
    </div>
  );
}

function CompareSide({
  label,
  record,
  controller,
  events,
}: {
  label: string;
  record: VideoAnalysisRecord;
  controller: PlaybackController;
  events: ReturnType<typeof completeEvents>;
}) {
  return (
    <Card>
      <div className={s.stack}>
        <div className={s.panelTitle}>
          <h2>
            {label}: <Link to={`/analyze/${encodeURIComponent(record.id)}`}>{record.title || "Untitled"}</Link>
          </h2>
        </div>
        <p className={s.hint}>
          {setupSummary(record.setup)} · <FpsSummary playbackFps={record.fps} captureFps={record.captureFps} />
        </p>
        <Player
          controller={controller}
          videoUrl={null}
          frames={record.frames}
          setup={record.setup}
          mediaWidth={record.video.width}
          mediaHeight={record.video.height}
          label={`Throw ${label}`}
          compact
        />
        <Timeline
          frameCount={controller.frameCount}
          frame={controller.frame}
          onSeek={controller.seek}
          events={events}
          frames={record.frames}
          measurements={record.measurements}
          fps={captureFpsOf(record)}
          label={`Throw ${label}`}
        />
      </div>
    </Card>
  );
}
