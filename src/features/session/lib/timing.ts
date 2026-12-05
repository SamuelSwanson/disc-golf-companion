/** The Guided Session's counts and waits, in one place so they are easy to tune (see docs/GUIDED-SESSION.md). */
import { MAX_THROW_CLIP_MS } from "../../../core/session";
import type { SessionView } from "./wording";

/** Scored test throws per camera view: a test set is this many side-on, then as many from behind (or the other way round). */
export const TEST_THROWS = 3;
/** The views every test set is filmed from. The phone never moves: the person turns between them. */
export const TEST_VIEWS: readonly SessionView[] = ["side", "rear"];
/** Give up on a view after this many tries (unscorable throws don't count toward the 3). */
export const MAX_ATTEMPTS = 6;
/** How much camera history is kept while test throws are collected: the longest clip (clipWindow) plus a margin. */
export const RING_KEEP_MS = MAX_THROW_CLIP_MS + 500;
/** After the plan (spoken commands on): how long to wait for "drill two" before starting drill one. */
export const DRILL_CHOICE_MS = 6000;
/** Setup waits this long for a turn the coach asked for, then carries on anyway (the guess may be wrong). */
export const TURN_WAIT_MS = 8000;
/** After the setup's own instructions, how long the person gets to turn before a stance that doesn't match is pointed out. */
export const TURN_GRACE_MS = 3000;
/** Auto view: once setup is otherwise done, it waits this long for the stance to show the view (else the throws decide). */
export const VIEW_SETTLE_MS = 4000;
