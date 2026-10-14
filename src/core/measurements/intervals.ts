/**
 * Interval timing between events (catalog interval-* ids).
 * value = end.timeMs − start.timeMs; uncertainty = √(u_start² + u_end²) (independent errors).
 */
import type { DetectedEvent, ThrowEventType } from "../events/types";
import { THROW_EVENT_LABELS } from "../events/types";
import type { CameraView } from "../pose/types";
import { MEASUREMENT_CATALOG, type MeasurementId } from "./catalog";
import type { Measurement } from "./types";
import { applyEventCap, fpsTimingCap, QualityTracker } from "./quality";

/**
 * `signed: true` = either order is a normal throw (e.g. hips can fire just before or just after
 * plant / full reach-back), so a negative value is a finding, not a marking mistake, and isn't
 * downgraded for being negative.
 */
export const INTERVAL_DEFINITIONS: ReadonlyArray<{ id: MeasurementId; from: ThrowEventType; to: ThrowEventType; signed?: boolean }> = [
  { id: "interval-plant-to-release", from: "plant-foot-contact", to: "release" },
  { id: "interval-plant-to-brace", from: "plant-foot-contact", to: "brace-established" },
  { id: "interval-plant-to-reach-back", from: "plant-foot-contact", to: "max-reach-back", signed: true },
  { id: "interval-plant-to-pelvis-start", from: "plant-foot-contact", to: "pelvis-rotation-start", signed: true },
  { id: "interval-reach-back-to-pelvis-start", from: "max-reach-back", to: "pelvis-rotation-start", signed: true },
  { id: "interval-pelvis-start-to-power-pocket", from: "pelvis-rotation-start", to: "power-pocket" },
  { id: "interval-pelvis-to-torso-start", from: "pelvis-rotation-start", to: "torso-rotation-start" },
  { id: "interval-torso-to-arm", from: "torso-rotation-start", to: "arm-acceleration" },
  { id: "interval-arm-to-release", from: "arm-acceleration", to: "release" },
  { id: "interval-elbow-to-release", from: "elbow-extension", to: "release" },
];

export const INTERVAL_METHOD_ID = "interval-v1";

export interface IntervalOptions {
  /**
   * Camera view of the analysis. When given, intervals whose catalog `views` exclude it are
   * omitted. When omitted, all intervals are returned with view "other".
   */
  view?: CameraView;
}

function usable(e: DetectedEvent | undefined): e is DetectedEvent {
  return !!e && e.status !== "not-detected" && (e.timeMs !== null || e.frame !== null);
}

function eventTime(e: DetectedEvent, fps: number): number {
  return e.timeMs !== null ? e.timeMs : ((e.frame as number) * 1000) / fps;
}

/** One event per type: a manual event wins; otherwise the first event that is not "not-detected". */
function pickEvents(events: DetectedEvent[]): Map<ThrowEventType, DetectedEvent> {
  const m = new Map<ThrowEventType, DetectedEvent>();
  for (const e of events) {
    const prev = m.get(e.type);
    if (!prev || (prev.status !== "manual" && (e.status === "manual" || prev.status === "not-detected"))) m.set(e.type, e);
  }
  return m;
}

export function computeIntervalsWithOptions(events: DetectedEvent[], fps: number, opts: IntervalOptions = {}): Measurement[] {
  const ev = pickEvents(events);
  const view: CameraView = opts.view ?? "other";
  const fpsOk = Number.isFinite(fps) && fps > 0;
  const out: Measurement[] = [];
  for (const def of INTERVAL_DEFINITIONS) {
    const cat = MEASUREMENT_CATALOG[def.id];
    if (opts.view && !(cat.views as readonly CameraView[]).includes(opts.view)) continue;
    const a = ev.get(def.from), b = ev.get(def.to);
    const q = new QualityTracker();
    let value: number | null = null;
    let frameRange: [number, number] | null = null;
    let uncertaintyMs: number | undefined;
    const kind = a?.status === "estimated" || b?.status === "estimated" ? "estimate" : "measured-2d";
    if (!usable(a) || !usable(b) || !fpsOk) {
      if (!fpsOk) q.cap("insufficient", "The video frame rate is unknown.");
      if (!usable(a)) q.cap("insufficient", `${THROW_EVENT_LABELS[def.from]} is not marked or detected.`);
      if (!usable(b)) q.cap("insufficient", `${THROW_EVENT_LABELS[def.to]} is not marked or detected.`);
    } else {
      const ta = eventTime(a, fps), tb = eventTime(b, fps);
      value = tb - ta;
      const halfFrame = 500 / fps;
      const ua = Math.max(a.uncertaintyMs, halfFrame), ub = Math.max(b.uncertaintyMs, halfFrame);
      const u = Math.hypot(ua, ub);
      q.note(`±${u.toFixed(0)} ms (combined uncertainty of both events: ±${ua.toFixed(0)} and ±${ub.toFixed(0)} ms).`);
      const cap = fpsTimingCap(fps);
      if (cap.reason) q.cap(cap.level, cap.reason);
      applyEventCap(q, a);
      applyEventCap(q, b);
      if (value < 0 && def.signed) {
        q.note(`Negative: ${THROW_EVENT_LABELS[def.to]} came before ${THROW_EVENT_LABELS[def.from]}.`);
        if (u >= Math.abs(value)) q.cap("low", "The uncertainty is as large as the interval itself.");
      } else if (value < 0) {
        q.cap("low", `${THROW_EVENT_LABELS[def.to]} comes BEFORE ${THROW_EVENT_LABELS[def.from]} (negative interval) — check the event marks.`);
      } else if (u >= Math.abs(value)) {
        q.cap("low", "The uncertainty is as large as the interval itself.");
      }
      uncertaintyMs = u;
      if (a.frame !== null && b.frame !== null) frameRange = [Math.min(a.frame, b.frame), Math.max(a.frame, b.frame)];
    }
    out.push({
      id: def.id,
      label: cat.label,
      value,
      unit: cat.unit,
      kind,
      quality: q.level,
      qualityReasons: q.reasons,
      methodId: INTERVAL_METHOD_ID,
      view,
      frameRange,
      ...(uncertaintyMs !== undefined ? { uncertaintyMs } : {}),
    });
  }
  return out;
}
