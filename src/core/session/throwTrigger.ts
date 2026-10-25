/**
 * Guided Session — spotting a full-speed throw in the LIVE pose stream, so the thrower never has
 * to touch the phone. A throw is the fastest thing a wrist does: we follow both wrists' speed in
 * body-heights per second and report the moment of the peak once it has clearly passed.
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
  /** Report the throw once the peak is this old (the arm has slowed down by then). */
  settleMs: 250,
  /** Ignore everything for this long after a throw (the follow-through and walk-off). */
  cooldownMs: 2500,
  /** Two poses further apart than this aren't compared (dropped frames, a pause). */
  maxGapMs: 200,
  /** A wrist moving further than this between two poses is a tracking glitch, not a hand. */
  maxStepBh: 1.5,
  /** Wrists can look faint at full speed (motion blur), so accept lower visibility than usual. */
  minWristVisibility: 0.3,
} as const;

export type WristSide = "left" | "right";

export interface ThrowDetection {
  /** Time of the fastest wrist sample, same clock as the `t` passed to `step`. */
  peakT: number;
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
      for (const side of ["left", "right"] as const) {
        const a = prev[side], b = cur[side];
        if (!a || !b) continue;
        const stepBh = Math.hypot((b.x - a.x) * this.aspect, b.y - a.y) / scale;
        if (stepBh > P.maxStepBh) continue;
        const speed = stepBh / dt;
        this.recent.push({ t: (prev.t + t) / 2, speed });
        this.lastSpeed = Math.max(this.lastSpeed ?? 0, speed);
        if (speed >= P.minPeakBhPerS && (!this.candidate || speed > this.candidate.peakBhPerS)) {
          // Samples are pairs of poses; the middle of the pair is when that speed happened.
          this.candidate = { peakT: (prev.t + t) / 2, wrist: side, peakBhPerS: speed };
        }
      }
    }

    while (this.recent.length > 0 && this.recent[0]!.t < t - 10000) this.recent.shift();

    if (this.candidate && t - this.candidate.peakT >= P.settleMs) {
      const found = this.candidate;
      this.candidate = null;
      this.quietUntil = t + P.cooldownMs;
      return found;
    }
    return null;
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
