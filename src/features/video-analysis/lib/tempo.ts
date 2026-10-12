/** Layout for the tempo bar: one bar from the first to the last marked event, ticks positioned by time. */
import type { DetectedEvent, EventStatus, ThrowEventType } from "../../../core/events/types";
import type { Measurement } from "../../../core/measurements/types";
import { spanItems, tempoSpans, type PlacedSpan } from "./spans";

export interface TempoTick {
  type: ThrowEventType;
  status: EventStatus;
  frame: number;
  timeMs: number;
  /** 0–100, position along the bar. */
  pct: number;
  /** Label row (0 = nearest the bar) so close-together labels don't overlap. */
  lane: number;
}

export interface TempoLayout {
  startMs: number;
  endMs: number;
  spanMs: number;
  ticks: TempoTick[];
  /** Highlighted plant → release segment, when both are marked (in either order). */
  plantToRelease: { ms: number; leftPct: number; widthPct: number } | null;
  /** Span measurements (catalog `span: true`, e.g. the reach-back hold), placed on the bar. Needs measurements and fps. */
  spans: PlacedSpan[];
}

/**
 * Pure layout. Uses only events that have a frame and a time and aren't "not detected".
 * With a single event (zero span) every tick sits at 50 %. Returns null when nothing is marked.
 */
export function tempoLayout(
  events: readonly DetectedEvent[],
  opts: { minGapPct?: number; maxLanes?: number; measurements?: readonly Measurement[]; fps?: number | null } = {},
): TempoLayout | null {
  const minGap = opts.minGapPct ?? 9;
  const maxLanes = Math.max(1, opts.maxLanes ?? 3);
  const marked = events
    .filter((e) => e.status !== "not-detected" && e.frame != null && e.timeMs != null && Number.isFinite(e.timeMs))
    .map((e) => ({ type: e.type, status: e.status, frame: e.frame!, timeMs: e.timeMs! }))
    .sort((a, b) => a.timeMs - b.timeMs || a.frame - b.frame);
  if (marked.length === 0) return null;

  const startMs = marked[0]!.timeMs;
  const endMs = marked[marked.length - 1]!.timeMs;
  const spanMs = endMs - startMs;
  const pctOf = (ms: number) => (spanMs > 0 ? ((ms - startMs) / spanMs) * 100 : 50);

  // Greedy lane assignment: the first lane whose last label is far enough to the left.
  const laneEnd: number[] = [];
  const ticks: TempoTick[] = marked.map((m) => {
    const pct = pctOf(m.timeMs);
    let lane = laneEnd.findIndex((last) => pct - last >= minGap);
    if (lane === -1) lane = laneEnd.length < maxLanes ? laneEnd.length : laneEnd.indexOf(Math.min(...laneEnd));
    laneEnd[lane] = pct;
    return { ...m, pct, lane };
  });

  const plant = ticks.find((t) => t.type === "plant-foot-contact");
  const release = ticks.find((t) => t.type === "release");
  const plantToRelease =
    plant && release
      ? {
          ms: release.timeMs - plant.timeMs,
          leftPct: Math.min(plant.pct, release.pct),
          widthPct: Math.abs(release.pct - plant.pct),
        }
      : null;

  // Frames → ms on the same clock as the events (fps, offset taken from the first marked event).
  let spans: PlacedSpan[] = [];
  const fps = opts.fps;
  if (opts.measurements && fps && fps > 0) {
    const first = ticks[0]!;
    const offset = first.timeMs - (first.frame * 1000) / fps;
    spans = tempoSpans(spanItems(opts.measurements, fps), startMs, endMs, (f) => offset + (f * 1000) / fps);
  }

  return { startMs, endMs, spanMs, ticks, plantToRelease, spans };
}
