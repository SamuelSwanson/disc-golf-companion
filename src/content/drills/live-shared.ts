/**
 * Live Coach pieces shared by several script files (live-scripts-*.ts, rear-view.ts): thresholds
 * taken from IDEAL_RANGES, step detectors, and the rear-view (camera behind you, on the target line)
 * placements and checks. Thresholds are PLACEHOLDERS unless they come from IDEAL_RANGES.
 * See docs/LIVE-COACH-AUTHORING.md.
 */
import { IDEAL_RANGES, type Band } from "../../core/measurements/idealRanges";
import type { Framing, PoseCondition } from "../../core/live/types";
import type { Drill } from "../schema";

type LiveScript = NonNullable<Drill["live"]>;
export type LiveCheck = LiveScript["checks"][number];
export type SequenceStep = NonNullable<LiveScript["sequence"]>["steps"][number];
export type IdealKey = keyof typeof IDEAL_RANGES;

// ---------------------------------------------------------------------------------------------
// Thresholds from IDEAL_RANGES
// ---------------------------------------------------------------------------------------------

/** Amber width that never reaches past the range's watch band (the narrower side wins). */
export function watchMargin(key: IdealKey): number {
  const r = IDEAL_RANGES[key];
  const t: Band = r.target, w: Band = r.watch;
  const m: number[] = [];
  if (t.min !== undefined && w.min !== undefined) m.push(t.min - w.min);
  if (t.max !== undefined && w.max !== undefined) m.push(w.max - t.max);
  return m.length ? Math.min(...m) : 0;
}

/** Link a check to an ideal range. `pass` / `warnMargin` are only the fallback for styles the range doesn't cover. */
export function ideal(key: IdealKey): { idealRangeId: IdealKey; pass: Band; warnMargin: number } {
  return { idealRangeId: key, pass: { ...IDEAL_RANGES[key].target }, warnMargin: watchMargin(key) };
}

/** Only the lower limit of an ideal range (used where the upper limit can't apply, e.g. slow coached tempo). */
export function idealLowerLimit(key: IdealKey): { pass: Band; warnMargin: number } {
  const r = IDEAL_RANGES[key];
  return { pass: { min: r.target.min }, warnMargin: (r.target.min ?? 0) - (r.watch.min ?? r.target.min ?? 0) };
}

// ---------------------------------------------------------------------------------------------
// Step detectors (PLACEHOLDER values, untested on real sessions)
// ---------------------------------------------------------------------------------------------

/** Still: the hips have stopped travelling (finish held). Works in every view. */
export const HOLD_STILL = { source: "hip-position", transform: "abs-rate", max: 0.06, hysteresis: 0.03, holdMs: 1000 } as const satisfies PoseCondition;
/** Side view: side-on hips face the phone and look wide; they look narrower as they open. */
export const HIPS_OPEN_SIDE = { source: "hip-width", transform: "rate", max: -0.08, hysteresis: 0.03, holdMs: 100 } as const satisfies PoseCondition;
/** Rear (or front) view: side-on hips look narrow and widen as they open. */
export const HIPS_OPEN_REAR = { source: "hip-width", transform: "rate", min: 0.08, hysteresis: 0.03, holdMs: 100 } as const satisfies PoseCondition;
/** Feet together before the rep (from the side; from behind the feet also look close together). */
export const FEET_TOGETHER = { source: "stride-width", max: 0.18, hysteresis: 0.03, holdMs: 500 } as const satisfies PoseCondition;

/** Rear view: the plant foot is down across the line (wide on purpose: a check judges the angle). */
export const PLANT_DOWN_REAR = { source: "plant-foot-direction", min: 50, max: 170, hysteresis: 8, holdMs: 250 } as const satisfies PoseCondition;
/**
 * Rear view start position: facing the target, so the plant toe points up the line. Needed when
 * step 1 is the plant: from behind, a side-on start would already look like a plant.
 */
export const FACING_TARGET_FEET_REAR = { source: "plant-foot-direction", max: 40, hysteresis: 8, holdMs: 500 } as const satisfies PoseCondition;
/** Rear view: the disc held in front of the chest (on the chest side of the target line). */
export const DISC_AT_CHEST_REAR = { source: "disc-line", max: -0.06, hysteresis: 0.02, holdMs: 500 } as const satisfies PoseCondition;
/** Rear view reach-back: the throwing hand has come back onto the target line (or past it). */
export const REACH_TO_LINE_REAR = { source: "disc-line", min: -0.03, hysteresis: 0.02, holdMs: 0 } as const satisfies PoseCondition;
/** Rear view: the shoulders have started opening toward the target. */
export const SHOULDERS_OPEN_REAR = { source: "facing-target", min: 30, hysteresis: 8, holdMs: 0 } as const satisfies PoseCondition;

// ---------------------------------------------------------------------------------------------
// Sequence steps
// ---------------------------------------------------------------------------------------------

/**
 * "Reach back" sequence step (side view, needs the target side). Owner: full reach-back is a split
 * second, so it is a pass-through step with no hold: the next call follows straight away.
 * `rear`: also coach it from behind, where the hand coming back onto the target line counts.
 */
export function reachBackStep(timeoutMs = 4000, opts: { rear?: boolean } = {}): SequenceStep {
  return {
    id: "reach-back",
    cue: "Reach back",
    passThrough: true, // full reach-back is a split second: never pause on it
    reCue: "Reach back a bit further",
    detect: { source: "hand-forward", max: -0.3, hysteresis: 0.06, holdMs: 0 },
    ...(opts.rear ? { detectByView: { rear: REACH_TO_LINE_REAR } } : {}),
    timeoutMs,
  };
}

/** Rear-view sequence for the plant drills: facing the target → step and plant → fire the hips → hold the finish. */
export function rearPlantSequence(): NonNullable<LiveScript["sequence"]> {
  return {
    ready: FACING_TARGET_FEET_REAR,
    readyCue: "Feet together, facing the target.",
    restMs: 2000,
    defaultTempo: "slow",
    steps: [
      { id: "plant", cue: "Step in. Land first.", reCue: "Plant the foot across the line.", detect: PLANT_DOWN_REAR, timeoutMs: 5000 },
      { id: "hips", cue: "Plant, then fire the hips", reCue: "Turn the hips to the target.", detect: HIPS_OPEN_REAR, timeoutMs: 4000 },
      { id: "finish", cue: "Hold your finish", reCue: "Hold still in your finish.", detect: HOLD_STILL, timeoutMs: 4000 },
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Rear view: placement and wording
// ---------------------------------------------------------------------------------------------

const REAR_PLACEMENT: Record<Framing, string> = {
  "upper-body":
    "Put the phone behind you on your target line, looking toward the target, 3 to 5 metres back, at about chest height. It only needs to see you from the head to the hips.",
  "full-body":
    "Put the phone behind you on your target line, looking toward the target, 5 to 7 metres back, at about hip height, so your whole body from head to feet is in the picture.",
  "lower-body":
    "Put the phone behind you on your target line, looking toward the target, 3 to 5 metres back, at about knee height. It only needs to see you from the hips down.",
};

/** Where the phone goes for a rear view with this framing (spoken and shown). */
export function rearPlacement(framing: Framing): string {
  return REAR_PLACEMENT[framing];
}

/** A drill-text line naming the partner drill filmed from the other camera, and what it checks. */
export function partnerLine(camera: "side" | "rear", partnerName: string, checks: string): string {
  const where = camera === "side" ? "with the phone at your side" : "with the phone behind you";
  return `Partner drill ${where}: ${partnerName}. It checks ${checks}. Do both, so this skill is checked from both cameras.`;
}

/** Closing sentence for every rear view's `limits`. */
export const REAR_LIMITS_NOTE =
  "From behind, the pose model sometimes mixes up your left and right; then a reading can flip, so treat a single odd result with care. All numbers are estimates.";

// ---------------------------------------------------------------------------------------------
// Checks shared by several drills
// ---------------------------------------------------------------------------------------------

/**
 * Plant → hips fire, from behind (side-on hips look narrow and widen as they open). "full" = the
 * whole ideal range, for real-speed reps; "lower" = only its lower limit, for coached sequences,
 * where the coach's pause stretches the gap.
 */
export function hipsAfterPlantCheck(limit: "full" | "lower"): LiveCheck {
  const full = limit === "full";
  return {
    id: "hips-after-plant",
    label: full ? "Plant, then hips" : "Hips not before the plant",
    measures:
      "Time from the plant (foot stops moving) to the hips starting to open (hip line starts widening quickly), in milliseconds; negative means the hips went first. Rear view only: side-on hips look narrow from behind and widen clearly as they open." +
      (full ? "" : " Only the lower limit of the ideal range is used, because the coach's pause makes the gap long at slow tempo."),
    measure: { kind: "gap", from: "plant", to: "hip-turn-start" },
    ...(full ? ideal("plant-to-hips-fire") : idealLowerLimit("plant-to-hips-fire")),
    views: ["rear"],
    cues: {
      belowMin: ["Hips opened before the plant. Land first.", "Land first, then fire the hips."],
      ...(full ? { aboveMax: ["Plant, then fire the hips. Don't wait.", "Let the hips go right after the plant."] } : {}),
      pass: ["Good. Plant, then hips.", full ? "Nice timing." : "Nice order."],
      fixed: full ? "Better timing." : "Better, plant first.",
      cantSee: "I couldn't time the hips on that one.",
    },
    tryDrillId: "fire-hips-pull-through",
  };
}

/** Hips start before the shoulders, from behind. "full" = real-speed reps; "lower" = coached sequences. */
export function hipsBeforeShouldersCheck(limit: "full" | "lower"): LiveCheck {
  const full = limit === "full";
  return {
    id: "hips-before-shoulders",
    label: "Hips start before shoulders",
    measures:
      "Time from the hips starting to open to the shoulders starting to open, in milliseconds; zero or negative means they turned together or the shoulders went first. Rear view only: from behind, side-on hips and shoulders look narrow and visibly widen as they open." +
      (full ? "" : " Only the lower limit of the ideal range is used, because the coach's pauses stretch the gap."),
    measure: { kind: "gap", from: "hip-turn-start", to: "shoulder-turn-start" },
    ...(full ? ideal("hips-before-shoulders") : idealLowerLimit("hips-before-shoulders")),
    views: ["rear"],
    cues: {
      belowMin: ["Hips and shoulders turned together. Hips first.", "Let the hips go first. Shoulders follow.", "The shoulders led. Start with the hips."],
      ...(full ? { aboveMax: ["Let the shoulders follow the hips straight away.", "Hips first, then the shoulders right after."] } : {}),
      pass: ["Hips first. Nice.", "Good order: hips, then shoulders."],
      fixed: "Better, the hips led.",
      cantSee: "I couldn't time your turn that time.",
    },
    tryDrillId: "hips-lead-rotations",
  };
}

/** Plant foot direction in the first 0.1 s after landing, the ideal range (rear view). */
export const PLANT_FOOT_CLOSED_CHECK: LiveCheck = {
  id: "plant-foot-closed",
  label: "Plant foot across the line",
  measures:
    "Angle between the plant foot (heel to toe) and the target line in the first 0.1 s after landing: 90° is perpendicular, more is closed (toe away from the target). Rear view only: from behind the foot's sideways direction is seen at full size.",
  measure: { kind: "value", source: "plant-foot-direction", aggregate: "median" },
  window: { from: "plant", to: "plant", endOffsetMs: 100 },
  ...ideal("plant-foot-angle"),
  views: ["rear"],
  cues: {
    belowMin: ["Turn the plant toe away from the target.", "Land with the toe across the line."],
    aboveMax: ["Ease the toe back toward square.", "That's very closed. Square it up a little."],
    pass: ["Good plant foot.", "Foot across the line, nice."],
    fixed: "Better, the foot is across the line.",
    cantSee: "I can't see your plant foot clearly from here.",
  },
  tryDrillId: "closed-plant-step-throughs",
};

/** Elbow ahead of the chest line, seen from behind (where Video Analysis sees it best). */
export const ELBOW_AHEAD_REAR_CHECK: LiveCheck = {
  id: "elbow-ahead-rear",
  label: "Elbow ahead of chest line",
  measures:
    "Angle at the throwing shoulder between the line to the other shoulder and the upper arm (below about 90° is shoulder collapse). Rear view: once your back turns toward the phone, the chest line and upper arm are both seen face-on. While your shoulders still look edge-on the coach doesn't read it.",
  measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "median" },
  ...ideal("shoulder-arm-angle"),
  views: ["rear"],
  cues: {
    belowMin: ["Keep the elbow ahead.", "Elbow first. Lead with it.", "Keep the elbow in front of your chest line."],
    pass: ["Elbow ahead. Nice.", "Good pocket."],
    fixed: "That's it, elbow ahead.",
    cantSee: "I couldn't see your arm angle from behind that time.",
  },
  tryDrillId: "elbow-ahead-pull-throughs",
};

/** Elbow up and away from the body, seen from behind. */
export const ELBOW_UP_AWAY_REAR_CHECK: LiveCheck = {
  id: "elbow-up-away-rear",
  label: "Elbow up and away",
  measures:
    "Angle at the throwing shoulder between the torso (shoulder to hip) and the upper arm; about 90° means up and away, much less means hugging. Rear view: this angle is in the body's front plane, which the phone sees face-on once your back turns toward it.",
  measure: { kind: "value", source: "arm-torso-angle", aggregate: "median" },
  ...ideal("arm-torso-angle"),
  views: ["rear"],
  cues: {
    belowMin: ["Elbow up and away from your side.", "Make space under the elbow.", "Don't hug the ribs. Elbow up."],
    pass: ["Good space under the elbow.", "Elbow up, nice."],
    fixed: "Better, elbow away from the body.",
    cantSee: "I couldn't see your elbow from behind that time.",
  },
  tryDrillId: "elbow-up-band-pulls",
};

/**
 * The disc stays on the target line from the start of the rep to `to`: it must not swing out
 * behind you. (REACH_TO_LINE_REAR already makes sure the hand got back to the line.)
 */
export function discOnLineCheck(to: `step:${string}`): LiveCheck {
  return {
    id: "disc-on-line",
    label: "Disc stays on the line",
    measures:
      "How far the throwing hand gets out to the side of the target line, toward the side your back faces, in body heights (the line runs straight up the picture through your hips). Rear view only: from behind, a disc that swings out wide moves across the picture. PLACEHOLDER: up to 0.1.",
    measure: { kind: "value", source: "disc-line", aggregate: "max" },
    window: { from: "rep-start", to },
    pass: { max: 0.1 },
    warnMargin: 0.04,
    views: ["rear"],
    cues: {
      aboveMax: ["The disc swung out behind you. Reach straight back.", "Keep the disc on the line.", "Reach back along the line, not around you."],
      pass: ["On the line. Nice.", "Straight back, good."],
      fixed: "Better, the disc stayed on the line.",
      cantSee: "I lost your throwing hand from behind.",
    },
    tryDrillId: "rear-reach-back-line",
  };
}
