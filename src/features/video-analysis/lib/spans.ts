/**
 * Pure layout for SPAN measurements (catalog `span: true`, e.g. the reach-back hold or plant-foot
 * drift): which ones to draw and where, on the frame timeline and on the tempo bar. Generic: any
 * future measurement marked `span: true` in the catalog is drawn automatically.
 */
import { catalogEntry, isSpanMeasurement } from "../../../core/measurements/catalog";
import type { Measurement } from "../../../core/measurements/types";

export interface SpanItem {
  id: string;
  /** Short text drawn on the span. */
  label: string;
  /** Longer text for tooltips / screen readers. */
  title: string;
  /** Inclusive frame numbers. */
  start: number;
  end: number;
  /** Duration in ms (the measured value for "ms" measurements, else from the frames), or null without fps. */
  ms: number | null;
}

export interface PlacedSpan extends SpanItem {
  /** 0–100 along the track. */
  leftPct: number;
  widthPct: number;
  /** Row (0 = first) so overlapping spans don't cover each other. */
  lane: number;
}

/** Span measurements to draw, one per id, in start order. */
export function spanItems(measurements: readonly Measurement[], fps: number | null = null): SpanItem[] {
  const seen = new Set<string>();
  const out: SpanItem[] = [];
  for (const m of measurements) {
    if (seen.has(m.id) || !isSpanMeasurement(m) || !m.frameRange) continue;
    seen.add(m.id);
    const start = Math.min(m.frameRange[0], m.frameRange[1]);
    const end = Math.max(m.frameRange[0], m.frameRange[1]);
    const cat = catalogEntry(m.id);
    const ms = m.unit === "ms" && m.value !== null ? m.value : fps && fps > 0 ? ((end - start + 1) * 1000) / fps : null;
    const label = cat?.shortLabel ?? cat?.label ?? m.label;
    out.push({
      id: m.id,
      label: m.unit === "ms" && ms !== null ? `${label} ~${Math.round(ms)} ms` : label,
      title: `${cat?.label ?? m.label}: frames ${start}–${end}${ms !== null ? ` (about ${Math.round(ms)} ms)` : ""}`,
      start,
      end,
      ms,
    });
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));
}

/** Greedy lanes: a span goes in the first lane whose last span ended before it starts. */
function assignLanes<T extends { leftPct: number; widthPct: number }>(items: T[]): Array<T & { lane: number }> {
  const laneEnd: number[] = [];
  return items.map((it) => {
    let lane = laneEnd.findIndex((end) => it.leftPct >= end);
    if (lane === -1) lane = laneEnd.length;
    laneEnd[lane] = it.leftPct + it.widthPct;
    return { ...it, lane };
  });
}

/**
 * Timeline placement: frames are drawn as cells of 1/frameCount of the track (like the markers),
 * so a span covers from the left edge of its first frame to the right edge of its last.
 */
export function timelineSpans(items: readonly SpanItem[], frameCount: number): PlacedSpan[] {
  if (frameCount <= 0) return [];
  const placed = items
    .map((it) => {
      const a = Math.max(0, Math.min(frameCount, it.start));
      const z = Math.max(0, Math.min(frameCount, it.end + 1));
      return { ...it, leftPct: (a / frameCount) * 100, widthPct: ((z - a) / frameCount) * 100 };
    })
    .filter((p) => p.widthPct > 0);
  return assignLanes(placed);
}

/**
 * Tempo-bar placement: the bar runs from `startMs` to `endMs`; frames map to ms via
 * `msAtFrame`. Parts outside the bar are clipped; spans entirely outside it are dropped.
 */
export function tempoSpans(items: readonly SpanItem[], startMs: number, endMs: number, msAtFrame: (frame: number) => number): PlacedSpan[] {
  const span = endMs - startMs;
  if (!(span > 0)) return [];
  const pct = (ms: number) => Math.max(0, Math.min(100, ((ms - startMs) / span) * 100));
  const placed = items
    .map((it) => {
      const l = pct(msAtFrame(it.start)), r = pct(msAtFrame(it.end));
      return { ...it, leftPct: l, widthPct: r - l };
    })
    .filter((p) => p.widthPct > 0);
  return assignLanes(placed);
}
