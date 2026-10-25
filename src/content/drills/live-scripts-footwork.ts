/**
 * Live Coach scripts for existing drills, keyed by drill id. Merged onto the drills in index.ts.
 * See docs/LIVE-COACH-AUTHORING.md. Every threshold is a placeholder unless it comes from IDEAL_RANGES.
 *
 * Footwork, plant and hip drills. Design rules used here:
 * - Technique drills are coached sequences (slow / medium / game tempo); holds use a hold timer.
 * - Each view only asks for the body parts its checks and detectors need.
 * - Checks whose measure matches an IDEAL_RANGES entry link it with `idealRangeId` (live and video
 *   analysis then share one target). Where only part of a range applies (e.g. sequences, where the
 *   coach's pause at slow tempo makes every gap long, so only the lower limit means anything), the
 *   number is read from IDEAL_RANGES here instead of being typed in. Everything else is marked
 *   PLACEHOLDER.
 * - A sequence's step detectors must work in every view of the drill (one sequence per drill), so
 *   sequence drills here use one camera view each.
 */
import { IDEAL_RANGES, type Band } from "../../core/measurements/idealRanges";
import type { EventRef } from "../../core/live/types";
import type { Drill } from "../schema";
import { reachBackStep, type SequenceStep } from "./live-shared";

type LiveScript = NonNullable<Drill["live"]>;
type LiveCheck = LiveScript["checks"][number];
type IdealKey = keyof typeof IDEAL_RANGES;

/** Amber width that never reaches past the range's watch band (the narrower side wins). */
function watchMargin(key: IdealKey): number {
  const r = IDEAL_RANGES[key];
  const t: Band = r.target, w: Band = r.watch;
  const m: number[] = [];
  if (t.min !== undefined && w.min !== undefined) m.push(t.min - w.min);
  if (t.max !== undefined && w.max !== undefined) m.push(w.max - t.max);
  return m.length ? Math.min(...m) : 0;
}

/** Link a check to an ideal range. `pass` / `warnMargin` are only the fallback for styles the range doesn't cover. */
function ideal(key: IdealKey): { idealRangeId: IdealKey; pass: Band; warnMargin: number } {
  return { idealRangeId: key, pass: { ...IDEAL_RANGES[key].target }, warnMargin: watchMargin(key) };
}

/** Only the lower limit of an ideal range (used where the upper limit can't apply, e.g. slow coached tempo). */
function idealLowerLimit(key: IdealKey): { pass: Band; warnMargin: number } {
  const r = IDEAL_RANGES[key];
  return { pass: { min: r.target.min }, warnMargin: (r.target.min ?? 0) - (r.watch.min ?? r.target.min ?? 0) };
}

/** The whole ideal range, but only at game speed (coached-sequence drills): slower tempos stretch the gap on purpose. */
function idealAtGameSpeed(key: IdealKey): { tempoPass: { game: { pass: Band; warnMargin: number } } } {
  return { tempoPass: { game: { pass: { ...IDEAL_RANGES[key].target }, warnMargin: watchMargin(key) } } };
}

const SAFETY_DRY = "Dry reps, or throw into a net. Keep the phone out of the disc's line.";

const SIDE_FULL_PLACEMENT =
  "Put the phone to the side of your throwing line, at right angles to it, 4 to 6 metres away, at about hip height, so your whole body from head to feet is in the picture. Stand side-on to the target, chest toward the phone.";
const SIDE_RUNUP_PLACEMENT =
  "Put the phone to the side of your run-up, on the side your chest faces when you're side-on, at right angles to it, 6 to 8 metres away, at about hip height, level with the middle of the run-up. Turn the phone sideways. Your whole body must stay in the picture from the first step to the plant.";

const REAR_RUNUP_PLACEMENT =
  "Put the phone behind your plant spot on your target line, looking toward the target, 7 to 9 metres back, at about hip height. Do the setup standing on your plant spot, then start your run-up at least 3 metres in front of the phone.";
/** Rear view: a rep = the shoulders look narrow (side-on) for a while, then open up again. PLACEHOLDER numbers. */
const REAR_SIDE_ON_REP = { signal: "shoulder-width", armAbove: 0.17, activeMax: 0.12, exitMargin: 0.03, minActiveMs: 700 } as const;

// Detectors shared by several sequences (PLACEHOLDER values, untested on real sessions).
/** Still: the hips have stopped travelling (finish held). Works in every view. */
const HOLD_STILL = { source: "hip-position", transform: "abs-rate", max: 0.06, hysteresis: 0.03, holdMs: 1000 } as const;
/** Side view: side-on hips face the phone and look wide; they look narrower as they open. */
const HIPS_OPEN_SIDE = { source: "hip-width", transform: "rate", max: -0.08, hysteresis: 0.03, holdMs: 100 } as const;
/** Rear view: side-on hips look narrow from behind and widen as they open. */
const HIPS_OPEN_REAR = { source: "hip-width", transform: "rate", min: 0.08, hysteresis: 0.03, holdMs: 100 } as const;
/** Feet together before the rep (side view). */
const FEET_TOGETHER = { source: "stride-width", max: 0.18, hysteresis: 0.03, holdMs: 500 } as const;

// Sequence steps shared by several drills.
const FIRE_HIPS_STEP: SequenceStep = { id: "hips", cue: "Fire the hips", reCue: "Turn the hips toward the target.", detect: HIPS_OPEN_SIDE, timeoutMs: 4000 };
function holdFinishStep(timeoutMs: number): SequenceStep {
  return { id: "finish", cue: "Hold your finish", reCue: "Hold still in your finish.", detect: HOLD_STILL, timeoutMs };
}

// ------------------------------------------------------------------------------------------------
// Checks shared by several drills
// ------------------------------------------------------------------------------------------------

/** Words for a check window's start, used in `measures` text. */
const SINCE: Partial<Record<EventRef, string>> = { plant: "the landing", "step:hips": "the hips firing" };

/** Plant leg keeps its bend from `from` to the end of the rep (side view). */
function frontLegHoldsCheck(from: EventRef): LiveCheck {
  const since = SINCE[from] ?? "the start";
  return {
    id: "knee-keeps-bend",
    label: "Front leg holds (no folding)",
    measures: `Smallest hip–knee–ankle angle of the plant leg from ${since} to the end of the rep (180° is straight). A knee that keeps folding after ${since} shows up as a low number. Side view only: the knee bends across the picture there.`,
    measure: { kind: "value", source: "plant-knee-angle", aggregate: "min" },
    window: { from, to: "rep-end" },
    // PLACEHOLDER. IDEAL "plant-knee-give" is a CHANGE (release − plant); the live coach has no change measure yet, so this is an absolute floor.
    pass: { min: 135 },
    warnMargin: 10,
    views: ["side"],
    cues: {
      belowMin: ["The knee kept folding. Firm up the front leg.", "Brace. Stop the knee sinking.", "Land, then push back into the ground."],
      pass: ["Front leg held. Good brace.", "Solid brace."],
      fixed: "Better, the front leg held.",
      cantSee: "I can't see your plant leg clearly.",
    },
    tryDrillId: "plant-and-freeze",
  };
}

/** Plant knee stays over the plant ankle from `from` to the end of the rep (side view). */
function kneeOverFootCheck(from: EventRef, tryDrillId?: string): LiveCheck {
  return {
    id: "knee-over-foot",
    label: "Knee over the foot",
    measures: `How far the plant knee gets ahead of the plant ankle toward the target after ${SINCE[from] ?? "the start"}, in body heights. Side view only: forward drift runs across the picture there.`,
    measure: { kind: "value", source: "plant-knee-ahead", aggregate: "max" },
    window: { from, to: "rep-end" },
    // PLACEHOLDER (same as Step-and-Plant Brace).
    pass: { max: 0.08 },
    warnMargin: 0.03,
    views: ["side"],
    cues: {
      aboveMax: ["Keep the knee over the foot.", "Brace. Don't let the knee drift forward."],
      pass: ["Knee over the foot, good."],
      fixed: "Better, the knee stayed over the foot.",
      cantSee: "I can't see your plant knee clearly.",
    },
    ...(tryDrillId ? { tryDrillId } : {}),
  };
}

/** Head doesn't sway toward the target from the hips firing to the end of the rep (side view). */
const HEAD_STEADY_CHECK: LiveCheck = {
  id: "head-steady",
  label: "Turn, don't sway forward",
  measures:
    "How far your head moves toward and away from the target from the hips firing to the end of the rep, in body heights (middle 90% of the frames). Side view: forward sway runs across the picture there.",
  measure: { kind: "sway", point: "head", axis: "x" },
  window: { from: "step:hips", to: "rep-end" },
  // PLACEHOLDER, starting from IDEAL "head-sway" (0.1) with room for the follow-through, which this window includes.
  pass: { max: 0.12 },
  warnMargin: 0.05,
  views: ["side"],
  cues: {
    aboveMax: ["Turn, don't lunge. Keep the head back.", "Your weight swayed forward. Rotate instead.", "Head stays over the plant. Turn through."],
    pass: ["Nice, a turn not a sway.", "Head stayed steady."],
    fixed: "Better, you turned instead of swaying.",
    cantSee: "I couldn't see your head clearly.",
  },
  tryDrillId: "plant-and-freeze",
};

/** The disc is still back when the hips start to open (owner: hips fire ≈ full reach-back). Side view. */
const ARM_WAITS_FOR_HIPS_CHECK: LiveCheck = {
  id: "arm-waits-for-hips",
  label: "Hips fire before the arm pulls",
  measures:
    "Where your throwing hand is when the hips start to open: still behind your shoulders means the hips led; already by the chest means the arm pulled first. Side view only: the hand moves across the picture there. The hip start is rough from the side.",
  measure: { kind: "value", source: "hand-forward", aggregate: "median" },
  window: { from: "hip-turn-start", to: "hip-turn-start", endOffsetMs: 60 },
  // PLACEHOLDER: the hand should still be well back (reach-back is about −0.3 or further).
  pass: { max: -0.2 },
  warnMargin: 0.05,
  views: ["side"],
  cues: {
    aboveMax: ["The arm went first. Hips, then the arm.", "Fire the hips, let them pull the arm.", "Keep the disc back until the hips go."],
    pass: ["Hips led the arm. Nice.", "Good, hips first."],
    fixed: "Better, the hips led.",
    cantSee: "I couldn't see your hips start that time.",
  },
  tryDrillId: "hips-lead-rotations",
};

/** Plant → hips fire at real speed, the full ideal range (rear view). */
const HIPS_AFTER_PLANT_CHECK: LiveCheck = {
  id: "hips-after-plant",
  label: "Plant, then hips",
  measures:
    "Time from the plant (foot stops moving) to the hips starting to open (hip line starts widening quickly), in milliseconds; negative means the hips went first. Rear view only: side-on hips look narrow from behind and widen clearly as they open.",
  measure: { kind: "gap", from: "plant", to: "hip-turn-start" },
  ...ideal("plant-to-hips-fire"),
  views: ["rear"],
  cues: {
    belowMin: ["Hips opened before the plant. Land first.", "Land first, then fire the hips."],
    aboveMax: ["Plant, then fire the hips. Don't wait.", "Let the hips go right after the plant."],
    pass: ["Good. Plant, then hips.", "Nice timing."],
    fixed: "Better timing.",
    cantSee: "I couldn't time the hips on that one.",
  },
  tryDrillId: "fire-hips-pull-through",
};

/** Plant foot direction in the first 0.1 s after landing, the ideal range (rear view). */
const PLANT_FOOT_CLOSED_CHECK: LiveCheck = {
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

/** Hips start before the shoulders at real speed, the full ideal range (rear view). */
const HIPS_BEFORE_SHOULDERS_CHECK: LiveCheck = {
  id: "hips-before-shoulders",
  label: "Hips start before shoulders",
  measures:
    "Time from the hips starting to open to the shoulders starting to open, in milliseconds; zero or negative means they turned together or the shoulders went first. Rear view only: from behind, side-on hips and shoulders look narrow and visibly widen as they open.",
  measure: { kind: "gap", from: "hip-turn-start", to: "shoulder-turn-start" },
  ...ideal("hips-before-shoulders"),
  views: ["rear"],
  cues: {
    belowMin: ["Hips and shoulders turned together. Hips first.", "Let the hips go first. Shoulders follow.", "The shoulders led. Start with the hips."],
    aboveMax: ["Let the shoulders follow the hips straight away.", "Hips first, then the shoulders right after."],
    pass: ["Hips first. Nice.", "Good order: hips, then shoulders."],
    fixed: "Better, the hips led.",
    cantSee: "I couldn't time your turn that time.",
  },
  tryDrillId: "hips-lead-rotations",
};

export const LIVE_SCRIPTS_FOOTWORK: Record<string, LiveScript> = {
  // ------------------------------------------------------------------------------------------
  "plant-and-freeze": {
    repType: "hold",
    intro: "Plant and freeze. Step in, make a slow throwing motion, then freeze in your finish. Land first, then keep both feet still.",
    safety: SAFETY_DRY,
    limits:
      "From the side the feet travel across the picture, so the camera can tell when the gap between your feet changes after you land. It can't tell which foot moved: a back foot that drags or pivots counts too. It can't see a foot spinning on the spot; that needs a camera behind you (try Closed-Plant Step-Throughs). Head sway is only measured toward and away from the target. Finding the landing needs a steady 15 or more frames per second. All numbers are estimates.",
    views: [
      {
        view: "side",
        framing: "full-body",
        requiredLandmarks: ["plant-ankle", "trail-ankle", "nose"],
        repTarget: 8,
        placement: SIDE_FULL_PLACEMENT,
        instructions:
          "Start with your feet together. Step into your plant, make a slow throwing motion and freeze in your finish. Keep both feet where they landed until I count the rep, about four seconds after you land. Then step back to feet together.",
        // A rep = the feet stay apart in the plant for 4 s (landing + slow motion + about 2 s of freeze).
        rep: { signal: "stride-width", armBelow: 0.15, activeMin: 0.3, exitMargin: 0.05, minActiveMs: 0, holdMs: 4000 },
        needsTarget: false,
      },
    ],
    checks: [
      {
        id: "feet-stay-put",
        label: "Feet stay where they landed",
        measures:
          "How much the gap between your ankles changes from the landing to the end of the hold, in body heights. If the plant foot slides, the gap changes. Side view: the feet move across the picture there. It can't tell which foot moved.",
        measure: { kind: "value", source: "stride-width", aggregate: "range" },
        window: { from: "plant", to: "rep-end" },
        // PLACEHOLDER. Same idea as IDEAL "plant-foot-slide", but this is the ankle GAP (both feet), not the plant foot alone, so it is looser and not linked.
        pass: { max: 0.05 },
        warnMargin: 0.03,
        views: ["side"],
        cues: {
          aboveMax: ["Your feet moved. Nail the plant foot down.", "Land first, then keep the foot still.", "Go slower so the plant foot can stay put."],
          pass: ["Feet stayed put. Nice.", "Solid plant."],
          fixed: "Better, the foot stayed put.",
          cantSee: "I couldn't see your feet land clearly.",
        },
        tryDrillId: "one-step-brace",
      },
      {
        id: "finish-still",
        label: "Steady finish",
        measures:
          "How far your head moves toward and away from the target over the last 1.5 seconds of the hold, in body heights (middle 90% of the frames). Side view: forward and back sway runs across the picture there.",
        measure: { kind: "sway", point: "head", axis: "x" },
        window: { from: "rep-end", to: "rep-end", startOffsetMs: -1500 },
        ...ideal("follow-through-sway"),
        views: ["side"],
        cues: {
          aboveMax: ["Hold the finish still for two seconds.", "Settle into the finish. Head quiet."],
          pass: ["Balanced finish.", "Nice, steady finish."],
          fixed: "Better, a steady finish.",
          cantSee: "I couldn't see your head clearly in the finish.",
        },
        tryDrillId: "finish-and-hold",
      },
    ],
    nextDrillId: "one-step-brace",
  },

  // ------------------------------------------------------------------------------------------
  "one-step-brace": {
    repType: "sequence",
    intro: "One-step brace. I'll call each step: step in and land first, then fire the hips, then hold your finish. Keep the front leg firm.",
    safety: "Dry reps, or throw into a net at about 70 percent. Keep the phone out of the disc's line.",
    limits:
      "From the side the camera sees the plant knee bend and drift across the picture, which is what this drill is about. Only your hips to feet need to be in the picture, so the arm isn't judged here. It can't see which way the plant foot points (that needs a camera behind you), and loose trousers hide the knee. The coach can only check that the knee keeps a sensible bend, not exactly how much it gave after landing. All numbers are estimates.",
    views: [
      {
        view: "side",
        framing: "lower-body",
        requiredLandmarks: ["plant-hip", "plant-knee", "plant-ankle"],
        repTarget: 6,
        placement:
          "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about knee height. It only needs to see you from the hips down. Stand side-on to the target, chest toward the phone.",
        instructions:
          "Stand one step behind your plant spot, feet together. When I call, step in and land on the plant foot with a soft knee. Then fire the hips against a firm front leg, and hold your finish until you hear the feedback.",
        needsTarget: true,
      },
    ],
    checks: [
      frontLegHoldsCheck("plant"),
      {
        id: "plant-knee-soft",
        label: "Soft knee on landing",
        measures:
          "Hip–knee–ankle angle of the plant leg as the foot lands (180° is straight), the same angle video analysis reads at plant. Side view only: the knee bends across the picture there.",
        measure: { kind: "value", source: "plant-knee-angle", aggregate: "median" },
        window: { from: "plant", to: "plant", startOffsetMs: -40, endOffsetMs: 40 },
        ...ideal("plant-knee-at-plant"),
        views: ["side"],
        cues: {
          belowMin: ["You landed deep. A smaller bend is enough.", "Land a little taller on the front leg."],
          aboveMax: ["Don't lock the knee. Land with a small bend.", "Keep a little bend as you land."],
          pass: ["Good landing knee."],
          fixed: "Better, a soft knee on landing.",
          cantSee: "I can't see your plant knee clearly.",
        },
      },
      kneeOverFootCheck("plant"),
    ],
    sequence: {
      ready: FEET_TOGETHER,
      readyCue: "Feet together, one step behind your plant spot.",
      restMs: 2000,
      defaultTempo: "medium",
      steps: [
        {
          id: "plant",
          cue: "Step in. Land first.",
          reCue: "Step onto the plant foot.",
          detect: { source: "stride-width", min: 0.3, hysteresis: 0.05, holdMs: 150 },
          timeoutMs: 5000,
        },
        {
          id: "hips",
          cue: "Plant, then fire the hips",
          reCue: "Turn the hips toward the target.",
          detect: HIPS_OPEN_SIDE,
          timeoutMs: 4000,
        },
        holdFinishStep(4000),
      ],
    },
    nextDrillId: "approach-speed-ramp",
  },

  // ------------------------------------------------------------------------------------------
  "x-step-rhythm-walkthrough": {
    repType: "full-speed-rep",
    intro: "X-step walk-through. Walk your approach slowly with a steady beat, stay side-on, and land the plant. One tip after each rep.",
    safety: "No disc needed. Keep the cross step small, and keep the phone well off your path.",
    limits:
      "A run-up needs the whole body in a side view: the feet and hips travel across the picture there. The coach counts foot landings and checks your last stride and how side-on you stay before the plant. It can't judge whether the beat is even (it only counts steps), and it can't see the plant foot's direction from the side. Counting steps needs a steady 15 or more frames per second. All numbers are estimates.",
    views: [
      {
        view: "side",
        framing: "full-body",
        requiredLandmarks: ["plant-ankle", "trail-ankle"],
        repTarget: 10,
        placement: SIDE_RUNUP_PLACEMENT,
        instructions:
          "Start at your mark. Walk the approach slowly, one, two, cross, plant, and hold the plant for a second. Then walk back to the start and go again. I only count walks toward the target.",
        // A rep = one burst of travel toward the target (signed by the target side, so walking back isn't counted).
        rep: { signal: "hip-position", transform: "rate", armBelow: 0.03, activeMin: 0.08, exitMargin: 0.055, minActiveMs: 1200 },
        needsTarget: true,
      },
    ],
    checks: [
      {
        id: "stay-side-on",
        label: "Side-on through the cross step",
        measures:
          "How wide your shoulders look in the last second before the plant, at the narrowest. Side-on, with your chest or back to the phone, they look wide; turning toward the target makes them look narrower. Side view only: that's where opening up changes the width.",
        measure: { kind: "value", source: "shoulder-width", aggregate: "min" },
        window: { from: "plant", to: "plant", startOffsetMs: -900 },
        // PLACEHOLDER: depends on build; about 45° open for an average adult.
        pass: { min: 0.16 },
        warnMargin: 0.03,
        views: ["side"],
        cues: {
          belowMin: ["Stay side-on through the cross step.", "Keep your chest to the phone until the plant.", "Don't open up early. Stay sideways."],
          pass: ["Nice and side-on.", "Good, you stayed sideways."],
          fixed: "Better, you stayed side-on.",
          cantSee: "I lost your shoulders in the run-up.",
        },
      },
      {
        id: "final-stride",
        label: "Full final stride",
        measures:
          "Distance between your ankles across the picture just after the plant lands, in body heights: the same final-stride length video analysis measures. Side view only: the stride runs across the picture there.",
        measure: { kind: "value", source: "stride-width", aggregate: "median" },
        window: { from: "plant", to: "plant", endOffsetMs: 100 },
        ...ideal("stride-length"),
        views: ["side"],
        cues: {
          belowMin: ["Make the last step a bit longer.", "Reach a little further with the plant step."],
          pass: ["Good final stride.", "Nice long plant step."],
          fixed: "Better, a fuller last stride.",
          cantSee: "I couldn't see both feet at the plant.",
        },
      },
      {
        id: "step-count",
        label: "A full approach",
        measures:
          "Number of foot landings during the walk. A one-two-cross-plant approach is about four. Side view: the feet travel across the picture there.",
        measure: { kind: "steps", foot: "any" },
        // PLACEHOLDER: a 4–5 step approach, with one step either way for a short start.
        pass: { min: 3, max: 6 },
        warnMargin: 1,
        views: ["side"],
        cues: {
          belowMin: ["I only counted a couple of steps. Walk the full approach."],
          aboveMax: ["That was a lot of steps. Keep it to four or five."],
          pass: ["Smooth rhythm.", "Nice, same as last time."],
          fixed: "Better, a full approach.",
          cantSee: "I couldn't count your steps that time.",
        },
      },
    ],
    nextDrillId: "approach-speed-ramp",
  },

  // ------------------------------------------------------------------------------------------
  "approach-speed-ramp": {
    repType: "full-speed-rep",
    intro: "Speed ramp. Three at a walk, three at a jog, three at your normal pace. Move up only when the plant holds. One tip after each rep.",
    safety: "Dry run-ups, or throw into a net. Keep the phone out of the disc's line.",
    limits:
      "Two views. From the side the camera sees the plant knee and your final stride; from behind it sees which way the plant foot points and when the hips start to open, because side-on hips look narrow from behind and widen as they open. From behind, your size changes as you run away from the phone, so do the setup standing on your plant spot. Timing needs a steady 15 or more frames per second; at 30 frames a second one frame is 33 ms, so treat the hip timing as a rough guide. The coach can't tell your speed level; you choose it. All numbers are estimates.",
    views: [
      {
        view: "side",
        framing: "full-body",
        requiredLandmarks: ["plant-hip", "plant-knee", "plant-ankle", "trail-ankle"],
        repTarget: 9,
        placement: SIDE_RUNUP_PLACEMENT,
        instructions:
          "Do three run-ups at a walk, three at a jog and three at your normal pace, and hold your finish each time. Walk back to the start between reps. Only speed up when the plant held on two of three.",
        rep: { signal: "hip-position", transform: "rate", armBelow: 0.03, activeMin: 0.08, exitMargin: 0.055, minActiveMs: 800 },
        needsTarget: true,
      },
      {
        view: "rear",
        framing: "full-body",
        requiredLandmarks: ["plant-heel", "plant-toe"],
        repTarget: 6,
        placement: REAR_RUNUP_PLACEMENT,
        instructions:
          "Start facing the target. Run up at the speed you're working on, plant, let the hips turn you through, and hold your finish. Walk back to the start and go again.",
        rep: REAR_SIDE_ON_REP,
        needsTarget: false,
      },
    ],
    checks: [
      HIPS_AFTER_PLANT_CHECK,
      PLANT_FOOT_CLOSED_CHECK,
      {
        id: "plant-knee-soft",
        label: "Soft knee on landing",
        measures:
          "Hip–knee–ankle angle of the plant leg as the foot lands (180° is straight), the same angle video analysis reads at plant. Side view only: the knee bends across the picture there.",
        measure: { kind: "value", source: "plant-knee-angle", aggregate: "median" },
        window: { from: "plant", to: "plant", startOffsetMs: -40, endOffsetMs: 40 },
        ...ideal("plant-knee-at-plant"),
        views: ["side"],
        cues: {
          belowMin: ["You landed deep. Firm up the front leg.", "Land a little taller on the plant leg."],
          aboveMax: ["Don't lock the knee as you land.", "Keep a small bend in the plant knee."],
          pass: ["Good landing knee.", "Solid plant leg."],
          fixed: "Better, a soft knee on landing.",
          cantSee: "I can't see your plant knee clearly.",
        },
        tryDrillId: "one-step-brace",
      },
      {
        id: "knee-over-foot",
        label: "Knee over the foot",
        measures:
          "How far the plant knee gets ahead of the plant ankle toward the target after landing, in body heights. Side view only: forward drift runs across the picture there.",
        measure: { kind: "value", source: "plant-knee-ahead", aggregate: "max" },
        window: { from: "plant", to: "rep-end" },
        // PLACEHOLDER (same as Step-and-Plant Brace).
        pass: { max: 0.08 },
        warnMargin: 0.03,
        views: ["side"],
        cues: {
          aboveMax: ["Brace. Keep the knee over the foot.", "The knee drifted forward. Firm up the front leg."],
          pass: ["Knee over the foot, good."],
          fixed: "Better, the knee stayed over the foot.",
          cantSee: "I can't see your plant knee clearly.",
        },
        tryDrillId: "one-step-brace",
      },
      {
        id: "final-stride",
        label: "Full final stride",
        measures:
          "Distance between your ankles across the picture just after the plant lands, in body heights: the same final-stride length video analysis measures. Side view only.",
        measure: { kind: "value", source: "stride-width", aggregate: "median" },
        window: { from: "plant", to: "plant", endOffsetMs: 100 },
        ...ideal("stride-length"),
        views: ["side"],
        cues: {
          belowMin: ["Make the last step a bit longer.", "Reach a little further with the plant step."],
          pass: ["Good final stride."],
          fixed: "Better, a fuller last stride.",
          cantSee: "I couldn't see both feet at the plant.",
        },
        tryDrillId: "x-step-rhythm-walkthrough",
      },
    ],
    nextDrillId: "fire-hips-pull-through",
  },

  // ------------------------------------------------------------------------------------------
  "closed-plant-step-throughs": {
    repType: "sequence",
    intro: "Closed plant. Start facing the target. I'll call: step in and land first, then fire the hips, then hold the finish. I'm watching your plant foot.",
    safety: "Dry reps, or throw into a net. The phone stays behind you, out of the disc's line.",
    limits:
      "From behind, the camera sees the foot's sideways direction well, but the toward-or-away part only as a small up-or-down shift, so sometimes it can't tell an open toe from a closed one; then it says so. A heel lifting can look like the foot turning. Only your hips to feet need to be in the picture. At slow tempo the coach pauses before calling the hips, so it only checks that the hips didn't open before the plant, not how soon after. Timing needs a steady 15 or more frames per second. All numbers are estimates.",
    views: [
      {
        view: "rear",
        framing: "lower-body",
        requiredLandmarks: ["plant-heel", "plant-toe"],
        repTarget: 8,
        placement:
          "Put the phone behind you on your target line, looking toward the target, 3 to 5 metres back, at about knee height. It only needs to see you from the hips down.",
        instructions:
          "Stand at your marked line facing the target, feet together. When I call, turn side-on and step onto the plant foot, toe along the line or turned a little away from the target. Then fire the hips, finish facing the target, and hold until you hear the feedback.",
        needsTarget: false,
      },
    ],
    checks: [
      {
        id: "plant-foot-closed",
        label: "Plant foot across the line",
        measures:
          "Angle between the plant foot (heel to toe) and the target line in the first 0.1 s after landing: 90° is perpendicular, more is closed (toe away from the target), less is open. Rear view only: from behind the foot's sideways direction is seen at full size.",
        measure: { kind: "value", source: "plant-foot-direction", aggregate: "median" },
        window: { from: "plant", to: "plant", endOffsetMs: 100 },
        ...ideal("plant-foot-angle"),
        views: ["rear"],
        cues: {
          belowMin: ["Turn the plant toe away from the target.", "Land with the toe across the line.", "The toe pointed at the target. Close it a little."],
          aboveMax: ["Ease the toe back toward square.", "That's very closed. Square it up a little."],
          pass: ["Good plant foot.", "Foot across the line, nice."],
          fixed: "Better, the foot is across the line.",
          cantSee: "I can't see your plant foot clearly from here.",
        },
      },
      {
        id: "hips-after-plant",
        label: "Hips not before the plant",
        measures:
          "Time from the plant (foot stops moving) to the hips starting to open (hip line starts widening quickly), in milliseconds; negative means the hips went first. Rear view only: side-on hips look narrow from behind and widen clearly as they open. At slow and medium tempo only the lower limit of the ideal range is used, because the coach's calls make the gap long; at game speed the whole range applies.",
        measure: { kind: "gap", from: "plant", to: "hip-turn-start" },
        ...idealLowerLimit("plant-to-hips-fire"),
        ...idealAtGameSpeed("plant-to-hips-fire"),
        views: ["rear"],
        cues: {
          belowMin: ["Hips opened before the plant. Land first.", "Land first, then fire the hips."],
          pass: ["Good. Plant, then hips.", "Nice order."],
          fixed: "Better, plant first.",
          cantSee: "I couldn't time the hips on that one.",
        },
        tryDrillId: "fire-hips-pull-through",
      },
      {
        id: "plant-foot-steady",
        label: "Foot doesn't spin open",
        measures:
          "How much the plant foot's direction changes in the 0.15 s after landing, in degrees. Rear view only: from behind the foot's direction is seen best. This is a range, so it is a little stricter than the turn video analysis measures.",
        measure: { kind: "value", source: "plant-foot-direction", aggregate: "range" },
        window: { from: "plant", to: "plant", endOffsetMs: 150 },
        // Numbers from IDEAL "plant-foot-turn" (target 15°, watch 30°), not linked: that range is a signed change, this is a range.
        pass: { max: IDEAL_RANGES["plant-foot-turn"].target.max },
        warnMargin: (IDEAL_RANGES["plant-foot-turn"].watch.max ?? 30) - (IDEAL_RANGES["plant-foot-turn"].target.max ?? 15),
        views: ["rear"],
        cues: {
          aboveMax: ["The foot spun as you turned. Keep it planted.", "Let the hips turn, not the foot."],
          pass: ["The foot stayed put.", "Solid plant foot."],
          fixed: "Better, the foot held its line.",
          cantSee: "I couldn't follow your plant foot after landing.",
        },
        tryDrillId: "plant-and-freeze",
      },
    ],
    sequence: {
      readyCue: "Feet together, facing the target.",
      restMs: 2000,
      defaultTempo: "slow",
      steps: [
        {
          id: "plant",
          cue: "Step in. Land first.",
          reCue: "Plant the foot across the line.",
          // Wide on purpose: the check judges the angle; this only notices that the foot is down across the line.
          detect: { source: "plant-foot-direction", min: 50, max: 170, hysteresis: 8, holdMs: 250 },
          timeoutMs: 5000,
        },
        { id: "hips", cue: "Plant, then fire the hips", reCue: "Turn the hips to the target.", detect: HIPS_OPEN_REAR, timeoutMs: 4000 },
        { id: "finish", cue: "Hold the finish", reCue: "Hold still in your finish.", detect: HOLD_STILL, timeoutMs: 4000 },
      ],
    },
    nextDrillId: "step-and-plant-live",
  },

  // ------------------------------------------------------------------------------------------
  "hips-lead-rotations": {
    repType: "sequence",
    intro: "Hips lead. Hold your reach-back. I'll call: hips first, then the shoulders, then the arm and finish. Go slowly.",
    safety: "Twist gently and stop if your back complains. Dry reps, or easy throws into a net.",
    limits:
      "From behind, side-on hips and shoulders look narrow and widen as they open, so the camera can see which one starts first. Only your head to hips need to be in the picture. It can't see the arm's timing from behind, and a deep coil past side-on can confuse it. At slow tempo the coach waits between calls, so it only checks the order (hips first), not the size of the gap. Timing needs a steady 15 or more frames per second. All numbers are estimates.",
    views: [
      {
        view: "rear",
        framing: "upper-body",
        requiredLandmarks: ["left-hip", "right-hip", "left-shoulder", "right-shoulder"],
        repTarget: 10,
        placement:
          "Put the phone behind you on your target line, looking toward the target, 3 to 5 metres back, at about chest height. It only needs to see you from the head to the hips.",
        instructions:
          "Take your plant position and hold your reach-back. When I call, turn only the hips toward the target while the shoulders stay back. Then let the shoulders follow, the arm comes last, and hold the finish.",
        needsTarget: false,
      },
    ],
    checks: [
      {
        id: "hips-before-shoulders",
        label: "Hips start before shoulders",
        measures:
          "Time from the hips starting to open to the shoulders starting to open, in milliseconds; zero or negative means they turned together or the shoulders went first. Rear view only: from behind, side-on hips and shoulders look narrow and visibly widen as they open. At slow and medium tempo only the lower limit of the ideal range is used: the drill exaggerates the gap on purpose. At game speed the whole range applies (shoulders follow within about a tenth of a second).",
        measure: { kind: "gap", from: "hip-turn-start", to: "shoulder-turn-start" },
        ...idealLowerLimit("hips-before-shoulders"),
        ...idealAtGameSpeed("hips-before-shoulders"),
        views: ["rear"],
        cues: {
          belowMin: ["Hips and shoulders turned together. Hips first.", "Let the hips go first. Shoulders stay back a moment.", "The shoulders led. Start with the hips."],
          pass: ["Hips first. Nice.", "Good order: hips, then shoulders."],
          fixed: "Better, the hips led.",
          cantSee: "I couldn't time your turn that time.",
        },
        tryDrillId: "fire-hips-pull-through",
      },
    ],
    sequence: {
      readyCue: "Get into your reach-back and hold still.",
      restMs: 2000,
      defaultTempo: "slow",
      steps: [
        { id: "hips", cue: "Hips first", reCue: "Turn just the hips.", detect: { ...HIPS_OPEN_REAR, holdMs: 150 }, timeoutMs: 5000 },
        {
          id: "shoulders",
          cue: "Now the shoulders",
          reCue: "Let the shoulders follow.",
          detect: { source: "shoulder-width", transform: "rate", min: 0.1, hysteresis: 0.04, holdMs: 150 },
          timeoutMs: 5000,
        },
        { id: "finish", cue: "Arm last. Hold the finish.", reCue: "Hold still in your finish.", detect: HOLD_STILL, timeoutMs: 5000 },
      ],
    },
    nextDrillId: "fire-hips-pull-through",
  },

  // ------------------------------------------------------------------------------------------
  "standstill-ladder": {
    repType: "sequence",
    intro: "Standstill throws, backhand. Feet already planted. I'll call: reach back, fire the hips, pull through elbow first, hold your finish.",
    safety: "Dry reps, or throw into a net or an open field. Keep the phone level with or behind you.",
    limits:
      "From the side, with your chest to the phone, the camera sees your reach-back, how far your head drifts toward the target, your lean and whether the elbow stays ahead of your chest line. Only your head to hips need to be in the picture, so it can't see the front foot. The arm angle is only read while your chest faces the phone; the hip start from the side is a rough estimate, and a coil in the reach-back can blur it. Written for backhand. All numbers are estimates.",
    views: [
      {
        view: "side",
        framing: "upper-body",
        requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist", "nose"],
        repTarget: 8,
        placement:
          "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about chest height, level with or slightly behind your back foot. It only needs to see you from the head to the hips. Stand in your plant, chest toward the phone.",
        instructions:
          "Stand in your plant position, side-on, chest to the phone. I'll call each step and wait for you. Slow and medium tempo are dry reps; at game speed you can throw for real into a net or field.",
        needsTarget: true,
      },
    ],
    checks: [
      HEAD_STEADY_CHECK,
      ARM_WAITS_FOR_HIPS_CHECK,
      {
        id: "elbow-ahead",
        label: "Elbow ahead of chest line",
        measures:
          "Angle at the throwing shoulder between the line to the other shoulder and the upper arm, through the pull (below about 90° is shoulder collapse). Side view, read only while your chest faces the phone; video analysis sees this best from behind, so the coach treats it as a rough reading.",
        measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "median" },
        ...ideal("shoulder-arm-angle"),
        views: ["side"],
        cues: {
          belowMin: ["Keep the elbow ahead.", "Elbow first. Lead with it.", "Keep the elbow in front of your chest line."],
          pass: ["Elbow ahead. Nice."],
          fixed: "That's it, elbow ahead.",
          cantSee: "Turn your chest toward the phone so I can see your arm.",
        },
        tryDrillId: "elbow-ahead-pull-throughs",
      },
      {
        id: "lean-controlled",
        label: "Controlled lean",
        measures:
          "Largest lean of the line from hips to shoulders, from the pull to the finish, in degrees from vertical. Side view only: forward and back lean runs across the picture there.",
        measure: { kind: "value", source: "trunk-lean", aggregate: "max" },
        window: { from: "step:pull-through", to: "step:finish" },
        // Numbers from IDEAL "torso-lean-at-release" (25°, watch 35°), not linked: this is the largest lean over the pull, not the lean at release.
        pass: { max: IDEAL_RANGES["torso-lean-at-release"].target.max },
        warnMargin: watchMargin("torso-lean-at-release"),
        views: ["side"],
        cues: {
          aboveMax: ["Less lean. Stay tall through the pull.", "You tipped forward. Turn around a tall spine."],
          pass: ["Good posture through the throw."],
          fixed: "Better, a taller pull.",
          cantSee: "I can't see your back clearly. Stay side-on to the phone.",
        },
      },
    ],
    sequence: {
      readyCue: "Stand in your plant, side-on, chest to the phone.",
      restMs: 2000,
      defaultTempo: "medium",
      steps: [
        reachBackStep(),
        FIRE_HIPS_STEP,
        {
          id: "pull-through",
          cue: "Pull through, elbow first",
          reCue: "Elbow leads. Pull through.",
          detect: { source: "hand-forward", min: -0.15, hysteresis: 0.05, holdMs: 0 },
          timeoutMs: 4000,
          checks: ["elbow-ahead"],
        },
        holdFinishStep(5000),
      ],
    },
    nextDrillId: "x-step-rhythm-walkthrough",
  },

  // ------------------------------------------------------------------------------------------
  // Progression drills (issue #42): the same skills at the standstill and run-up stages.
  // ------------------------------------------------------------------------------------------
  "standstill-brace-turns": {
    repType: "sequence",
    intro: "Standstill brace. Feet already set. I'll call: reach back, fire the hips, hold your finish. Keep the front leg firm as you turn.",
    safety: SAFETY_DRY,
    limits:
      "From the side, with your whole body in the picture, the camera sees the front knee bend and drift toward the target, and your head moving forward. It can't see which way the front foot points (that needs a camera behind you), and loose trousers hide the knee. With no step there is no landing to time, so the knee is judged from the hips firing to the end of the rep. The hip start from the side is a rough estimate. All numbers are estimates.",
    views: [
      {
        view: "side",
        framing: "full-body",
        requiredLandmarks: ["plant-hip", "plant-knee", "plant-ankle", "throw-wrist"],
        repTarget: 8,
        placement: SIDE_FULL_PLACEMENT,
        instructions:
          "Stand in your throwing stance with your feet already set, chest to the phone. I'll call each step and wait for you. Reach back, fire the hips against a firm front leg, and hold your finish until you hear the feedback.",
        needsTarget: true,
      },
    ],
    checks: [frontLegHoldsCheck("step:hips"), kneeOverFootCheck("step:hips", "one-step-brace"), HEAD_STEADY_CHECK],
    sequence: {
      readyCue: "Stand in your stance, chest to the phone.",
      restMs: 2000,
      defaultTempo: "slow",
      steps: [reachBackStep(), FIRE_HIPS_STEP, holdFinishStep(5000)],
    },
    nextDrillId: "one-step-brace",
  },

  // ------------------------------------------------------------------------------------------
  "standstill-hips-first-throws": {
    repType: "full-speed-rep",
    intro: "Standstill hips first. Feet set, throw easy. The hips fire as the disc gets back, then the shoulders, then the arm. One tip after each throw.",
    safety: "Throw only into a net or an open field. The phone stays behind or beside you, never in the disc's line.",
    limits:
      "Two views. From behind, side-on hips and shoulders look narrow and widen as they open, so the camera can see which starts first. From the side it sees where your throwing hand is when the hips start to open, but the hip start is rough from there. Neither view sees the disc or its flight. Real-speed timing needs a steady 15 or more frames per second; at 30 frames a second one frame is 33 ms, so treat the timing as a rough guide. Only your head to hips need to be in the picture. All numbers are estimates.",
    views: [
      {
        view: "rear",
        framing: "upper-body",
        requiredLandmarks: ["left-hip", "right-hip", "left-shoulder", "right-shoulder"],
        repTarget: 6,
        placement:
          "Put the phone behind you on your target line, looking toward the target, 3 to 5 metres back, at about chest height. It only needs to see you from the head to the hips.",
        instructions:
          "Start facing the target with your feet in your stance. Turn side-on into your reach-back, then throw easy into the net, or swing dry, and finish facing the target. Turn back to face the target before the next one.",
        rep: { ...REAR_SIDE_ON_REP, minActiveMs: 500 },
        needsTarget: false,
      },
      {
        view: "side",
        framing: "upper-body",
        requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
        repTarget: 6,
        placement:
          "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about chest height. It only needs to see you from the head to the hips. Stand in your stance with your chest toward the phone.",
        instructions:
          "Stand in your stance, chest to the phone. Reach back, let the hips fire as the disc gets back, and throw easy into the net, or swing dry. Reset to your stance between throws.",
        // A rep = the hand comes from the reach-back through the pocket zone and out toward the target. PLACEHOLDER numbers.
        rep: { signal: "hand-forward", armBelow: -0.3, activeMin: -0.2, activeMax: 0.22, exitMargin: 0.06, minActiveMs: 0 },
        needsTarget: true,
      },
    ],
    checks: [HIPS_BEFORE_SHOULDERS_CHECK, ARM_WAITS_FOR_HIPS_CHECK],
    nextDrillId: "fire-hips-pull-through",
  },

  // ------------------------------------------------------------------------------------------
  "x-step-plant-then-hips": {
    repType: "full-speed-rep",
    intro: "X-step, plant then hips. Your normal approach at an easy pace. Land first, then fire the hips, then the shoulders. One tip after each rep.",
    safety: "Dry run-ups, or throw into a net or an open field. Keep the phone out of the disc's line.",
    limits:
      "From behind, the camera sees which way the plant foot points and when the hips and shoulders start to open, because side-on hips and shoulders look narrow from behind and widen as they open. Your size changes as you run away from the phone, so do the setup standing on your plant spot. It can't see your arm's timing or the length of your steps from here (X-Step Rhythm Walk-Through checks those from the side). Timing needs a steady 15 or more frames per second; at 30 frames a second one frame is 33 ms, so treat the timing as a rough guide. All numbers are estimates.",
    views: [
      {
        view: "rear",
        framing: "full-body",
        requiredLandmarks: ["plant-heel", "plant-toe"],
        repTarget: 8,
        placement: REAR_RUNUP_PLACEMENT,
        instructions:
          "Start facing the target. Do your x-step at an easy pace: stay side-on, land the plant across the line, then let the hips fire and pull the shoulders through. Hold your finish, walk back and go again.",
        rep: REAR_SIDE_ON_REP,
        needsTarget: false,
      },
    ],
    checks: [HIPS_AFTER_PLANT_CHECK, PLANT_FOOT_CLOSED_CHECK, HIPS_BEFORE_SHOULDERS_CHECK],
    nextDrillId: "approach-speed-ramp",
  },
};
