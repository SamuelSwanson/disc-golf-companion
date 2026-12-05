/**
 * What the coach has just said, so its own voice coming back through the microphone (no earbuds)
 * isn't taken for a command. Pure apart from the clock, which is passed in.
 */
import { estimateSpeechMs } from "../../../core/live";

/** Recognition results can arrive this long after the speech they heard. */
export const ECHO_GRACE_MS = 1500;
/** How many recent lines are remembered (recognition can join several lines into one result). */
const KEEP_LINES = 4;

const norm = (x: string) => x.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();

export class SpeechMemory {
  private recent: string[] = [];
  /** When the coach's speech is expected to end (or did end), on the caller's clock. */
  private endsAt = 0;

  /** A line is about to be spoken: remember it and assume the usual speaking time until it really ends. */
  said(text: string, rate: number, now: number): void {
    this.recent.push(text);
    if (this.recent.length > KEEP_LINES) this.recent.shift();
    this.endsAt = now + estimateSpeechMs(text, undefined, rate);
  }

  /** The speech really ended (cancelled speech never reports it, so `said`'s estimate stands then). */
  ended(now: number): void {
    this.endsAt = now;
  }

  /**
   * Is `heard` the coach's own voice? Whole words only ("pause" isn't an echo of "Paused"). Phrases
   * of 3+ words are always ignored when they match; shorter ones only while the coach speaks or just
   * after, because a person answering a prompt is heard about 2 s after the coach stopped.
   */
  isOwnVoice(heard: string, now: number): boolean {
    const h = norm(heard);
    if (!h) return false;
    const said = norm(this.recent.join(" "));
    const echo = h.split(" ").length >= 3 || now < this.endsAt + ECHO_GRACE_MS;
    return echo && ` ${said} `.includes(` ${h} `);
  }
}
