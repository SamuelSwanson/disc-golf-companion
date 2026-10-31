/**
 * Guided Session — guessing the throwing hand, the style (backhand / forehand) and the target
 * direction from one measured throw, so nobody has to fill in a form (issue #49).
 *
 * - Throwing hand: the wrist with the higher peak speed.
 * - Target direction (side view): the way the throwing wrist moves at its fastest (≈ release).
 * - Style: the lead (plant) foot at release. Backhand plants the throwing-side foot, forehand the
 *   other one (core/pose/sides). Comparing hand and foot SIDES also survives the pose model
 *   swapping a whole body's left and right labels, which flips both together.
 *   Side view: the lead foot is the ankle further toward the target. Rear view: the one further
 *   from the camera (higher in the picture), a weaker cue.
 *
 * Pure. Thresholds are hand-picked placeholders, untested on real throws.
 */
import { median } from "../live/classify";
import { frameBodyScale, reliable } from "../live/metrics";
import { LM, type CameraView, type Handedness, type Landmark, type PoseFrame, type TargetDirection, type ThrowStyle } from "../pose/types";

export const GUESS_PARAMS = {
  /** The throwing wrist's peak speed must beat the other's by this factor to be sure of the hand. */
  handRatio: 1.3,
  /** Lead foot must be ahead of the other by this much (body heights) at release. */
  sideFootGapBh: 0.08,
  /** Rear view: how much higher in the picture the lead ankle must be (body heights). */
  rearFootGapBh: 0.04,
  /** Frames either side of the peak averaged for direction and foot position. */
  around: 2,
  /** A wrist moving further than this between frames is a tracking glitch. */
  maxStepBh: 1.5,
} as const;

export interface ThrowerGuess {
  handedness: Handedness;
  style: ThrowStyle;
  /** Side view: image-left / image-right; rear view: away-from-camera. */
  targetDirection: TargetDirection;
  /** "high" only when both the hand and the foot cue are clear. */
  confidence: "high" | "low";
  /** Plain reasons a guess is low-confidence. */
  doubts: string[];
}

const WRIST = { left: LM.leftWrist, right: LM.rightWrist } as const;
const ANKLE = { left: LM.leftAnkle, right: LM.rightAnkle } as const;

export function guessThrower(frames: readonly PoseFrame[], view: CameraView, aspect: number): ThrowerGuess | null {
  const P = GUESS_PARAMS;
  // Nose-to-ankle when the face is seen, else leg / torso length (from behind the nose is often faint).
  const bh = median(frames.map((f) => frameBodyScale(f.landmarks, aspect, "full-body")).filter((x): x is number => x !== null));
  if (bh === null) return null;

  // Peak speed per wrist (body heights per second) and the frame it happened at.
  const peak = { left: { v: 0, i: -1 }, right: { v: 0, i: -1 } };
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]!, b = frames[i]!;
    const dt = (b.timeMs - a.timeMs) / 1000;
    if (dt <= 0) continue;
    for (const side of ["left", "right"] as const) {
      const p = reliable(a.landmarks, WRIST[side], 0.3), q = reliable(b.landmarks, WRIST[side], 0.3);
      if (!p || !q) continue;
      const step = Math.hypot((q.x - p.x) * aspect, q.y - p.y) / bh;
      if (step > P.maxStepBh) continue;
      if (step / dt > peak[side].v) peak[side] = { v: step / dt, i };
    }
  }
  const hand: Handedness = peak.right.v >= peak.left.v ? "right" : "left";
  const other: Handedness = hand === "right" ? "left" : "right";
  const at = peak[hand].i;
  if (at < 0) return null;
  const doubts: string[] = [];
  if (peak[hand].v < peak[other].v * P.handRatio) doubts.push("Both hands moved about as fast.");

  const window = frames.slice(Math.max(0, at - P.around), at + P.around + 1);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

  // Target direction: which way the throwing wrist travels at its fastest.
  let targetDirection: TargetDirection = "away-from-camera";
  let dir: 1 | -1 = 1;
  if (view !== "rear") {
    const first = window.map((f) => reliable(f.landmarks, WRIST[hand], 0.3)).find((p) => p);
    const last = [...window].reverse().map((f) => reliable(f.landmarks, WRIST[hand], 0.3)).find((p) => p);
    dir = first && last && last.x < first.x ? -1 : 1;
    targetDirection = dir === 1 ? "image-right" : "image-left";
  }

  // Lead foot at release: + means the LEFT ankle leads.
  const leftLead = mean(
    window.flatMap((f) => {
      const l = f.landmarks as Landmark[] | null;
      const la = reliable(l, ANKLE.left, 0.3), ra = reliable(l, ANKLE.right, 0.3);
      if (!la || !ra) return [];
      return [view === "rear" ? (ra.y - la.y) / bh : ((la.x - ra.x) * aspect * dir) / bh];
    }),
  );
  if (leftLead === null) return null;
  const gap = view === "rear" ? P.rearFootGapBh : P.sideFootGapBh;
  if (Math.abs(leftLead) < gap) doubts.push("Couldn't tell which foot was in front at release.");
  if (view === "rear") doubts.push("From behind, the front foot is hard to judge.");
  const lead: Handedness = leftLead > 0 ? "left" : "right";

  return { handedness: hand, style: lead === hand ? "backhand" : "forehand", targetDirection, confidence: doubts.length ? "low" : "high", doubts };
}

/**
 * One answer from several throws: the most common hand and style; confident only if a confident
 * majority agrees. An unsure guess counts as half a vote: from behind every guess is unsure, so
 * three of those mustn't outvote three clear side-on throws.
 */
export function combineGuesses(guesses: readonly (ThrowerGuess | null)[]): ThrowerGuess | null {
  const gs = guesses.filter((g): g is ThrowerGuess => g !== null);
  if (gs.length === 0) return null;
  const vote = (g: ThrowerGuess) => (g.confidence === "high" ? 1 : 0.5);
  const votes = (xs: readonly ThrowerGuess[]) => xs.reduce((s, g) => s + vote(g), 0);
  const key = (g: ThrowerGuess) => `${g.handedness}-${g.style}`;
  const counts = new Map<string, ThrowerGuess[]>();
  for (const g of gs) counts.set(key(g), [...(counts.get(key(g)) ?? []), g]);
  const [best] = [...counts.values()].sort((a, b) => votes(b) - votes(a) || b.length - a.length);
  const winner = best!;
  const sure = votes(winner) * 2 > votes(gs) && winner.some((g) => g.confidence === "high");
  const shown = [...winner].reverse().find((g) => g.confidence === "high") ?? winner[winner.length - 1]!;
  return { ...shown, confidence: sure ? "high" : "low", doubts: sure ? [] : [...new Set(gs.flatMap((g) => g.doubts))] };
}
