/** Turning check values into pass / close (warn) / fail, and steadying the live status. */
import { classifyBands, type CheckThresholds } from "./ideal";
import type { Aggregate, CheckStatus, LiveCheckSpec } from "./types";

export type Direction = "below" | "above" | null;

/**
 * Pass inside [min, max]; "warn" within `warnMargin` outside it; otherwise "fail".
 * With `bands.watch` (thresholds from an ideal range, see ideal.ts) "warn" = inside the watch band,
 * and with `bands.rough` a fail is shown as "warn".
 */
export function classify(
  value: number | null,
  pass: LiveCheckSpec["pass"],
  warnMargin: number,
  bands?: Pick<CheckThresholds, "watch" | "rough">,
): { status: CheckStatus; direction: Direction } {
  if (value === null || !Number.isFinite(value)) return { status: "unknown", direction: null };
  if (bands?.watch) return classifyBands(value, pass, bands.watch, bands.rough);
  if (pass.min !== undefined && value < pass.min) {
    return { status: value >= pass.min - warnMargin ? "warn" : "fail", direction: "below" };
  }
  if (pass.max !== undefined && value > pass.max) {
    return { status: value <= pass.max + warnMargin ? "warn" : "fail", direction: "above" };
  }
  return { status: "pass", direction: null };
}

export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/**
 * Combines a window's frame values. "min"/"max"/"range" use a 3-value running median first so a
 * single jittery frame can't decide the rep.
 */
export function aggregate(values: readonly number[], how: Aggregate): number | null {
  if (values.length === 0) return null;
  if (how === "median") return median(values);
  if (how === "mean") return values.reduce((a, b) => a + b, 0) / values.length;
  const smoothed: number[] = [];
  if (values.length < 3) smoothed.push(median(values) as number);
  else for (let i = 1; i < values.length - 1; i++) smoothed.push(median([values[i - 1]!, values[i]!, values[i + 1]!]) as number);
  if (how === "range") return Math.max(...smoothed) - Math.min(...smoothed);
  return how === "min" ? Math.min(...smoothed) : Math.max(...smoothed);
}

/**
 * Live status for one check: median of the last `windowMs` of values, and a new status must
 * persist `holdMs` before it replaces the shown one (no flicker between green and red).
 */
export class StatusSmoother {
  private buf: { t: number; v: number | null }[] = [];
  private shown: { status: CheckStatus; direction: Direction } = { status: "unknown", direction: null };
  private pending: { status: CheckStatus; direction: Direction; since: number } | null = null;
  private shownSince = 0;
  value: number | null = null;

  constructor(
    private readonly spec: CheckThresholds,
    private readonly windowMs = 300,
    private readonly holdMs = 250,
  ) {}

  update(v: number | null, t: number): { status: CheckStatus; direction: Direction; value: number | null; sinceMs: number } {
    this.buf.push({ t, v });
    while (this.buf.length > 0 && this.buf[0]!.t < t - this.windowMs) this.buf.shift();
    const vals = this.buf.map((b) => b.v).filter((x): x is number => x !== null);
    // Need at least half the window to be readable, otherwise "unknown".
    this.value = vals.length * 2 >= this.buf.length ? median(vals) : null;
    const next = classify(this.value, this.spec.pass, this.spec.warnMargin, this.spec);
    if (next.status === this.shown.status && next.direction === this.shown.direction) {
      this.pending = null;
    } else if (!this.pending || this.pending.status !== next.status || this.pending.direction !== next.direction) {
      this.pending = { ...next, since: t };
    } else if (t - this.pending.since >= this.holdMs) {
      this.shown = { status: next.status, direction: next.direction };
      this.shownSince = this.pending.since;
      this.pending = null;
    }
    return { ...this.shown, value: this.value, sinceMs: t - this.shownSince };
  }

  reset(): void {
    this.buf = [];
    this.pending = null;
    this.shown = { status: "unknown", direction: null };
    this.value = null;
  }
}
