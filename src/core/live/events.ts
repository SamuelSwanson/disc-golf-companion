/**
 * Sub-events inside one rep, found from a short history of frames (the last few seconds):
 * foot landings, the plant, the start of the hip / shoulder turn, the reach-back.
 *
 * Live 2D ESTIMATES:
 * - A foot LANDING = the foot (mean of ankle, heel and toe) goes from moving (≥ moveBhPerS) to
 *   still (< stillBhPerS) and stays still for stillMs.
 * - The PLANT = the plant-foot landing closest to the start of the hip turn (or the last plant-foot
 *   landing when no hip turn is found).
 * - A TURN START = start of the main change in the APPARENT hip (or shoulder) line width. We find
 *   the fastest change and walk back to where the rate first exceeded `startFraction` of that peak.
 *   From behind / in front a side-on body looks narrow and widens as it opens; from the side
 *   (chest toward the camera) it looks wide and narrows as it opens toward the target.
 * Each detector refuses (gives a reason, never a guessed time) when the frame rate is too low, the
 * movement is unclear, or the signal is mostly jitter.
 */
import { getThrowSides, sideLandmarks } from "../pose/sides";
import { median } from "./classify";
import { computeSignal, frameBodyScale, hipWidthBh, reliable, shoulderWidthBh } from "./metrics";
import type { Landmark } from "../pose/types";
import type { BlockReason, EventRef, LiveContext, LiveEventId } from "./types";

/** Placeholder tuning (untested on real clips). */
export const EVENT_PARAMS = {
  /** Median frame interval above this (≈ under 14 fps) = too coarse to time things. */
  maxFrameIntervalMs: 70,
  minFrames: 10,
  moveBhPerS: 0.45,
  stillBhPerS: 0.2,
  stillMs: 120,
  /** Peak width-change rate must reach this (body-heights per second) to count as a turn. */
  minPeakRateBhPerS: 0.15,
  /** Turn start = where the rate first exceeded this fraction of its peak. */
  startFraction: 0.25,
  /** Peak rate must be at least this many times the frame-to-frame jitter rate. */
  minSignalToNoise: 4,
  /** The hand must get at least this far back (body-heights) for a reach-back. */
  reachBackMinBh: 0.2,
} as const;

export interface TimedFrame {
  t: number;
  landmarks: Landmark[] | null;
}

export type EventTime = { t: number; reason?: undefined } | { t: null; reason: BlockReason };
export type EventTimes = Partial<Record<EventRef, EventTime>>;

export function centralRate(v: readonly (number | null)[], t: readonly number[], i: number): number | null {
  const a = v[i - 1], b = v[i + 1];
  if (a == null || b == null) return null;
  const dt = (t[i + 1]! - t[i - 1]!) / 1000;
  return dt > 0 ? (b - a) / dt : null;
}

export function smooth3(v: readonly (number | null)[]): (number | null)[] {
  return v.map((x, i) => {
    const w = [v[i - 1], x, v[i + 1]].filter((y): y is number => y != null);
    return x == null || w.length === 0 ? null : w.reduce((s, y) => s + y, 0) / w.length;
  });
}

/** Rate of change per second of a series (central differences), null at the ends / gaps. */
export function rateSeries(v: readonly (number | null)[], t: readonly number[]): (number | null)[] {
  return t.map((_, i) => (i === 0 || i === t.length - 1 ? null : centralRate(v, t, i)));
}

/** Frame-rate gate shared by every timing detector. */
export function frameRateProblem(frames: readonly TimedFrame[]): BlockReason | null {
  if (frames.length < EVENT_PARAMS.minFrames) return "fps-too-low";
  const gaps = frames.slice(1).map((f, i) => f.t - frames[i]!.t);
  const dtMed = median(gaps) ?? Infinity;
  return dtMed > EVENT_PARAMS.maxFrameIntervalMs ? "fps-too-low" : null;
}

/** Body scale for a window: the calibrated one, or the median of the frames. */
export function windowScale(frames: readonly TimedFrame[], ctx: LiveContext): number | null {
  if (ctx.bodyHeight) return ctx.bodyHeight;
  return median(frames.map((f) => frameBodyScale(f.landmarks, ctx.aspect, ctx.framing ?? "full-body")).filter((x): x is number => x !== null));
}

/** Times (ms) at which a foot landed and stayed still. */
export function footLandings(frames: readonly TimedFrame[], ctx: LiveContext, foot: "plant" | "trail"): number[] | { reason: BlockReason } {
  const P = EVENT_PARAMS;
  const fr = frameRateProblem(frames);
  if (fr) return { reason: fr };
  const bh = windowScale(frames, ctx);
  if (!bh) return { reason: "no-scale" };
  const s = getThrowSides(ctx.style, ctx.handedness);
  const side = foot === "plant" ? s.plantFoot : s.plantFoot === "left" ? "right" : "left";
  const sl = sideLandmarks(side);
  const t = frames.map((f) => f.t);
  const fx: (number | null)[] = [], fy: (number | null)[] = [];
  for (const f of frames) {
    const pts = [sl.ankle, sl.heel, sl.toe].map((i) => reliable(f.landmarks, i)).filter((p) => p !== null);
    if (pts.length === 0) {
      fx.push(null);
      fy.push(null);
    } else {
      fx.push(((pts.reduce((a, p) => a + p.x, 0) / pts.length) * ctx.aspect) / bh);
      fy.push(pts.reduce((a, p) => a + p.y, 0) / pts.length / bh);
    }
  }
  const sx = smooth3(fx), sy = smooth3(fy);
  const speed: (number | null)[] = t.map((_, i) => {
    if (i === 0 || i === t.length - 1) return null;
    const vx = centralRate(sx, t, i), vy = centralRate(sy, t, i);
    return vx === null || vy === null ? null : Math.hypot(vx, vy);
  });
  if (speed.every((x) => x === null)) return { reason: "not-visible" };
  const out: number[] = [];
  let moved = false;
  for (let i = 0; i < speed.length; i++) {
    const v = speed[i];
    if (v == null) continue;
    if (v >= P.moveBhPerS) moved = true;
    else if (moved && v < P.stillBhPerS) {
      let j = i;
      while (j + 1 < speed.length && speed[j + 1] != null && speed[j + 1]! < P.stillBhPerS) j++;
      if (t[j]! - t[i]! >= P.stillMs) {
        out.push(t[i]!);
        moved = false;
        i = j;
      }
    }
  }
  return out;
}

export interface TurnStart {
  t: number;
  /** Fastest change, body-heights per second (positive in the asked direction). */
  peakRate: number;
}

/** Which way the hip / shoulder line changes width as the body opens toward the target, per view. */
export function openingDirection(ctx: Pick<LiveContext, "view">): "widen" | "narrow" {
  return ctx.view === "side" ? "narrow" : "widen";
}

/** Start of the main hip (or shoulder) turn in the frames, in the given width direction. */
export function turnStart(frames: readonly TimedFrame[], ctx: LiveContext, line: "hip" | "shoulder", direction: "widen" | "narrow"): TurnStart | { reason: BlockReason } {
  const P = EVENT_PARAMS;
  const fr = frameRateProblem(frames);
  if (fr) return { reason: fr };
  const bh = windowScale(frames, ctx);
  if (!bh) return { reason: "no-scale" };
  const c: LiveContext = { ...ctx, bodyHeight: bh };
  const width = (l: Landmark[] | null) => (line === "hip" ? hipWidthBh(l, c) : shoulderWidthBh(l, c));
  const sign = direction === "widen" ? 1 : -1;
  const t = frames.map((f) => f.t);
  const raw = frames.map((f) => width(f.landmarks));
  if (raw.filter((x) => x !== null).length < P.minFrames) return { reason: "not-visible" };
  const rate = rateSeries(smooth3(raw), t).map((r) => (r === null ? null : r * sign));
  let peakIdx = -1;
  for (let i = 0; i < rate.length; i++) if (rate[i] != null && (peakIdx < 0 || rate[i]! > rate[peakIdx]!)) peakIdx = i;
  const peak = peakIdx >= 0 ? rate[peakIdx]! : 0;
  if (peak < P.minPeakRateBhPerS) return { reason: "no-hip-turn" };
  // Jitter: how far each raw width sits from the line through its neighbours, as a rate.
  const resid: number[] = [];
  for (let i = 1; i < raw.length - 1; i++) {
    const a = raw[i - 1], b = raw[i], d = raw[i + 1];
    if (a != null && b != null && d != null) resid.push(Math.abs(b - (a + d) / 2));
  }
  const gaps = t.slice(1).map((x, i) => x - t[i]!);
  const noiseRate = ((median(resid) ?? 0) / ((median(gaps) ?? 33) / 1000)) * 1.5;
  if (peak < P.minSignalToNoise * noiseRate) return { reason: "too-noisy" };
  let s = peakIdx;
  while (s - 1 >= 0 && rate[s - 1] != null && rate[s - 1]! >= P.startFraction * peak) s--;
  return { t: t[s]!, peakRate: peak };
}

/** Peak width-change rate in a direction (bh/s), for the "rate" check. */
export function peakWidthRate(frames: readonly TimedFrame[], ctx: LiveContext, line: "hip" | "shoulder", direction: "widen" | "narrow"): { value: number } | { reason: BlockReason } {
  const r = turnStart(frames, ctx, line, direction);
  if ("reason" in r) return r.reason === "no-hip-turn" ? { value: 0 } : r;
  return { value: r.peakRate };
}

function reachBack(frames: readonly TimedFrame[], ctx: LiveContext): EventTime {
  if (ctx.view !== "side") return { t: null, reason: "wrong-view" };
  if (ctx.targetDir === null) return { t: null, reason: "no-target" };
  let best: { t: number; v: number } | null = null;
  for (const f of frames) {
    const v = computeSignal("hand-forward", f.landmarks, ctx);
    if (v !== null && (!best || v < best.v)) best = { t: f.t, v };
  }
  if (!best) return { t: null, reason: "not-visible" };
  if (best.v > -EVENT_PARAMS.reachBackMinBh) return { t: null, reason: "no-event" };
  return { t: best.t };
}

/**
 * Finds the requested events in the frames. `known` holds events the caller already knows
 * (rep-start, rep-end, sequence steps); they are copied through.
 */
export function detectEvents(frames: readonly TimedFrame[], ctx: LiveContext, wanted: readonly EventRef[], known: EventTimes = {}): EventTimes {
  const out: EventTimes = { ...known };
  const need = new Set(wanted.filter((w) => out[w] === undefined));
  const has = (e: LiveEventId) => need.has(e);
  let hip: TurnStart | { reason: BlockReason } | null = null;
  const hipTurn = () => (hip ??= turnStart(frames, ctx, "hip", openingDirection(ctx)));
  if (has("hip-turn-start") || has("plant")) {
    const h = hipTurn();
    out["hip-turn-start"] = "reason" in h ? { t: null, reason: h.reason } : { t: h.t };
  }
  if (has("shoulder-turn-start")) {
    const s = turnStart(frames, ctx, "shoulder", openingDirection(ctx));
    out["shoulder-turn-start"] = "reason" in s ? { t: null, reason: s.reason } : { t: s.t };
  }
  if (has("plant")) {
    const land = footLandings(frames, ctx, "plant");
    if ("reason" in land) out.plant = { t: null, reason: land.reason };
    else if (land.length === 0) out.plant = { t: null, reason: "no-plant" };
    else {
      const h = hipTurn();
      const ref = "reason" in h ? null : h.t;
      out.plant = { t: ref === null ? land[land.length - 1]! : land.reduce((a, b) => (Math.abs(b - ref) < Math.abs(a - ref) ? b : a)) };
    }
  }
  if (has("last-foot-strike")) {
    const a = footLandings(frames, ctx, "plant"), b = footLandings(frames, ctx, "trail");
    const all = [...("reason" in a ? [] : a), ...("reason" in b ? [] : b)];
    out["last-foot-strike"] = all.length ? { t: Math.max(...all) } : { t: null, reason: "reason" in a ? a.reason : "no-event" };
  }
  if (has("reach-back")) out["reach-back"] = reachBack(frames, ctx);
  for (const w of need) if (out[w] === undefined) out[w] = { t: null, reason: "no-event" };
  return out;
}
