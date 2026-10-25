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
  /** Go to drill `index` (0-based). */
  | { kind: "drill"; index: number }
  /** Run the current (or just-finished) drill again. */
  | { kind: "again" }
  | { kind: "player"; style?: ThrowStyle; handedness?: Handedness };

type SimpleKind = Exclude<SessionCommand["kind"], "drill" | "player">;

/** Phrases per command, checked in this order (whole words, anywhere in what was heard). */
const PHRASES: [SimpleKind, RegExp][] = [
  ["missed", /\b(you missed( (it|that|my throw))?|missed (it|that|my throw)|score (it|that|the last( few)? seconds))\b/],
  // "Say that again" is about the coach's words; a bare "again" / "one more" is about the drill.
  ["repeat", /\b(say (it|that) again|again please|what did you say|pardon)\b/],
  ["again", /\b(one more( time| round| set| go)?|another (one|round|set|go)|do (it|that|the drill) again|go again|again)\b/],
  ["next", /\b(next( drill| one)?|skip( (it|this|that|drill))?|move on|i'?m done|done)\b/],
  ["repeat", /\brepeat\b/],
  // "Stop" pauses: ending the whole session by accident would be worse.
  ["pause", /\b(pause|hold on|wait|stop)\b/],
  ["resume", /\b(resume|continue|carry on|keep going|go on|i'?m back)\b/],
  ["finish", /\b(finish(ed)?|end( the)? session|that'?s enough|quit)\b/],
];

/** What the person said → a command, or null when it isn't one (most speech isn't). */
export function parseCommand(heard: string): SessionCommand | null {
  // Digits stay: recognition often writes "drill 2".
  const t = ` ${heard.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim()} `;
  // Hand and style corrections ("no, I'm left-handed", "it's a forehand").
  const style: ThrowStyle | undefined = /\bforehand\b|\bside ?arm\b/.test(t) ? "forehand" : /\bback ?hand\b/.test(t) ? "backhand" : undefined;
  const handedness: Handedness | undefined = /\b(left[- ]?hand(ed)?|lefty|left)\b/.test(t) ? "left" : /\b(right[- ]?hand(ed)?|righty|right)\b/.test(t) ? "right" : undefined;
  if (style || (handedness && /\bhand(ed)?\b|\blefty\b|\brighty\b/.test(t))) return { kind: "player", style, handedness };
  // "Drill two", "number 2", "the second one", "second drill" (but not "wait a second, one more").
  const pick = /\b(?:drill|number) (one|two|three|1|2|3)\b/.exec(t) ?? /\bthe (first|second|third)(?: one| drill)?\b/.exec(t) ?? /\b(first|second|third) drill\b/.exec(t);
  if (pick) return { kind: "drill", index: DRILL_WORDS[pick[1]!]! };
  for (const [kind, re] of PHRASES) if (re.test(t)) return { kind };
  return null;
}

const DRILL_WORDS: Record<string, number> = { one: 0, two: 1, three: 2, "1": 0, "2": 1, "3": 2, first: 0, second: 1, third: 2 };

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
