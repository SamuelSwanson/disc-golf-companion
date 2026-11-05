/**
 * Guided Session report: one JSON file describing what happened in a session, for tuning the
 * placeholder numbers from real throws. The person downloads it and sends it on themselves.
 *
 * Contents: the event log (stages, what the coach said, what was heard, throw triggers), the live
 * wrist-speed trace, and per test throw its camera view, skeleton frames, events, measurements and score.
 * No camera images, ever. The thresholds in use are included, so a report can be read later
 * even after they change.
 */
import type { CoachingResult } from "../../../core/coaching/types";
import type { PoseFrame } from "../../../core/pose/types";
import { GESTURE_PARAMS, GUESS_PARAMS, SCORE_PARAMS, THROW_CLIP_PARAMS, THROW_TRIGGER_PARAMS, VIEW_GUESS_PARAMS } from "../../../core/session";
import type { SessionSnapshot, TestThrow } from "./controller";

/** "brief": a drill's how-to, read out in full (the only long speech); "say": everything else said. */
export type SessionLogKind = "stage" | "say" | "brief" | "heard" | "command" | "trigger" | "setup" | "gesture" | "warn";

export interface SessionLogEntry {
  /** Milliseconds since the session started. */
  t: number;
  kind: SessionLogKind;
  detail: string;
}

export const REPORT_KIND = "guided-session-report";
/** 2: test sets from two views (each throw has its `view`; results have per-view scores). */
export const REPORT_VERSION = 2;

export interface ReportExtras {
  log: readonly SessionLogEntry[];
  /** [ms since start, faster wrist speed in body heights per second] while test throws were collected. */
  wristSpeed: readonly (readonly [number, number])[];
  liveModel: string | null;
  source: { kind: "camera" } | { kind: "file"; name: string };
  createdAt: string;
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Skeleton only, rounded (4 decimals ≈ 0.1 px at 1000 px) to keep the file small. */
export function compactFrames(frames: readonly PoseFrame[]): PoseFrame[] {
  return frames.map((f) => ({
    frameIndex: f.frameIndex,
    timeMs: r2(f.timeMs),
    landmarks: f.landmarks?.map((p) => ({ x: r4(p.x), y: r4(p.y), z: r4(p.z), visibility: r2(p.visibility), presence: r2(p.presence) })) ?? null,
  }));
}

function coachingSummary(c: CoachingResult | null) {
  if (!c) return null;
  return { observations: c.observations.map((o) => ({ ruleId: o.ruleId, title: o.title, confidence: o.confidence })), drills: c.recommendations.map((r) => r.drillId), limitations: c.limitations };
}

function throwEntry(set: "before" | "after", t: TestThrow) {
  const m = t.measured;
  return {
    set,
    attempt: t.attempt,
    view: t.view,
    manual: t.manual,
    fps: r2(t.posed.fps),
    detectionRate: r2(t.posed.detectionRate),
    guess: t.guess,
    viewGuess: t.viewGuess,
    setup: m.setup,
    score: m.score.score,
    items: m.score.items.map((i) => ({ key: i.key, measurementId: i.measurementId, value: r4(i.value), verdict: i.verdict, weight: r2(i.weight) })),
    events: m.events.map((e) => ({ type: e.type, status: e.status, frame: e.frame, timeMs: e.timeMs === null ? null : r2(e.timeMs), confidence: e.confidence })),
    measurements: m.measurements.map((x) => ({ id: x.id, value: x.value === null ? null : r4(x.value), unit: x.unit, quality: x.quality })),
    coaching: coachingSummary(m.coaching),
    errors: m.errors,
    frames: compactFrames(t.posed.frames),
  };
}

export function buildReport(s: SessionSnapshot, x: ReportExtras) {
  return {
    app: "disc-golf-companion",
    kind: REPORT_KIND,
    version: REPORT_VERSION,
    createdAt: x.createdAt,
    startedAt: s.startedAt,
    source: x.source,
    device: {
      cameraFps: s.cameraFps,
      liveFps: s.liveFps === null ? null : r2(s.liveFps),
      liveModel: x.liveModel,
      videoAspect: r4(s.videoAspect),
      browser: typeof navigator === "undefined" ? null : navigator.userAgent,
    },
    settings: {
      view: s.view,
      legs: s.legs,
      viewSource: s.viewSource,
      style: s.style,
      handedness: s.handedness,
      playerSource: s.playerSource,
      targetSide: s.targetSide,
      targetSideSource: s.targetSideSource,
      gesture: s.control.gesture,
      voiceCommands: s.control.voiceCommands,
    },
    params: { trigger: THROW_TRIGGER_PARAMS, clip: THROW_CLIP_PARAMS, score: SCORE_PARAMS, guess: GUESS_PARAMS, view: VIEW_GUESS_PARAMS, gesture: GESTURE_PARAMS },
    stage: s.stage,
    plan: s.plan ? { focus: s.plan.focus.map((f) => ({ ruleId: f.ruleId, title: f.title, seenIn: f.seenIn, throws: f.throws })), drills: s.plan.drills } : null,
    results: s.results
      ? {
          before: s.results.before.score,
          after: s.results.after?.score ?? null,
          change: s.results.change,
          views: { before: s.results.before.views, after: s.results.after?.views ?? null, change: s.results.viewChanges },
          items: s.results.items,
        }
      : null,
    throws: [...s.before.map((t) => throwEntry("before", t)), ...s.after.map((t) => throwEntry("after", t))],
    log: x.log,
    wristSpeed: x.wristSpeed,
  };
}

export type SessionReport = ReturnType<typeof buildReport>;

export function reportFileName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `guided-session-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
}

/** Starts a download of the report. Browser-only. */
export function downloadReport(report: SessionReport): string {
  const name = reportFileName(new Date(report.createdAt));
  const url = URL.createObjectURL(new Blob([JSON.stringify(report)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
}
