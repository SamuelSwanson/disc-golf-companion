/**
 * Rep detection with hysteresis (see RepSpec in types.ts). One signal value per frame in,
 * events out. It can't double-count: after a rep the signal has to go back to the arm zone.
 */
import type { RepSpec } from "./types";

export type RepPhase = "waiting-arm" | "armed" | "active" | "held";

export type RepEvent =
  | { type: "armed"; t: number }
  | { type: "start"; t: number }
  | { type: "complete"; count: number; startMs: number; endMs: number }
  | { type: "too-short"; durationMs: number }
  | { type: "lost"; t: number };

export class RepCounter {
  phase: RepPhase;
  count = 0;
  startMs: number | null = null;
  private lastInBandMs: number | null = null;
  private lastSeenMs: number | null = null;

  constructor(
    private readonly spec: RepSpec,
    /** How long the signal may be unreadable during a rep before the rep is abandoned. */
    private readonly dropoutMs = 700,
  ) {
    this.phase = this.hasArm() ? "waiting-arm" : "armed";
  }

  private hasArm(): boolean {
    return this.spec.armBelow !== undefined || this.spec.armAbove !== undefined;
  }

  private isArm(v: number): boolean {
    if (!this.hasArm()) return true;
    return (this.spec.armBelow !== undefined && v <= this.spec.armBelow) || (this.spec.armAbove !== undefined && v >= this.spec.armAbove);
  }

  private inBand(v: number, margin: number): boolean {
    const { activeMin, activeMax } = this.spec;
    return (activeMin === undefined || v >= activeMin - margin) && (activeMax === undefined || v <= activeMax + margin);
  }

  /** Where to go after a rep ends or is abandoned. */
  private rest(v: number | null): RepPhase {
    return v !== null && this.isArm(v) ? "armed" : this.hasArm() ? "waiting-arm" : "armed";
  }

  /** Milliseconds spent in the current active/held phase (0 when not in one). */
  activeMs(t: number): number {
    return this.startMs === null || (this.phase !== "active" && this.phase !== "held") ? 0 : t - this.startMs;
  }

  update(v: number | null, t: number): RepEvent[] {
    const ev: RepEvent[] = [];
    if (v !== null && Number.isFinite(v)) this.lastSeenMs = t;
    const value = v !== null && Number.isFinite(v) ? v : null;

    switch (this.phase) {
      case "waiting-arm":
        if (value !== null && this.isArm(value)) {
          this.phase = "armed";
          ev.push({ type: "armed", t });
        }
        break;
      case "armed":
        // Strict band to enter; arm and band don't overlap in sensible specs.
        if (value !== null && this.inBand(value, 0) && !(this.hasArm() && this.isArm(value))) {
          this.phase = "active";
          this.startMs = t;
          this.lastInBandMs = t;
          ev.push({ type: "start", t });
          this.checkHold(t, ev);
        }
        break;
      case "active":
        if (value === null) {
          if (this.lastSeenMs !== null && t - this.lastSeenMs > this.dropoutMs) {
            this.phase = this.hasArm() ? "waiting-arm" : "armed";
            this.startMs = null;
            ev.push({ type: "lost", t });
          }
          break;
        }
        if (this.inBand(value, this.spec.exitMargin)) {
          this.lastInBandMs = t;
          this.checkHold(t, ev);
          break;
        }
        {
          const start = this.startMs ?? t;
          const dur = (this.lastInBandMs ?? t) - start;
          if (this.spec.holdMs === undefined && dur >= this.spec.minActiveMs) {
            this.count++;
            ev.push({ type: "complete", count: this.count, startMs: start, endMs: t });
          } else {
            ev.push({ type: "too-short", durationMs: dur });
          }
          this.phase = this.rest(value);
          this.startMs = null;
        }
        break;
      case "held":
        if (value === null) {
          if (this.lastSeenMs !== null && t - this.lastSeenMs > this.dropoutMs) {
            this.phase = this.hasArm() ? "waiting-arm" : "armed";
            this.startMs = null;
          }
          break;
        }
        if (!this.inBand(value, this.spec.exitMargin)) {
          this.phase = this.rest(value);
          this.startMs = null;
        }
        break;
    }
    return ev;
  }

  private checkHold(t: number, ev: RepEvent[]): void {
    if (this.spec.holdMs === undefined || this.startMs === null) return;
    if (t - this.startMs >= this.spec.holdMs) {
      this.count++;
      ev.push({ type: "complete", count: this.count, startMs: this.startMs, endMs: t });
      this.phase = "held";
    }
  }
}
