import { useMemo } from "react";
import { THROW_EVENT_LABELS, type DetectedEvent } from "../../../core/events/types";
import type { Measurement } from "../../../core/measurements/types";
import { STATUS_COLOR, STATUS_GLYPH, STATUS_TEXT } from "../lib/events";
import { formatMs } from "../lib/frameMath";
import { tempoLayout } from "../lib/tempo";
import { EVENT_SHORT } from "./Timeline";
import s from "./va.module.css";

const LANE_PX = 22;
const SPAN_LANE_PX = 20;

/**
 * At-a-glance throw sequence: one bar from the first to the last marked event, a tick per event
 * placed by time (shape/glyph by status), and the plant → release span highlighted. Span
 * measurements (catalog `span: true`, e.g. the reach-back hold) are drawn as labelled shaded spans
 * in a row under the bar.
 */
export function TempoBar({
  events,
  onJump,
  measurements,
  fps,
}: {
  events: DetectedEvent[];
  onJump: (frame: number) => void;
  measurements?: Measurement[];
  fps?: number | null;
}) {
  const layout = useMemo(() => tempoLayout(events, { measurements, fps }), [events, measurements, fps]);
  if (!layout) {
    return <p className={s.small}>Mark at least one event to see the throw's tempo.</p>;
  }
  const lanes = Math.max(1, ...layout.ticks.map((t) => t.lane + 1));
  return (
    <figure className={s.tempo} aria-label="Throw tempo">
      <div className={s.tempoTrack} style={{ paddingTop: lanes * LANE_PX + 6 }}>
        <div className={s.tempoBar}>
          {layout.plantToRelease && (
            <div
              className={s.tempoSpan}
              style={{ left: `${layout.plantToRelease.leftPct}%`, width: `${layout.plantToRelease.widthPct}%` }}
              aria-hidden
            />
          )}
        </div>
        {layout.ticks.map((t) => (
          <button
            key={t.type}
            type="button"
            className={s.tempoTick}
            data-status={t.status}
            style={{ left: `${t.pct}%`, color: STATUS_COLOR[t.status] }}
            onClick={() => onJump(t.frame)}
            aria-label={`${THROW_EVENT_LABELS[t.type]} at ${formatMs(t.timeMs)} (${STATUS_TEXT[t.status]}) — go to frame ${t.frame}`}
            title={`${THROW_EVENT_LABELS[t.type]} — ${formatMs(t.timeMs)} (${STATUS_TEXT[t.status]})`}
          >
            <span className={s.tempoLabel} style={{ bottom: `calc(100% + ${t.lane * LANE_PX}px)` }}>
              {EVENT_SHORT[t.type]}
            </span>
          </button>
        ))}
      </div>
      {layout.spans.length > 0 && (
        <div className={s.spanRow} style={{ height: Math.max(...layout.spans.map((p) => p.lane + 1)) * SPAN_LANE_PX, margin: "0 14px" }}>
          {layout.spans.map((p) => (
            <button
              key={p.id}
              type="button"
              className={s.spanBox}
              data-span={p.id}
              style={{ left: `${p.leftPct}%`, width: `${p.widthPct}%`, top: p.lane * SPAN_LANE_PX }}
              onClick={() => onJump(p.start)}
              aria-label={`${p.title} — go to frame ${p.start}`}
              title={p.title}
            >
              <span className={s.spanText}>{p.label}</span>
            </button>
          ))}
        </div>
      )}
      <figcaption className={s.tempoCaption}>
        {layout.plantToRelease ? (
          <strong>
            Plant → release: {Math.round(layout.plantToRelease.ms)} ms
          </strong>
        ) : (
          <span>Mark plant-foot contact and release to see the plant → release time.</span>
        )}
        <span className={s.hint}>Whole marked sequence: {Math.round(layout.spanMs)} ms</span>
      </figcaption>
      <ul className={s.tempoKey} aria-label="Tempo bar key">
        {layout.ticks.map((t) => (
          <li key={t.type}>
            <span className={s.mono} style={{ color: STATUS_COLOR[t.status] }}>
              {EVENT_SHORT[t.type]}
            </span>{" "}
            {THROW_EVENT_LABELS[t.type]}{" "}
            <span className={s.hint}>
              ({STATUS_GLYPH[t.status]} {STATUS_TEXT[t.status]}, +{Math.round(t.timeMs - layout.startMs)} ms)
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
