/**
 * Decides WHEN to say something, so the coach sounds like a person and not a smoke alarm:
 * - one cue at a time (nothing new until the current one has finished),
 * - a short gap between cues,
 * - a cooldown per cue key (the same correction isn't repeated every few seconds),
 * - a stale cue is dropped instead of being said late,
 * - the highest-priority waiting cue wins.
 * The caller decides WHAT to say (engine.ts / setup.ts). Time is passed in, so this is testable.
 */

export type CueKind = "fault" | "fixed" | "praise" | "count" | "setup" | "info" | "lost" | "step";

export interface CueRequest {
  /** Identifies the message for cooldowns, e.g. "elbow-up:below". */
  key: string;
  /** What the voice says: a few words. */
  text: string;
  /** Fuller text for the screen, when it differs from what's said. */
  show?: string;
  kind: CueKind;
  /** Higher wins. */
  priority: number;
  /** Drop it if it couldn't be said within this long (default 1500 ms). */
  maxDelayMs?: number;
  /** Per-key cooldown override. */
  cooldownMs?: number;
}

export interface ThrottlerOptions {
  minGapMs: number;
  keyCooldownMs: number;
  /** Estimated speaking time per character at rate 1, used when the speech engine gives no "end" event. */
  msPerChar: number;
}

export const DEFAULT_THROTTLE: ThrottlerOptions = { minGapMs: 1200, keyCooldownMs: 9000, msPerChar: 70 };

export function estimateSpeechMs(text: string, msPerChar = DEFAULT_THROTTLE.msPerChar, rate = 1): number {
  return Math.round((400 + text.length * msPerChar) / Math.max(0.5, rate));
}

export class CueThrottler {
  private queue = new Map<string, { req: CueRequest; at: number }>();
  private busyUntil = -Infinity;
  private lastEnd = -Infinity;
  private lastSaid = new Map<string, number>();
  private readonly opts: ThrottlerOptions;
  /** Speech rate, used to estimate how long a cue lasts. */
  rate = 1;

  constructor(opts: Partial<ThrottlerOptions> = {}) {
    this.opts = { ...DEFAULT_THROTTLE, ...opts };
  }

  /** Offer a cue. Replaces any waiting cue with the same key. Ignored while that key is cooling down. */
  offer(req: CueRequest, now: number): void {
    if (this.coolingDown(req.key, now, req.cooldownMs)) return;
    this.queue.set(req.key, { req, at: now });
  }

  coolingDown(key: string, now: number, cooldownMs = this.opts.keyCooldownMs): boolean {
    const last = this.lastSaid.get(key);
    return last !== undefined && now - last < cooldownMs;
  }

  /** Time the key was last said, if ever. */
  lastSaidAt(key: string): number | undefined {
    return this.lastSaid.get(key);
  }

  /** True while cues are waiting to be said. */
  get hasWaiting(): boolean {
    return this.queue.size > 0;
  }

  isBusy(now: number): boolean {
    return now < this.busyUntil;
  }

  /** The cue to say now, or null. Marks the throttler busy for the estimated speaking time. */
  next(now: number): CueRequest | null {
    for (const [k, { req, at }] of this.queue) {
      if (now - at > (req.maxDelayMs ?? 1500)) this.queue.delete(k);
    }
    if (this.isBusy(now) || now - this.lastEnd < this.opts.minGapMs || this.queue.size === 0) return null;
    let best: CueRequest | null = null;
    for (const { req } of this.queue.values()) if (!best || req.priority > best.priority) best = req;
    if (!best) return null;
    this.queue.delete(best.key);
    this.lastSaid.set(best.key, now);
    const dur = estimateSpeechMs(best.text, this.opts.msPerChar, this.rate);
    this.busyUntil = now + dur;
    this.lastEnd = now + dur;
    return best;
  }

  /**
   * Say this right now, skipping the queue, gap and cooldown (sequence calls are time-critical).
   * Anything waiting stays queued until it has been said.
   */
  sayNow(req: CueRequest, now: number): CueRequest {
    this.lastSaid.set(req.key, now);
    const dur = estimateSpeechMs(req.text, this.opts.msPerChar, this.rate);
    this.busyUntil = now + dur;
    this.lastEnd = now + dur;
    return req;
  }

  /** Call when the speech engine reports the cue finished (earlier or later than estimated). */
  done(now: number): void {
    this.busyUntil = now;
    this.lastEnd = now;
  }

  /** Forget the waiting cues that match (e.g. other faults once one was said this rep). */
  drop(match: (req: CueRequest) => boolean): void {
    for (const [k, { req }] of this.queue) if (match(req)) this.queue.delete(k);
  }

  /** Forget waiting cues (e.g. when pausing). Cooldown history is kept. */
  clearQueue(): void {
    this.queue.clear();
  }
}

/**
 * Speech start delay: the time from asking the browser to speak until it actually starts
 * (SpeechSynthesisUtterance "start" event). Varies a lot by device and voice (≈50–700 ms), so it
 * is measured live; the median of the last few is used.
 */
export class SpeechLatencyMeter {
  private samples: number[] = [];
  constructor(
    /** Used until something has been measured. */
    private readonly fallbackMs = 250,
    private readonly keep = 9,
  ) {}

  add(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0 || ms > 3000) return;
    this.samples.push(ms);
    if (this.samples.length > this.keep) this.samples.shift();
  }

  get measured(): boolean {
    return this.samples.length > 0;
  }

  get latencyMs(): number {
    if (this.samples.length === 0) return this.fallbackMs;
    const s = [...this.samples].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
  }
}
