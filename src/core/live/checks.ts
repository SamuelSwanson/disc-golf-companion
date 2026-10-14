/**
 * Judges one check over a WINDOW of frames (most real checks look at a stretch of movement, not a
 * single frame). Used at the end of every rep and at sequence steps. Pure.
 */
import { aggregate, classify, type Direction } from "./classify";
import { detectEvents, footLandings, frameRateProblem, peakWidthRate, type EventTimes, type TimedFrame } from "./events";
import { computeSource, pointBh } from "./metrics";
import type { ResolvedCheck } from "./ideal";
import type { BlockReason, CheckMeasure, CheckStatus, CheckWindow, EventRef, LiveCheckSpec, LiveContext, MetricValue } from "./types";

export interface RepCheckResult {
  id: string;
  status: CheckStatus;
  direction: Direction;
  value: number | null;
  reason?: BlockReason;
}

/** Placeholder tuning (untested on real clips). */
export const CHECK_PARAMS = {
  /** A "held" run survives unreadable frames for this long. */
  heldGapMs: 200,
  minSwayFrames: 5,
  /** Extra frames each side for rate checks, so the rate at the window edge can be computed. */
  ratePadMs: 150,
} as const;

/** Events a check needs, to be found before judging it. */
export function eventsFor(spec: Pick<LiveCheckSpec, "measure" | "window">, defaults: { from: EventRef; to: EventRef }): EventRef[] {
  const out: EventRef[] = [spec.window?.from ?? defaults.from, spec.window?.to ?? defaults.to];
  if (spec.measure.kind === "gap") out.push(spec.measure.from, spec.measure.to);
  return [...new Set(out)];
}

export function resolveWindow(w: CheckWindow | undefined, events: EventTimes, defaults: { from: EventRef; to: EventRef }): { from: number; to: number } | { reason: BlockReason } {
  const a = events[w?.from ?? defaults.from], b = events[w?.to ?? defaults.to];
  if (!a || a.t === null) return { reason: a?.reason ?? "no-event" };
  if (!b || b.t === null) return { reason: b?.reason ?? "no-event" };
  const from = a.t + (w?.startOffsetMs ?? 0), to = b.t + (w?.endOffsetMs ?? 0);
  if (to < from) return { reason: "too-short" };
  return { from, to };
}

function percentile(xs: number[], p: number): number {
  const s = [...xs].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]!;
}

function firstReason(vals: MetricValue[]): BlockReason {
  return vals.find((v) => v.reason)?.reason ?? "not-visible";
}

/**
 * The single number a measure gives over [from, to]. `frames` may extend beyond the window (e.g.
 * lead-in frames, which landing detection needs); only frames inside it are judged.
 */
export function measureWindow(m: CheckMeasure, frames: readonly TimedFrame[], win: { from: number; to: number }, events: EventTimes, ctx: LiveContext): MetricValue {
  const inWin = frames.filter((f) => f.t >= win.from && f.t <= win.to);
  switch (m.kind) {
    case "value": {
      const vals = inWin.map((f) => computeSource(m.source, f.landmarks, ctx));
      const nums = vals.map((v) => v.value).filter((v): v is number => v !== null);
      if (nums.length === 0) return { value: null, reason: inWin.length ? firstReason(vals) : "too-short" };
      return { value: aggregate(nums, m.aggregate) };
    }
    case "held": {
      let best = 0, runStart: number | null = null, lastIn = -Infinity, seen = 0;
      let reason: BlockReason | undefined;
      for (const f of inWin) {
        const v = computeSource(m.source, f.landmarks, ctx);
        if (v.value === null) {
          reason ??= v.reason;
          if (runStart !== null && f.t - lastIn > CHECK_PARAMS.heldGapMs) runStart = null;
          continue;
        }
        seen++;
        const ok = (m.inRange.min === undefined || v.value >= m.inRange.min) && (m.inRange.max === undefined || v.value <= m.inRange.max);
        if (ok) {
          if (runStart === null) runStart = f.t;
          lastIn = f.t;
          best = Math.max(best, f.t - runStart);
        } else runStart = null;
      }
      return seen === 0 ? { value: null, reason: reason ?? "not-visible" } : { value: best };
    }
    case "steps": {
      const feet = m.foot === "any" ? (["plant", "trail"] as const) : ([m.foot] as const);
      let n = 0;
      for (const foot of feet) {
        const land = footLandings(frames, ctx, foot);
        if ("reason" in land) return { value: null, reason: land.reason };
        n += land.filter((t) => t >= win.from && t <= win.to).length;
      }
      return { value: n };
    }
    case "sway": {
      const fr = frameRateProblem(inWin.length >= 10 ? inWin : frames);
      if (fr) return { value: null, reason: fr };
      const pts = inWin.map((f) => pointBh(f.landmarks, m.point, ctx)).filter((p) => p !== null);
      if (pts.length < CHECK_PARAMS.minSwayFrames) return { value: null, reason: "not-visible" };
      const spread = (xs: number[]) => percentile(xs, 0.95) - percentile(xs, 0.05);
      const sx = spread(pts.map((p) => p.x)), sy = spread(pts.map((p) => p.y));
      return { value: m.axis === "x" ? sx : m.axis === "y" ? sy : Math.hypot(sx, sy) };
    }
    case "gap": {
      const a = events[m.from], b = events[m.to];
      if (!a || a.t === null) return { value: null, reason: a?.reason ?? "no-event" };
      if (!b || b.t === null) return { value: null, reason: b?.reason ?? "no-event" };
      return { value: b.t - a.t };
    }
    case "rate": {
      const padded = frames.filter((f) => f.t >= win.from - CHECK_PARAMS.ratePadMs && f.t <= win.to + CHECK_PARAMS.ratePadMs);
      const r = peakWidthRate(padded, ctx, m.line, m.direction);
      return "reason" in r ? { value: null, reason: r.reason } : { value: r.value };
    }
  }
}

/** Judges one check. Finds any events it needs that `events` doesn't have yet (and adds them). */
export function evaluateCheck(
  spec: ResolvedCheck,
  frames: readonly TimedFrame[],
  events: EventTimes,
  ctx: LiveContext,
  defaults: { from: EventRef; to: EventRef } = { from: "rep-start", to: "rep-end" },
): RepCheckResult {
  const wanted = eventsFor(spec, defaults);
  if (wanted.some((e) => events[e] === undefined)) Object.assign(events, detectEvents(frames, ctx, wanted, events));
  const win = resolveWindow(spec.window, events, defaults);
  if ("reason" in win) return { id: spec.id, status: "unknown", direction: null, value: null, reason: win.reason };
  const v = measureWindow(spec.measure, frames, win, events, ctx);
  const k = classify(v.value, spec.pass, spec.warnMargin, spec);
  return { id: spec.id, status: k.status, direction: k.direction, value: v.value, reason: v.reason };
}
