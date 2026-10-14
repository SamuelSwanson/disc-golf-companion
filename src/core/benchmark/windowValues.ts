/**
 * WINDOW (multi-frame) measurement values on labelled throws, against the ideal-positions bands.
 * This is how the provisional numbers in src/core/measurements/idealRanges.ts get tuned: label pro /
 * own throws, then look at where their values actually fall (median and spread per camera view).
 *
 * Every confirmed label is given to the detectors as a hand mark (so the windows are anchored on the
 * TRUE moments); moments that weren't labelled are filled in by the automatic detectors, as in the
 * app. Values rated "insufficient" are left out; low-quality values are counted separately.
 * Pure: used by `npm run benchmark -- --windows` and the Labels & Accuracy page.
 */
import { detectEventsRealTime } from "../events/detect";
import { KEY_LABEL_EVENTS, MANUAL_DETECTOR_VERSION, type DetectedEvent } from "../events/types";
import { MEASUREMENT_CATALOG, type MeasurementId } from "../measurements/catalog";
import { computeMeasurementsWithOptions } from "../measurements/compute";
import { idealFor, type IdealRange } from "../measurements/idealRanges";
import { bandShort, formatReportValue, isProvisionalTarget, summarizeValues, type ValueSummary } from "../measurements/idealWords";
import type { Measurement } from "../measurements/types";
import type { CameraView, ThrowStyle } from "../pose/types";
import { effectiveCaptureFps, toRealTimeFrames } from "../timing";
import type { ReferenceThrowInput } from "./index";

/** The window (multi-frame) measurements reported, in throw order. */
export const WINDOW_MEASUREMENT_IDS = [
  "plant-foot-slide-early",
  "plant-foot-turn-early",
  "plant-knee-give-early",
  "hip-shoulder-separation-lag",
  "shoulder-arm-angle-pull-median",
  "shoulder-arm-angle-pull-in-range",
  "arm-torso-angle-pull-median",
  "elbow-ahead-share-pull",
  "head-sway-throw",
  "follow-through-sway",
] as const satisfies readonly MeasurementId[];

/** The labelled moments as hand marks (real-world time). */
export function labelsAsManualEvents(t: ReferenceThrowInput): DetectedEvent[] {
  const fps = effectiveCaptureFps(t.playbackFps, t.captureFps);
  const out: DetectedEvent[] = [];
  for (const type of KEY_LABEL_EVENTS) {
    const frame = t.labels[type];
    if (frame === undefined) continue;
    out.push({
      type,
      status: "manual",
      frame,
      timeMs: (frame * 1000) / fps,
      uncertaintyMs: 500 / fps,
      confidence: "high",
      note: "Confirmed label (window-value report).",
      detectorVersion: MANUAL_DETECTOR_VERSION,
    });
  }
  return out;
}

/** All window measurements of one labelled throw (anchored on its confirmed labels). */
export function windowMeasurementsOnReference(t: ReferenceThrowInput): Measurement[] {
  const aspect = t.aspect ?? undefined;
  const events = detectEventsRealTime(t.frames, t.setup, t.playbackFps, t.captureFps, { aspect, manualEvents: labelsAsManualEvents(t) });
  const fps = effectiveCaptureFps(t.playbackFps, t.captureFps);
  const frames = toRealTimeFrames(t.frames, t.playbackFps, t.captureFps);
  const ids = new Set<string>(WINDOW_MEASUREMENT_IDS);
  return computeMeasurementsWithOptions(frames, t.setup, fps, events, { aspect }).filter((m) => ids.has(m.id));
}

export interface WindowValueRow {
  id: MeasurementId;
  label: string;
  view: CameraView;
  style: ThrowStyle;
  unit: string;
  /** The ideal range for this style (undefined when no range judges it for this style). */
  range: IdealRange | undefined;
  /** Throws where the measurement was attempted in this view. */
  attempted: number;
  /** Usable values (quality above "insufficient"). */
  usable: number;
  /** …of which rated "low". */
  lowQuality: number;
  summary: ValueSummary | null;
}

/** One row per window measurement × camera view × style that has at least one attempt. */
export function windowValueTable(throws: readonly ReferenceThrowInput[]): WindowValueRow[] {
  type Acc = { attempted: number; values: number[]; low: number };
  const acc = new Map<string, Acc>();
  const key = (id: string, view: CameraView, style: ThrowStyle) => `${id}|${view}|${style}`;
  for (const t of throws) {
    for (const m of windowMeasurementsOnReference(t)) {
      const k = key(m.id, t.setup.view, t.setup.style);
      const a = acc.get(k) ?? { attempted: 0, values: [], low: 0 };
      a.attempted++;
      if (m.quality !== "insufficient" && m.value !== null && Number.isFinite(m.value)) {
        a.values.push(m.value);
        if (m.quality === "low") a.low++;
      }
      acc.set(k, a);
    }
  }
  const rows: WindowValueRow[] = [];
  const views = [...new Set(throws.map((t) => t.setup.view))].sort();
  const styles = [...new Set(throws.map((t) => t.setup.style))].sort();
  for (const id of WINDOW_MEASUREMENT_IDS)
    for (const view of views)
      for (const style of styles) {
        const a = acc.get(key(id, view, style));
        if (!a) continue;
        const range = idealFor(id, style);
        rows.push({
          id,
          label: MEASUREMENT_CATALOG[id].label,
          view,
          style,
          unit: MEASUREMENT_CATALOG[id].unit,
          range,
          attempted: a.attempted,
          usable: a.values.length,
          lowQuality: a.low,
          summary: summarizeValues(a.values, range),
        });
      }
  return rows;
}

/** Plain-text table for the command line. */
export function formatWindowValueTable(rows: readonly WindowValueRow[]): string {
  const head = ["Measurement", "View", "Style", "Usable", "Low q", "Median", "Middle half", "Lowest–highest", "Target", "Watch", "On / near / out", "Target source"];
  const body = rows.map((r) => {
    const s = r.summary;
    const v = (x: number) => formatReportValue(x, r.unit);
    return [
      r.id,
      r.view,
      r.style,
      `${r.usable}/${r.attempted}`,
      String(r.lowQuality),
      s ? v(s.median) : "—",
      s ? `${v(s.p25)} to ${v(s.p75)}` : "—",
      s ? `${v(s.min)} to ${v(s.max)}` : "—",
      r.range ? bandShort(r.range.target, r.unit) : "no range",
      r.range ? bandShort(r.range.watch, r.unit) : "—",
      s && r.range ? `${s.counts.target} / ${s.counts.watch} / ${s.counts.fault}` : "—",
      r.range ? (isProvisionalTarget(r.range) ? "provisional" : "owner (edges provisional)") : "—",
    ];
  });
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((b) => (b[i] as string).length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i] as number)).join("  ");
  return [line(head), widths.map((w) => "-".repeat(w)).join("  "), ...body.map(line)].join("\n");
}
