/**
 * Guided Session — hands-free control (issue #51): spoken commands and a raise-your-hand gesture.
 * Pure: speech recognition and the camera live in the browser code.
 */
import { median } from "../live/classify";
import { frameBodyScale, reliable } from "../live/metrics";
import { LM, type Handedness, type Landmark, type ThrowStyle } from "../pose/types";

export type SessionCommand =
  | { kind: "next" }
  | { kind: "repeat" }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "finish" }
  | { kind: "missed" }
  | { kind: "player"; style?: ThrowStyle; handedness?: Handedness };

/** Phrases per command, checked in this order (whole words, anywhere in what was heard). */
const PHRASES: [SessionCommand["kind"], RegExp][] = [
  ["missed", /\b(you missed( (it|that|my throw))?|missed (it|that|my throw)|score (it|that|the last( few)? seconds))\b/],
  ["next", /\b(next( drill| one)?|skip( (it|this|that|drill))?|move on|i'?m done|done)\b/],
  ["repeat", /\b(repeat|say (it|that) again|again please|what did you say|pardon)\b/],
  // "Stop" pauses: ending the whole session by accident would be worse.
  ["pause", /\b(pause|hold on|wait|stop)\b/],
  ["resume", /\b(resume|continue|carry on|keep going|go on|i'?m back)\b/],
  ["finish", /\b(finish(ed)?|end( the)? session|that'?s enough|quit)\b/],
];

/** What the person said → a command, or null when it isn't one (most speech isn't). */
export function parseCommand(heard: string): SessionCommand | null {
  const t = ` ${heard.toLowerCase().replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim()} `;
  // Hand and style corrections ("no, I'm left-handed", "it's a forehand").
  const style: ThrowStyle | undefined = /\bforehand\b|\bside ?arm\b/.test(t) ? "forehand" : /\bback ?hand\b/.test(t) ? "backhand" : undefined;
  const handedness: Handedness | undefined = /\b(left[- ]?hand(ed)?|lefty|left)\b/.test(t) ? "left" : /\b(right[- ]?hand(ed)?|righty|right)\b/.test(t) ? "right" : undefined;
  if (style || (handedness && /\bhand(ed)?\b|\blefty\b|\brighty\b/.test(t))) return { kind: "player", style, handedness };
  for (const [kind, re] of PHRASES) if (re.test(t)) return { kind } as SessionCommand;
  return null;
}

export const GESTURE_PARAMS = {
  /** The wrist must be this far above the nose (body heights): clearly above the head. */
  aboveNoseBh: 0.12,
  /** …for this long. */
  holdMs: 900,
  /** After a gesture, the hand must come down before another one counts. */
  lowerBelowNoseBh: 0.02,
} as const;

/**
 * "Raise a hand above your head and hold it" = next. Fires once per raise; the hand has to come
 * down again before the next one. Throws and drills keep the hands below the head, so a held
 * raise is a deliberate signal.
 */
export class HandRaiseGesture {
  private since: number | null = null;
  private armed = true;
  private scales: number[] = [];

  constructor(private aspect: number) {}

  setAspect(aspect: number): void {
    this.aspect = aspect;
  }

  step(l: Landmark[] | null, t: number): boolean {
    const P = GESTURE_PARAMS;
    const nose = reliable(l, LM.nose);
    const s = frameBodyScale(l, this.aspect, "upper-body");
    if (s !== null) {
      this.scales.push(s);
      if (this.scales.length > 30) this.scales.shift();
    }
    const bh = median(this.scales);
    if (!nose || bh === null) {
      this.since = null;
      return false;
    }
    const wrists = [reliable(l, LM.leftWrist), reliable(l, LM.rightWrist)].filter((w) => w !== null);
    const highest = wrists.length ? Math.min(...wrists.map((w) => w.y)) : null;
    if (highest === null) {
      this.since = null;
      return false;
    }
    const above = (nose.y - highest) / bh;
    if (!this.armed) {
      if (above < P.lowerBelowNoseBh) this.armed = true;
      return false;
    }
    if (above < P.aboveNoseBh) {
      this.since = null;
      return false;
    }
    this.since ??= t;
    if (t - this.since < P.holdMs) return false;
    this.since = null;
    this.armed = false;
    return true;
  }

  reset(): void {
    this.since = null;
    this.armed = true;
  }
}
