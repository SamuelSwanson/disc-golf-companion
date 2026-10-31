/**
 * Guided Session wording. The phone never moves in a guided session, so every setup correction
 * asks the PERSON to move: step back, come closer, turn.
 */
import type { SetupIssue } from "../../../core/live";
import { setupText, type Facing } from "../../live-coach/lib/wording";

export type SessionView = "side" | "rear";

export const SESSION_VIEW_LABEL: Record<SessionView, string> = {
  side: "Side-on to the phone",
  rear: "Back to the phone",
};

/** Spoken once at the start: where to put the phone and how to stand. */
export const SESSION_PLACEMENT: Record<SessionView, string> = {
  side: "Prop the phone up at about hip height, then stand side-on to it, 5 to 8 metres away, so it sees you from the side as you throw.",
  rear: "Prop the phone up at about hip height, then stand 5 to 8 metres in front of it with your back to it, facing your target.",
};

/** Spoken at the start when the coach works out the view itself: either way round is fine. */
export const SESSION_PLACEMENT_AUTO =
  "Prop the phone up at about hip height, 5 to 8 metres away, then stand side-on to it, or with your back to it, facing your target.";

/** Said once, when the stance shows where the phone is. */
export function viewSeenLine(view: SessionView): string {
  return view === "side" ? "I can see you from the side." : "I can see you from behind.";
}

/** Said when the test throws show another view than the one in use (they're re-scored with it). */
export function viewFromThrowsLine(view: SessionView): string {
  return view === "side" ? "Those throws look side-on to the phone, so I'll score them that way." : "Those throws look like the phone is behind you, so I'll score them that way.";
}

/** Said when someone stands facing the phone before the test throws: `turn` is the turn line for the view wanted. */
export function facingPhoneLine(turn: string): string {
  return `You seem to be facing the phone. ${turn}`;
}

export function sessionSetupText(issue: SetupIssue, facing: Facing): { say: string; show: string } {
  switch (issue) {
    case "no-person":
      return { say: "I can't see you yet. Stand where you'll throw from.", show: "Step into the picture" };
    case "too-close":
      return { say: "You're too close. Take a few steps back.", show: "Too close: step back" };
    case "too-far":
      return { say: "You look small. Take a couple of steps toward the phone.", show: "Too far: come closer" };
    case "head-cut":
      return { say: "I can't see your head. Take a step back, or tilt the phone up a little.", show: "Head cut off: step back" };
    case "feet-cut":
      return { say: "I can't see your feet. Take a step back, or tilt the phone down a little.", show: "Feet cut off: step back" };
    case "target-mismatch":
      return { say: "Turn around so you face your target.", show: "Face your target" };
    default:
      return setupText(issue, facing, "full-body");
  }
}

export interface ThrowFeedbackInput {
  /** 0-based number of the scored throw within its set. */
  index: number;
  score: number;
  /** The throw's top coaching observation title, if any. */
  note: string | null;
  /** The previous scored throw's note in this set (to say "again" rather than repeat it). */
  previousNote: string | null;
  /** Retest throws: the before-drills session score to compare with. */
  beforeScore: number | null;
}

/** What the coach says after a scored throw: the score, a comparison on the retest, and one thing it saw. */
export function throwFeedback(f: ThrowFeedbackInput): string {
  let line = `Throw ${throwWord(f.index)}: ${f.score}`;
  if (f.beforeScore !== null) {
    const d = f.score - f.beforeScore;
    line += d === 0 ? `, the same as before` : d > 0 ? `, up from ${f.beforeScore}` : `, down from ${f.beforeScore}`;
  }
  line += ".";
  if (f.note) line += f.note === f.previousNote ? ` Again: ${lowerFirst(f.note)}.` : ` ${f.note}.`;
  return line;
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/** "right-hand backhand". */
export function playerWords(style: "backhand" | "forehand", handedness: "right" | "left"): string {
  return `${handedness}-hand ${style}`;
}

const ORDINAL = ["one", "two", "three", "four", "five"];
export function throwWord(i: number): string {
  return ORDINAL[i] ?? String(i + 1);
}
