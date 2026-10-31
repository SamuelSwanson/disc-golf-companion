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

/** Short on-screen name of a test-throw view ("Side view", "Back view"). */
export const SESSION_VIEW_NAME: Record<SessionView, string> = { side: "Side", rear: "Back" };

/** "from the side" / "from behind". */
export const VIEW_FROM: Record<SessionView, string> = { side: "from the side", rear: "from behind" };

/** The other test-throw view. */
export function otherView(v: SessionView): SessionView {
  return v === "side" ? "rear" : "side";
}

/** "3 from the side, then 3 from behind". */
export function legsPlan(legs: readonly SessionView[], perView: number): string {
  return legs.map((v) => `${perView} ${VIEW_FROM[v]}`).join(", then ");
}

/** Asks for the next test throw: "Side view, throw two". */
export function throwPrompt(view: SessionView, index: number): string {
  return `${SESSION_VIEW_NAME[view]} view, throw ${throwWord(index)}`;
}

/** Said when one view's test throws are done and the other view's come next (before the turn line). */
export function legDoneLine(done: SessionView, next: SessionView, scored: number, perView: number): string {
  const first = scored > 0 ? `That's the ${SESSION_VIEW_NAME[done].toLowerCase()} view done.` : `I couldn't score the throws ${VIEW_FROM[done]}, so let's move on.`;
  return `${first} Now ${perView} ${VIEW_FROM[next]}.`;
}

/** Said when the person still stands the old way after being asked to turn: that view is skipped. */
export function skipViewLine(stance: SessionView, skipped: SessionView): string {
  const still = stance === "side" ? "You still look side-on to the phone" : "You still seem to have your back to the phone";
  return `${still}, so let's skip the throws ${VIEW_FROM[skipped]}.`;
}

/** "62 out of 100: 58 from the side, 66 from behind." The views only when there are two. */
export function scoreWithViews(score: number, views: Partial<Record<SessionView, { score: number | null }>>): string {
  const parts = (["side", "rear"] as const).flatMap((v) => (views[v]?.score != null ? [`${views[v]!.score} ${VIEW_FROM[v]}`] : []));
  return parts.length > 1 ? `${score} out of 100: ${parts.join(", ")}` : `${score} out of 100`;
}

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
  /** Retest throws: the before-drills score from the same view, to compare with. */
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
