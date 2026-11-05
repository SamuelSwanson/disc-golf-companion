/**
 * Guided Session wording. The phone never moves in a guided session, so every setup correction
 * asks the PERSON to move: step back, come closer, turn.
 *
 * The quiet coach (issue #53): the voice only says what to do now, in a few words ("Throw two.",
 * "Turn your back to me."). Scores, reasons and detail are `show` text for the screen.
 */
import type { SetupIssue } from "../../../core/live";
import type { Spoken } from "../../../core/session";
import { setupText, type Facing } from "../../live-coach/lib/wording";

export type { Spoken };

/** A line said and shown as is, or (with `show`) said short and shown in full. */
export function line(say: string, show = say): Spoken {
  return { say, show };
}

/** Shown on screen only, never said. */
export function shown(show: string): Spoken {
  return { say: "", show };
}

export type SessionView = "side" | "rear";

export const SESSION_VIEW_LABEL: Record<SessionView, string> = {
  side: "Side-on to the phone",
  rear: "Back to the phone",
};

/** Shown at the start: where to put the phone and how to stand. */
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

/** Spoken at the start, while the person is still at the phone (the placement is shown in full). */
export const SESSION_PLACEMENT_SAY: Record<SessionView | "auto", string> = {
  auto: "Prop the phone up, then step back.",
  side: "Prop the phone up. Stand side-on.",
  rear: "Prop the phone up. Back to it.",
};

/** Shown with the next test throw: "Side view, throw two". */
export function throwPrompt(view: SessionView, index: number): string {
  return `${SESSION_VIEW_NAME[view]} view, throw ${throwWord(index)}`;
}

/** Says the next test throw: "Throw two." */
export function throwCall(index: number): string {
  return `Throw ${throwWord(index)}.`;
}

/** Shown when one view's test throws are done and the other view's come next (the turn line is said). */
export function legDoneLine(done: SessionView, next: SessionView, scored: number, perView: number): string {
  const first = scored > 0 ? `That's the ${SESSION_VIEW_NAME[done].toLowerCase()} view done.` : `I couldn't score the throws ${VIEW_FROM[done]}, so let's move on.`;
  return `${first} Now ${perView} ${VIEW_FROM[next]}.`;
}

/** When the person still stands the old way after being asked to turn: that view is skipped. */
export function skipViewLine(stance: SessionView, skipped: SessionView): Spoken {
  const still = stance === "side" ? "You still look side-on to the phone" : "You still seem to have your back to the phone";
  return line(`Skipping the ${SESSION_VIEW_NAME[skipped].toLowerCase()} view.`, `${still}, so let's skip the throws ${VIEW_FROM[skipped]}.`);
}

/** Asks which drill to start with: "Drill one or two?" */
export function drillChoiceLine(n: number): Spoken {
  const words = Array.from({ length: n }, (_, i) => throwWord(i));
  const say = `Drill ${words.slice(0, -1).join(", ")} or ${words.at(-1)}?`;
  return line(say, `Say ${words.map((w) => `drill ${w}`).join(" or ")}, or I'll start with drill one.`);
}

/** "62 out of 100: 58 from the side, 66 from behind." The views only when there are two. */
export function scoreWithViews(score: number, views: Partial<Record<SessionView, { score: number | null }>>): string {
  const parts = (["side", "rear"] as const).flatMap((v) => (views[v]?.score != null ? [`${views[v]!.score} ${VIEW_FROM[v]}`] : []));
  return parts.length > 1 ? `${score} out of 100: ${parts.join(", ")}` : `${score} out of 100`;
}

/** Shown at the start when the coach works out the view itself: either way round is fine. */
export const SESSION_PLACEMENT_AUTO =
  "Prop the phone up at about hip height, 5 to 8 metres away, then stand side-on to it, or with your back to it, facing your target.";

/** Once, when the stance shows where the phone is: said with the first throw ("Side on. Throw one."). */
export function viewSeenLine(view: SessionView): Spoken {
  return view === "side" ? line("Side on.", "I can see you from the side.") : line("From behind.", "I can see you from behind.");
}

/** Shown when the test throws show another view than the one in use (they're re-scored with it). */
export function viewFromThrowsLine(view: SessionView): string {
  return view === "side" ? "Those throws look side-on to the phone, so I'll score them that way." : "Those throws look like the phone is behind you, so I'll score them that way.";
}

/** Someone stands facing the phone before the test throws: `turn` is the turn line for the view wanted. */
export function facingPhoneLine(turn: Spoken): Spoken {
  return line(turn.say, `You seem to be facing the phone. ${turn.show}`);
}

export function sessionSetupText(issue: SetupIssue, facing: Facing): Spoken {
  switch (issue) {
    case "no-person":
      return { say: "Step into the picture.", show: "Step into the picture" };
    case "too-close":
      return { say: "Step back.", show: "Too close: step back" };
    case "too-far":
      return { say: "Come closer.", show: "Too far: come closer" };
    case "head-cut":
      return { say: "Step back.", show: "Head cut off: step back, or tilt the phone up" };
    case "feet-cut":
      return { say: "Step back.", show: "Feet cut off: step back, or tilt the phone down" };
    case "target-mismatch":
      return { say: "Face your target.", show: "Face your target" };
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

/** Shown after a scored throw (the voice only asks for the next one): the score, a comparison on the retest, and one thing it saw. */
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
