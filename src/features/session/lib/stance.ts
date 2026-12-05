/**
 * Setup decisions of the Guided Session that depend only on values, not on the camera or the voice:
 * does the person's stance match the view this part needs, and may setup end yet? The controller
 * keeps the state (stance, timers) and asks these.
 */
import type { LiveView } from "../../../core/live";
import { VIEW_SETTLE_MS } from "./timing";

/**
 * The person clearly stands another way than this part needs. With the view left to the coach
 * (`autoView`) only facing the phone counts: a side or rear stance becomes the view instead.
 */
export function stanceMismatch(stance: LiveView | null, wanted: LiveView, autoView: boolean): boolean {
  if (stance === null || stance === wanted) return false;
  return !(autoView && stance !== "front");
}

export interface SetupEndInput {
  now: number;
  /** When setup first looked otherwise done (set by the caller on its first check). */
  readyAt: number;
  /** The coach is waiting for a turn until this time. */
  holdUntil: number;
  /** The coach is still talking or has a line waiting. */
  coachBusy: boolean;
  mismatch: boolean;
  /** The coach has already asked for the turn. */
  turnAsked: boolean;
  /** The view is left to the coach. */
  autoView: boolean;
  /** The stance has already shown the view. */
  viewSettled: boolean;
}

/**
 * Setup is otherwise done. It waits while the coach talks or waits for a turn, while the stance
 * doesn't match until the coach has asked for the turn, and (view left to the coach) a moment for the
 * stance to show the view.
 */
export function setupMayEnd(i: SetupEndInput): boolean {
  if (i.now < i.holdUntil || i.coachBusy) return false;
  if (i.mismatch && !i.turnAsked) return false;
  return !i.autoView || i.viewSettled || i.now - i.readyAt >= VIEW_SETTLE_MS;
}
