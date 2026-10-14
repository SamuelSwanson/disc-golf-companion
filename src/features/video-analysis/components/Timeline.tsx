import { useMemo, type MouseEvent } from "react";
import { THROW_EVENT_LABELS, type DetectedEvent, type ThrowEventType } from "../../../core/events/types";
import type { Measurement } from "../../../core/measurements/types";
import type { PoseFrame } from "../../../core/pose/types";
import { STATUS_COLOR, STATUS_TEXT } from "../lib/events";
import { qualityRuns } from "../lib/poseFrames";
import { spanItems, timelineSpans } from "../lib/spans";
import s from "./va.module.css";

export const EVENT_SHORT: Record<ThrowEventType, string> = {
  "approach-start": "Ap",
  "plant-foot-contact": "Pl",
  "max-reach-back": "Rb",
  "brace-established": "Br",
  "pelvis-rotation-start": "Hf",
  "pelvis-rotation-peak": "Pp",
  "torso-rotation-start": "To",
  "arm-acceleration": "Ar",
  "power-pocket": "Pk",
  "elbow-extension": "El",
  release: "Re",
  "follow-through": "Ft",
};

/** Marker position as a % of the track, centred on the frame. */
export function framePercent(frame: number, frameCount: number): number {
  if (frameCount <= 0) return 0;
  return ((frame + 0.5) / frameCount) * 100;
}

const SPAN_LANE_PX = 18;

/**
 * Scrubber with event markers, a pose-quality strip and — when measurements are given — a row of
 * labelled shaded spans for span measurements (catalog `span: true`, e.g. the reach-back hold).
 */
export function Timeline({
  frameCount,
  frame,
  onSeek,
  events,
  frames,
  label = "Frame",
  measurements,
  fps = null,
}: {
  frameCount: number;
  frame: number;
  onSeek: (frame: number) => void;
  events: DetectedEvent[];
  frames: PoseFrame[];
  label?: string;
  measurements?: Measurement[];
  fps?: number | null;
}) {
  const runs = useMemo(() => (frames.length ? qualityRuns(frames, frameCount) : []), [frames, frameCount]);
  const spans = useMemo(() => (measurements ? timelineSpans(spanItems(measurements, fps), frameCount) : []), [measurements, fps, frameCount]);
  const markers = events.filter((e) => e.status !== "not-detected" && e.frame != null);

  const onTrackClick = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width <= 0) return;
    onSeek(Math.floor(((e.clientX - r.left) / r.width) * frameCount));
  };

  return (
    <div className={s.timeline}>
      {/* Mouse/touch shortcut; keyboard users use the range input and the marker buttons. */}
      <div className={s.track} onClick={onTrackClick}>
        <div className={s.qualityStrip} aria-hidden>
          {runs.map((r) => (
            <div
              key={r.start}
              className={`${s.qRun} ${s[`q-${r.level}`]}`}
              style={{ left: `${(r.start / frameCount) * 100}%`, width: `${((r.end - r.start) / frameCount) * 100}%` }}
            />
          ))}
        </div>
        <div className={s.playhead} style={{ left: `${framePercent(frame, frameCount)}%` }} aria-hidden />
        {markers.map((e) => (
          <button
            key={e.type}
            type="button"
            className={s.marker}
            data-status={e.status}
            data-active={e.frame === frame}
            style={{ left: `${framePercent(e.frame!, frameCount)}%`, color: STATUS_COLOR[e.status] }}
            aria-label={`Jump to ${THROW_EVENT_LABELS[e.type]} at frame ${e.frame} (${STATUS_TEXT[e.status]})`}
            title={`${THROW_EVENT_LABELS[e.type]} — frame ${e.frame} (${STATUS_TEXT[e.status]})`}
            onClick={(ev) => {
              ev.stopPropagation();
              onSeek(e.frame!);
            }}
          >
            <span>{EVENT_SHORT[e.type]}</span>
          </button>
        ))}
      </div>
      {spans.length > 0 && (
        <div className={s.spanRow} style={{ height: Math.max(...spans.map((p) => p.lane + 1)) * SPAN_LANE_PX }}>
          {spans.map((p) => (
            <button
              key={p.id}
              type="button"
              className={s.spanBox}
              data-span={p.id}
              style={{ left: `${p.leftPct}%`, width: `${p.widthPct}%`, top: p.lane * SPAN_LANE_PX }}
              onClick={() => onSeek(p.start)}
              aria-label={`${p.title} — jump to frame ${p.start}`}
              title={p.title}
            >
              <span className={s.spanText}>{p.label}</span>
            </button>
          ))}
        </div>
      )}
      <input
        className={s.range}
        type="range"
        min={0}
        max={Math.max(0, frameCount - 1)}
        step={1}
        value={frame}
        aria-label={`${label} scrubber`}
        aria-valuetext={`Frame ${frame} of ${Math.max(0, frameCount - 1)}`}
        onChange={(e) => onSeek(Number(e.target.value))}
      />
      <div className={s.timelineLegend}>
        <span>Markers: solid round = auto, square = manual, dashed = estimated</span>
        {spans.length > 0 && (
          <span>
            <span className={`${s.legendBox} ${s.spanLegend}`} aria-hidden />
            shaded = a measured span of frames
          </span>
        )}
        {runs.length > 0 && (
          <>
            <span>
              <span className={`${s.legendBox} ${s["q-good"]}`} aria-hidden />
              body tracked
            </span>
            <span>
              <span className={`${s.legendBox} ${s["q-partial"]}`} aria-hidden />
              partly tracked
            </span>
            <span>
              <span className={`${s.legendBox} ${s["q-missing"]}`} aria-hidden />
              no person found
            </span>
          </>
        )}
      </div>
    </div>
  );
}
