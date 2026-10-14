/**
 * Reading sources with optional rate transforms, and pose conditions with hysteresis.
 * Used by the rep counter (rate signals) and the coached sequence (step detectors).
 */
import { computeSource } from "./metrics";
import { sourceKey, type LiveContext, type PoseCondition, type SourceRef, type SourceTransform } from "./types";
import type { Landmark } from "../pose/types";

/** Reads sources frame by frame and keeps the short history a rate needs. */
export class SourceReader {
  private hist = new Map<string, { t: number; v: number }[]>();
  private cache = new Map<string, number | null>();
  private cacheT = NaN;

  constructor(
    /** Rate is taken over about this long (ms). */
    private readonly rateWindowMs = 120,
  ) {}

  read(src: SourceRef, transform: SourceTransform | undefined, l: Landmark[] | null, ctx: LiveContext, t: number): number | null {
    if (t !== this.cacheT) {
      this.cache.clear();
      this.cacheT = t;
    }
    const key = sourceKey(src);
    const ck = `${key}|${transform ?? ""}`;
    if (this.cache.has(ck)) return this.cache.get(ck)!;
    let raw: number | null;
    if (this.cache.has(key)) raw = this.cache.get(key)!;
    else {
      raw = computeSource(src, l, ctx).value;
      this.cache.set(key, raw);
      if (raw !== null) {
        const h = this.hist.get(key) ?? [];
        if (h.length === 0 || h[h.length - 1]!.t !== t) h.push({ t, v: raw });
        while (h.length > 2 && h[0]!.t < t - this.rateWindowMs * 3) h.shift();
        this.hist.set(key, h);
      }
    }
    let out: number | null = raw;
    if (transform) {
      out = null;
      const h = this.hist.get(key) ?? [];
      const last = h[h.length - 1];
      if (raw !== null && last && last.t === t) {
        // Oldest sample at least rateWindowMs back (or the oldest we have, if ≥ half of it).
        let first = h[0]!;
        for (const s of h) if (t - s.t >= this.rateWindowMs) first = s;
        const dt = (t - first.t) / 1000;
        if (dt >= this.rateWindowMs / 2000) {
          const r = (raw - first.v) / dt;
          out = transform === "abs-rate" ? Math.abs(r) : r;
        }
      }
    }
    this.cache.set(ck, out);
    return out;
  }

  reset(): void {
    this.hist.clear();
    this.cache.clear();
    this.cacheT = NaN;
  }
}

export interface ConditionState {
  on: boolean;
  /** When it last turned on (ms), or null. */
  since: number | null;
  /** On for at least the hold time. */
  reached: boolean;
  /** How far the value is from entering the range (0 when inside), in the source's unit. */
  distance: number | null;
  /** Estimated ms until it enters the range at the current speed, or null when not approaching. */
  etaMs: number | null;
}

/** One pose condition with hysteresis (see PoseCondition in types.ts). */
export class ConditionTracker {
  private on = false;
  private since: number | null = null;
  private lastSeen = -Infinity;
  private recent: { t: number; d: number }[] = [];

  constructor(
    readonly cond: PoseCondition,
    /** How long the value may be unreadable before the condition drops. */
    private readonly dropoutMs = 300,
  ) {}

  private inside(v: number, margin: number): boolean {
    const { min, max } = this.cond;
    return (min === undefined || v >= min - margin) && (max === undefined || v <= max + margin);
  }

  private distance(v: number): number {
    const { min, max } = this.cond;
    if (min !== undefined && v < min) return min - v;
    if (max !== undefined && v > max) return v - max;
    return 0;
  }

  update(v: number | null, t: number, holdScale = 1): ConditionState {
    if (v === null || !Number.isFinite(v)) {
      if (this.on && t - this.lastSeen > this.dropoutMs) {
        this.on = false;
        this.since = null;
      }
      return this.state(t, holdScale, null);
    }
    this.lastSeen = t;
    if (!this.on && this.inside(v, 0)) {
      this.on = true;
      this.since = t;
    } else if (this.on && !this.inside(v, this.cond.hysteresis)) {
      this.on = false;
      this.since = null;
    }
    const d = this.distance(v);
    this.recent.push({ t, d });
    while (this.recent.length > 5) this.recent.shift();
    return this.state(t, holdScale, d);
  }

  private state(t: number, holdScale: number, d: number | null): ConditionState {
    const hold = (this.cond.holdMs ?? 0) * holdScale;
    let eta: number | null = null;
    if (d !== null && d > 0 && this.recent.length >= 3) {
      const a = this.recent[0]!, b = this.recent[this.recent.length - 1]!;
      const speed = (a.d - b.d) / Math.max(1, b.t - a.t); // units per ms, + = approaching
      if (speed > 0) eta = d / speed;
    }
    return { on: this.on, since: this.since, reached: this.on && this.since !== null && t - this.since >= hold, distance: d, etaMs: eta };
  }

  reset(): void {
    this.on = false;
    this.since = null;
    this.recent = [];
    this.lastSeen = -Infinity;
  }
}
