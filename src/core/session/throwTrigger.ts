/**
 * Guided Session — spotting a full-speed throw in the LIVE pose stream, so the thrower never has
 * to touch the phone. A throw is the fastest thing a wrist does: we follow both wrists' speed in
 * body-heights per second. Once a wrist passes the throw speed, the trigger waits for the arms to
 * settle (the follow-through is over) and reports the whole movement: where the arm motion leading
 * into it started (the reach-back), the fastest moment, and where it settled.
 *
 * The live stream is slow (often 15–30 poses a second), so this only finds WHEN the throw
 * happened. The throw itself is measured afterwards from the buffered camera frames.
 *
 * Pure (no browser APIs), unit-tested with synthetic landmarks.
 * ⚠ Thresholds are hand-picked placeholders, untested on real throws.
 */
import { LM, type Landmark } from "../pose/types";
import { frameBodyScale, reliable } from "../live/metrics";
import { median } from "../live/classify";

export const THROW_TRIGGER_PARAMS = {
  /** Peak wrist speed that counts as a throw, body-heights per second. A brisk walk swings the hands at about 1–1.5. */
  minPeakBhPerS: 3,
  /** Below this both wrists count as settled, and the motion before a throw is traced back while above it (body-heights per second). */
  movingBhPerS: 1.0,
  /** The follow-through is over once both wrists stay below movingBhPerS this long. */
  settleMs: 400,
  /** Report the throw at the latest this long after its peak, even if the arms keep moving (walking off). */
  maxAfterPeakMs: 1500,
  /** The motion leading into the throw is traced back at most this far before the peak. */
  maxLeadInMs: 2500,
  /** …and ends at a slow stretch this long (shorter ones, like turning at full reach-back, don't end it). */
  leadInQuietMs: 250,
  /** Ignore everything for this long after a throw is reported (the walk-off). */
  cooldownMs: 1500,
  /** Two poses further apart than this aren't compared (dropped frames, a pause). */
  maxGapMs: 200,
  /** A wrist moving further than this between two poses is a tracking glitch, not a hand. */
  maxStepBh: 1.5,
  /** Wrists can look faint at full speed (motion blur), so accept lower visibility than usual. */
  minWristVisibility: 0.3,
} as const;

export type WristSide = "left" | "right";

/** How much of the camera history around a throw is measured (ms, relative to the fastest moment). */
export const THROW_CLIP_PARAMS = {
  /** Kept before the motion's start, so the stance or plant before the reach-back is in the clip. */
  leadMs: 500,
  /** Kept after the arms settled. */
  tailMs: 250,
  /** Before the peak: never less (the plant and reach-back come first), never more. */
  minBeforeMs: 1500,
  maxBeforeMs: 2500,
  /** After the peak: never less (the follow-through), never more. */
  minAfterMs: 700,
  maxAfterMs: 1500,
  /** A throw found by hand ("you missed it") has no start or end: this much either side. */
  manualBeforeMs: 2000,
  manualAfterMs: 1000,
} as const;

/** The longest clip clipWindow returns (ms): the camera history must be at least this long. */
export const MAX_THROW_CLIP_MS = THROW_CLIP_PARAMS.maxBeforeMs + THROW_CLIP_PARAMS.maxAfterMs;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The stretch of camera frames to measure for a throw: from before its reach-back to after its follow-through. */
export function clipWindow(d: Pick<ThrowDetection, "peakT" | "startT" | "endT">, p: typeof THROW_CLIP_PARAMS = THROW_CLIP_PARAMS): { from: number; to: number } {
  const before = d.startT === undefined ? p.manualBeforeMs : clamp(d.peakT - d.startT + p.leadMs, p.minBeforeMs, p.maxBeforeMs);
  const after = d.endT === undefined ? p.manualAfterMs : clamp(d.endT - d.peakT + p.tailMs, p.minAfterMs, p.maxAfterMs);
  return { from: d.peakT - before, to: d.peakT + after };
}

export interface ThrowDetection {
  /** Time of the fastest wrist sample, same clock as the `t` passed to `step`. */
  peakT: number;
  /** Where the arm motion leading into the throw started (≈ the reach-back); absent for a throw found by hand. */
  startT?: number;
  /** Where both arms had slowed down again (the end of the follow-through); absent for a throw found by hand. */
  endT?: number;
  /** The wrist that moved fastest: a strong hint at the throwing hand. */
  wrist: WristSide;
  peakBhPerS: number;
}

interface Sample {
  t: number;
  left: Landmark | null;
  right: Landmark | null;
}

export class ThrowTrigger {
  private prev: Sample | null = null;
  private candidate: ThrowDetection | null = null;
  /** Latest time a wrist moved at least movingBhPerS while a throw is in progress. */
  private lastMovingT = -Infinity;
  /** Faster wrist per pose pair (any size), for tracing the lead-in back. */
  private motion: { t: number; speed: number }[] = [];
  private quietUntil = -Infinity;
  private scales: number[] = [];
  private fixedScale: number | null = null;
  /** Recent wrist speeds (any size), so a missed throw can still be found afterwards. */
  private recent: { t: number; speed: number }[] = [];
  /** The faster wrist at the latest pose (body heights per second); null when it couldn't be measured. */
  lastSpeed: number | null = null;

  constructor(
    private aspect: number,
    private readonly params: typeof THROW_TRIGGER_PARAMS = THROW_TRIGGER_PARAMS,
  ) {}

  /** Body height measured during setup (more stable than per-frame estimates). */
  setBodyHeight(bh: number | null): void {
    this.fixedScale = bh !== null && bh > 0 ? bh : null;
  }

  setAspect(aspect: number): void {
    this.aspect = aspect;
  }

  /** Feed one live pose. Returns a throw once its peak has passed, otherwise null. */
  step(l: Landmark[] | null, t: number): ThrowDetection | null {
    const P = this.params;
    const cur: Sample = {
      t,
      left: reliable(l, LM.leftWrist, P.minWristVisibility),
      right: reliable(l, LM.rightWrist, P.minWristVisibility),
    };
    const scale = this.scale(l);
    const prev = this.prev;
    this.prev = cur;
    this.lastSpeed = null;

    if (t < this.quietUntil) return null;

    if (prev && scale !== null && t - prev.t > 0 && t - prev.t <= P.maxGapMs && !this.swapped(prev, cur)) {
      const dt = (t - prev.t) / 1000;
      const mid = (prev.t + t) / 2;
      for (const side of ["left", "right"] as const) {
        const a = prev[side], b = cur[side];
        if (!a || !b) continue;
        const stepBh = Math.hypot((b.x - a.x) * this.aspect, b.y - a.y) / scale;
        if (stepBh > P.maxStepBh) continue;
        const speed = stepBh / dt;
        this.recent.push({ t: mid, speed });
        this.lastSpeed = Math.max(this.lastSpeed ?? 0, speed);
        if (speed >= P.minPeakBhPerS && (!this.candidate || speed > this.candidate.peakBhPerS)) {
          // Samples are pairs of poses; the middle of the pair is when that speed happened.
          this.candidate = { peakT: mid, wrist: side, peakBhPerS: speed };
        }
      }
      if (this.lastSpeed !== null) {
        this.motion.push({ t: mid, speed: this.lastSpeed });
        if (this.candidate && this.lastSpeed >= P.movingBhPerS) this.lastMovingT = mid;
      }
    }

    while (this.recent.length > 0 && this.recent[0]!.t < t - 10000) this.recent.shift();
    while (this.motion.length > 0 && this.motion[0]!.t < t - 10000) this.motion.shift();

    // Report once the arms have settled after the throw (or it's been long enough), so the
    // reach-back and the follow-through both lie between startT and endT.
    const c = this.candidate;
    const moving = Math.max(this.lastMovingT, c?.peakT ?? -Infinity);
    if (c && (t - moving >= P.settleMs || t - c.peakT >= P.maxAfterPeakMs)) {
      const found: ThrowDetection = { ...c, startT: this.leadInStart(c.peakT), endT: Math.min(moving, c.peakT + P.maxAfterPeakMs) };
      this.candidate = null;
      this.lastMovingT = -Infinity;
      this.quietUntil = t + P.cooldownMs;
      return found;
    }
    return null;
  }

  /**
   * Traces the arm motion back from the peak: the earliest moment a wrist moved at least
   * movingBhPerS, before a slow stretch of leadInQuietMs or a dropped pose, at most maxLeadInMs
   * back. Short slow moments (turning around at full reach-back) don't end it. For a standstill
   * throw that's the start of the reach-back; with a run-up the arms swing all along, so it stops
   * at the limit.
   */
  private leadInStart(peakT: number): number {
    const P = this.params;
    let start = peakT;
    let prevT = peakT;
    for (let i = this.motion.length - 1; i >= 0; i--) {
      const m = this.motion[i]!;
      if (m.t > peakT) continue;
      if (m.t < peakT - P.maxLeadInMs || prevT - m.t > P.maxGapMs || start - m.t > P.leadInQuietMs) break;
      prevT = m.t;
      if (m.speed >= P.movingBhPerS) start = m.t;
    }
    return start;
  }

  /**
   * The fastest wrist moment between `from` and `to`, however slow: where to look when the person
   * says the trigger missed their throw. Null when no wrist was tracked then.
   */
  fastestBetween(from: number, to: number): number | null {
    let best: { t: number; speed: number } | null = null;
    for (const r of this.recent) if (r.t >= from && r.t <= to && (!best || r.speed > best.speed)) best = r;
    return best?.t ?? null;
  }

  /** The highest wrist speed between `from` and `to` (body heights per second), or null. */
  peakSpeedBetween(from: number, to: number): number | null {
    let best: number | null = null;
    for (const r of this.recent) if (r.t >= from && r.t <= to) best = Math.max(best ?? 0, r.speed);
    return best;
  }

  /** Start listening afresh, cooldown included (e.g. once a throw has been measured, or after a pause). */
  reset(): void {
    this.prev = null;
    this.candidate = null;
    this.lastMovingT = -Infinity;
    this.quietUntil = -Infinity;
  }

  private scale(l: Landmark[] | null): number | null {
    if (this.fixedScale !== null) return this.fixedScale;
    const s = frameBodyScale(l, this.aspect, "full-body");
    if (s !== null) {
      this.scales.push(s);
      if (this.scales.length > 30) this.scales.shift();
    }
    return median(this.scales);
  }

  /** The model swapped left and right between two poses: each wrist landed where the other was. */
  private swapped(a: Sample, b: Sample): boolean {
    if (!a.left || !a.right || !b.left || !b.right) return false;
    const d = (p: Landmark, q: Landmark) => Math.hypot((p.x - q.x) * this.aspect, p.y - q.y);
    return d(a.left, b.right) + d(a.right, b.left) < (d(a.left, b.left) + d(a.right, b.right)) * 0.5;
  }
}
