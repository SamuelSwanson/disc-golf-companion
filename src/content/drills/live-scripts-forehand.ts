/**
 * Live Coach scripts for existing drills, keyed by drill id. Merged onto the drills in index.ts.
 * See docs/LIVE-COACH-AUTHORING.md. Every threshold is a placeholder unless it comes from IDEAL_RANGES.
 *
 * Forehand model (same spirit as the backhand one): plant → hips fire → elbow leads → release →
 * balanced finish. The plant foot is the one opposite the throwing hand; the roles used below
 * (`throw-*`, `plant-*`) follow the player's hand and style, so right- and left-handed throwers
 * both work and no text says "left" or "right".
 *
 * Views: every forehand script uses the SIDE view with the chest toward the phone. For a forehand
 * that puts the phone on the throwing-arm side, where the arm path (back → elbow leads → through)
 * runs across the picture. That is also the side an early-released forehand flies toward, so all of
 * these are DRY reps: hold the disc, don't let it go.
 *
 * Not scripted on purpose:
 * - nose-angle-check-set: nose angle is the disc's tilt in the hand. Body pose tracking has no
 *   points on the disc or the hand's tilt, and any body-part proxy (wrist height, shoulder level)
 *   relates to nose angle differently for each player and style, so cueing it would be guessing.
 * - filming-setup: not a movement drill.
 */
import type { Drill } from "../schema";
import { IDEAL_RANGES } from "../../core/measurements/idealRanges";
import type { AngleSource } from "../../core/live/types";

type LiveScript = NonNullable<Drill["live"]>;

// Thresholds from the app's ideal ranges. `idealRangeId` makes the engine use the range's target / watch
// bands (and soften red to amber on views the range marks rough); `pass` / `warnMargin` are the
// same numbers as a fallback.
const FOREARM_THROUGH = IDEAL_RANGES["elbow-at-release-forehand"];
const HIPS_FIRE_TO_POCKET = IDEAL_RANGES["hips-fire-to-pocket"];
const PLANT_KNEE = IDEAL_RANGES["plant-knee-at-plant"];
const HEAD_SWAY = IDEAL_RANGES["head-sway"];
const FINISH_SWAY = IDEAL_RANGES["follow-through-sway"];

/** A band edge that must exist (the ranges above all define the edges used here). */
function edge(v: number | undefined): number {
  if (v === undefined) throw new Error("IDEAL_RANGES edge missing");
  return v;
}

/** The same side placement for the two arm drills (head to hips is enough). */
const SIDE_UPPER_PLACEMENT =
  "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about chest height. It only needs to see you from the head to the hips. Stand side-on to the target with your chest toward the phone, so your throwing arm swings through on the phone's side.";

const DRY_SAFETY = "Dry reps only: hold on to the disc. Never throw toward the phone.";

/** Elbow angle of the throwing arm (180° = straight). */
const ELBOW_ANGLE: AngleSource = { angle: ["throw-shoulder", "throw-elbow", "throw-wrist"] };
/** Upper arm vs the side of the body, at the throwing shoulder (small = elbow by your side). */
const ARM_TO_SIDE: AngleSource = { angle: ["throw-hip", "throw-shoulder", "throw-elbow"] };

/** Forearm whips through: the straightest the elbow gets around the flick / snap. */
function forearmThroughCheck(stepId: string): LiveScript["checks"][number] {
  return {
    id: "forearm-through",
    label: "Forearm snaps through",
    measures:
      "Straightest the throwing elbow gets in the half second after the hand passes your body (180° is straight). From the side the forearm swings across the picture. A forehand finishes with a bent arm, so the bar is lower than for a backhand. Threshold from the app's 'forearm through at release' range.",
    measure: { kind: "value", source: ELBOW_ANGLE, aggregate: "max" },
    window: { from: `step:${stepId}`, to: `step:${stepId}`, endOffsetMs: 500 },
    pass: { min: edge(FOREARM_THROUGH.target.min) },
    warnMargin: edge(FOREARM_THROUGH.target.min) - edge(FOREARM_THROUGH.watch.min),
    idealRangeId: FOREARM_THROUGH.key,
    views: ["side"],
    cues: {
      belowMin: ["Let the forearm whip through", "Snap the forearm past the elbow", "Let the arm go, smooth not stiff"],
      pass: ["Good snap.", "Forearm through, nice."],
      fixed: "That's it, the forearm went through.",
      cantSee: "I lost your throwing arm. Keep it on the phone's side.",
    },
    tryDrillId: "forehand-short-flicks",
  };
}

/** Holding the finish still (head sway over the finish hold). */
function finishSteadyCheck(stepId: string): LiveScript["checks"][number] {
  return {
    id: "finish-steady",
    label: "Balanced finish",
    measures:
      "How much your head moves side to side in the picture while you hold the finish, in body heights. From the side that is forward and back wobble. Threshold from the app's 'balanced finish' range; the live number ignores the odd jumpy frame, so it is a bit kinder than the clip one.",
    measure: { kind: "sway", point: "head", axis: "x" },
    window: { from: `step:${stepId}`, to: "rep-end" },
    pass: { max: edge(FINISH_SWAY.target.max) },
    warnMargin: edge(FINISH_SWAY.watch.max) - edge(FINISH_SWAY.target.max),
    idealRangeId: FINISH_SWAY.key,
    views: ["side"],
    cues: {
      aboveMax: ["Hold the finish still", "Stay tall and still at the end", "Finish balanced, then relax"],
      pass: ["Nice, balanced finish.", "Steady finish."],
      fixed: "Better, you held it still.",
      cantSee: "I couldn't judge your finish on that one.",
    },
    tryDrillId: "finish-and-hold",
  };
}

export const LIVE_SCRIPTS_FOREHAND: Record<string, LiveScript> = {
  // -------------------------------------------------------------------------------------------
  "forehand-short-flicks": {
    repType: "sequence",
    intro: "Short forehand flicks, dry. I'll call each step and wait: disc back with the elbow in, flick, hold the finish.",
    safety: DRY_SAFETY,
    limits:
      "This is the dry version of the drill: the camera can't see the disc, so it can't tell whether a throw would fly flat or whether the wrist rolls over. It judges the arm instead. From the side it sees the elbow lifting up or back away from your body, but not the elbow drifting straight toward the phone. The elbow angle is seen best while the forearm swings across the picture. Only head to hips needs to be in the picture. All numbers are estimates.",
    views: [
      {
        view: "side",
        framing: "upper-body",
        requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
        repTarget: 8,
        placement: SIDE_UPPER_PLACEMENT,
        instructions:
          "Forehand grip, elbow close to your side, chest toward the phone. Stand still and I'll call each step. Keep the swing short, flick smoothly, and hold the finish until I give feedback.",
        needsTarget: true,
      },
    ],
    checks: [
      {
        id: "elbow-by-side",
        label: "Elbow close to your side",
        measures:
          "Angle at the throwing shoulder between the side of your body and the upper arm, at its widest while the disc goes back (small = elbow by your side). From the side it catches the elbow lifting or swinging back away from the body; it can't see the elbow drifting toward the phone. Placeholder threshold.",
        measure: { kind: "value", source: ARM_TO_SIDE, aggregate: "max" },
        window: { from: "rep-start", to: "step:flick" },
        pass: { max: 50 },
        warnMargin: 10,
        views: ["side"],
        cues: {
          aboveMax: ["Keep the elbow by your side", "Elbow in, short swing", "Less arm swing. Elbow stays home."],
          pass: ["Elbow tucked, good.", "Nice and compact."],
          fixed: "Better, the elbow stayed in.",
          cantSee: "I can't see your throwing elbow. Face the phone a bit more.",
        },
        tryDrillId: "forehand-elbow-lead",
      },
      {
        id: "short-swing",
        label: "Short swing back",
        measures:
          "How far the throwing wrist goes back behind your shoulders, in body heights. Side view: the wrist moves along the target line across the picture. Placeholder threshold; this drill is about a compact flick, not a big wind-up.",
        measure: { kind: "value", source: "hand-forward", aggregate: "min" },
        window: { from: "rep-start", to: "step:flick" },
        pass: { min: -0.35 },
        warnMargin: 0.05,
        views: ["side"],
        cues: {
          belowMin: ["Shorter swing back", "Keep the disc closer to you", "Small swing, quick flick"],
          pass: ["Nice short swing."],
          fixed: "Better, a shorter swing.",
          cantSee: "I can't see your throwing wrist clearly.",
        },
      },
      forearmThroughCheck("flick"),
      finishSteadyCheck("finish"),
    ],
    sequence: {
      readyCue: "Stand still, chest toward the phone.",
      restMs: 1500,
      defaultTempo: "slow",
      steps: [
        {
          id: "back",
          cue: "Disc back, elbow in",
          reCue: "Take the disc back a little",
          detect: { source: "hand-forward", max: -0.12, hysteresis: 0.04, holdMs: 200 },
          timeoutMs: 4000,
        },
        {
          id: "flick",
          cue: "Flick",
          reCue: "Flick it through",
          detect: { source: "hand-forward", min: 0.15, hysteresis: 0.05, holdMs: 0 },
          timeoutMs: 4000,
        },
        {
          id: "finish",
          cue: "Hold the finish",
          reCue: "Hold it still",
          detect: { source: "hand-forward", min: 0.05, hysteresis: 0.05, holdMs: 1000 },
          timeoutMs: 4000,
        },
      ],
    },
    nextDrillId: "forehand-elbow-lead",
  },

  // -------------------------------------------------------------------------------------------
  "forehand-elbow-lead": {
    repType: "sequence",
    intro: "Forehand elbow lead, dry. I'll call each step and wait: disc back, turn the hips, elbow leads, snap through, hold the finish.",
    safety: DRY_SAFETY + " Smooth snaps; stop if the inner elbow aches.",
    limits:
      "Dry reps: the camera can't see the disc or the release. From the side it sees the wrist moving along the target line, how bent the elbow is while the arm is still behind you, and the hips turning, because side-on hips look narrower as they open. The hip timing is rough from this angle, and at slow speed the coach waits between steps, so the hips-first check only means much at medium or game speed. Only head to hips needs to be in the picture. All numbers are estimates.",
    views: [
      {
        view: "side",
        framing: "upper-body",
        requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
        repTarget: 8,
        placement: SIDE_UPPER_PLACEMENT,
        instructions:
          "Forehand stance, side-on, chest toward the phone, elbow bent near your hip. Stand still and I'll call each step and wait for it. The hips turn first, then the elbow leads with the forearm trailing, then the forearm snaps through.",
        needsTarget: true,
      },
    ],
    checks: [
      {
        id: "elbow-bent-on-lead",
        label: "Elbow bent as it leads",
        measures:
          "Throwing-elbow angle from the hip turn until the elbow leads past your body (180° is straight). Straightening early shows as a big angle. From the side the forearm trails behind the elbow across the picture, so the bend is visible. Placeholder threshold.",
        measure: { kind: "value", source: ELBOW_ANGLE, aggregate: "median" },
        window: { from: "step:hips", to: "step:elbow-lead", endOffsetMs: 100 },
        pass: { max: 130 },
        warnMargin: 15,
        views: ["side"],
        cues: {
          aboveMax: ["Keep the elbow bent. Elbow first.", "Don't straighten early. Lead with the elbow.", "Forearm trails, elbow leads"],
          pass: ["Elbow leading, nice.", "Good, the forearm trailed."],
          fixed: "That's it, the elbow led.",
          cantSee: "I lost your throwing arm. Keep it on the phone's side.",
        },
        tryDrillId: "forehand-short-flicks",
      },
      {
        id: "hips-before-arm",
        label: "Hips turn before the arm",
        measures:
          "Time from the hips starting to turn (side-on hips narrow quickly in the picture) to the elbow leading past your body, in milliseconds. The side view only gives a rough hip-turn moment. Threshold from the app's 'hips fire → power pocket' range.",
        measure: { kind: "gap", from: "hip-turn-start", to: "step:elbow-lead" },
        pass: { min: edge(HIPS_FIRE_TO_POCKET.target.min) },
        warnMargin: edge(HIPS_FIRE_TO_POCKET.target.min) - edge(HIPS_FIRE_TO_POCKET.watch.min),
        idealRangeId: HIPS_FIRE_TO_POCKET.key,
        views: ["side"],
        cues: {
          belowMin: ["Hips first, then the elbow", "Turn the hips, let the arm follow", "Let the body pull the arm through"],
          pass: ["Hips first. Nice.", "Good order."],
          fixed: "Better, hips before the arm.",
          cantSee: "I couldn't time the hips on that one.",
        },
        tryDrillId: "hips-lead-rotations",
      },
      forearmThroughCheck("snap"),
      finishSteadyCheck("finish"),
    ],
    sequence: {
      readyCue: "Stand still, side-on, chest to the phone.",
      restMs: 1500,
      defaultTempo: "slow",
      steps: [
        {
          id: "back",
          cue: "Disc back",
          reCue: "Take the disc back a bit",
          detect: { source: "hand-forward", max: -0.15, hysteresis: 0.05, holdMs: 200 },
          timeoutMs: 4000,
        },
        {
          id: "hips",
          cue: "Turn the hips",
          reCue: "Hips first. Open them up.",
          detect: { source: "hip-width", transform: "rate", max: -0.2, hysteresis: 0.08, holdMs: 0 },
          timeoutMs: 4000,
        },
        {
          id: "elbow-lead",
          cue: "Elbow leads",
          reCue: "Bring the elbow forward",
          detect: { source: "hand-forward", min: -0.05, hysteresis: 0.05, holdMs: 0 },
          timeoutMs: 4000,
        },
        {
          id: "snap",
          cue: "Snap through",
          reCue: "Let the forearm go",
          detect: { source: "hand-forward", min: 0.2, hysteresis: 0.05, holdMs: 0 },
          timeoutMs: 4000,
        },
        {
          id: "finish",
          cue: "Hold the finish",
          reCue: "Hold it still",
          detect: { source: "hip-position", transform: "abs-rate", max: 0.08, hysteresis: 0.04, holdMs: 1200 },
          timeoutMs: 5000,
        },
      ],
    },
    nextDrillId: "forehand-plant-and-turn",
  },

  // -------------------------------------------------------------------------------------------
  "forehand-plant-and-turn": {
    repType: "sequence",
    intro: "Forehand plant and turn, dry. I'll call each step and wait: step and plant, turn over it, freeze.",
    safety: "Dry reps only: hold on to the disc. Flat, grippy ground, and keep the phone out of the disc's line.",
    limits:
      "From the side the camera sees the step, the plant knee and the head moving forward. It can't see which way the plant foot points, or the foot itself sliding: it watches the knee and head instead, which drift forward when you slide. The hip turn is read from side-on hips looking narrower as they open, so the turn is a rough estimate. Timing needs a steady 15 or more frames per second. All numbers are estimates.",
    views: [
      {
        view: "side",
        framing: "full-body",
        requiredLandmarks: ["plant-knee", "plant-ankle"],
        repTarget: 6,
        placement:
          "Put the phone to the side of your throwing line, at right angles to it, 4 to 7 metres away, at about hip height, so your whole body and your step fit in the picture. Stand side-on to the target with your chest toward the phone.",
        instructions:
          "Stand one step behind your plant mark, feet close together, chest toward the phone. I'll call each step. Step onto the mark with the plant foot, turn the hips over it, then freeze until I give feedback. Step back to the start each time.",
        needsTarget: true,
      },
    ],
    checks: [
      {
        id: "head-over-plant",
        label: "Turn over the plant, don't slide",
        measures:
          "How far your head travels forward and back from the plant until you freeze, in body heights. From the side, sliding or lunging past the plant shows as the head moving along the target line. Threshold from the app's 'head movement during the throw' range.",
        measure: { kind: "sway", point: "head", axis: "x" },
        window: { from: "plant", to: "step:freeze" },
        pass: { max: edge(HEAD_SWAY.target.max) },
        warnMargin: edge(HEAD_SWAY.watch.max) - edge(HEAD_SWAY.target.max),
        idealRangeId: HEAD_SWAY.key,
        views: ["side"],
        cues: {
          aboveMax: ["Turn over the plant, don't slide forward", "Stay over the front foot and spin", "Rotate on the spot"],
          pass: ["Turned over the plant. Nice.", "Good, you stayed put."],
          fixed: "Better, you turned instead of sliding.",
          cantSee: "I couldn't follow your head on that one.",
        },
        tryDrillId: "plant-and-freeze",
      },
      {
        id: "plant-knee-soft",
        label: "Plant knee firm, not locked",
        measures:
          "Hip–knee–ankle angle of the plant leg just after it lands (180° is straight). Side view: the knee bends across the picture there. Threshold from the app's 'plant knee at plant' range.",
        measure: { kind: "value", source: "plant-knee-angle", aggregate: "median" },
        window: { from: "plant", to: "plant", endOffsetMs: 150 },
        pass: { min: edge(PLANT_KNEE.target.min), max: edge(PLANT_KNEE.target.max) },
        warnMargin: Math.min(edge(PLANT_KNEE.target.min) - edge(PLANT_KNEE.watch.min), edge(PLANT_KNEE.watch.max) - edge(PLANT_KNEE.target.max)),
        idealRangeId: PLANT_KNEE.key,
        views: ["side"],
        cues: {
          belowMin: ["Firm up the front leg", "Less sink. Land on a firm leg."],
          aboveMax: ["A small bend in the plant knee", "Don't lock the front knee"],
          pass: ["Solid plant.", "Good front leg."],
          fixed: "Better, firm but not locked.",
          cantSee: "I can't see your plant leg clearly.",
        },
        tryDrillId: "one-step-brace",
      },
      {
        id: "knee-over-foot",
        label: "Knee stays over the foot",
        measures:
          "How far the plant knee gets ahead of the plant ankle toward the target, from the plant until you freeze, in body heights. Side view: forward drift runs across the picture. Placeholder threshold.",
        measure: { kind: "value", source: "plant-knee-ahead", aggregate: "max" },
        window: { from: "plant", to: "step:freeze" },
        pass: { max: 0.1 },
        warnMargin: 0.03,
        views: ["side"],
        cues: {
          aboveMax: ["Keep the knee over the foot", "Brace the front leg. Turn, don't drift."],
          pass: ["Knee over the foot, good."],
          fixed: "Better, the knee stayed over the foot.",
          cantSee: "I can't see your plant knee clearly.",
        },
        tryDrillId: "one-step-brace",
      },
      finishSteadyCheck("freeze"),
    ],
    sequence: {
      ready: { source: "stride-width", max: 0.15, hysteresis: 0.03 },
      readyCue: "Stand one step behind your mark.",
      restMs: 2500,
      defaultTempo: "slow",
      steps: [
        {
          id: "plant",
          cue: "Step and plant",
          reCue: "Step onto your mark",
          detect: { source: "stride-width", min: 0.25, hysteresis: 0.05, holdMs: 250 },
          timeoutMs: 4000,
        },
        {
          id: "turn",
          cue: "Turn over it",
          reCue: "Turn the hips over the foot",
          detect: { source: "hip-width", transform: "rate", max: -0.2, hysteresis: 0.08, holdMs: 0 },
          timeoutMs: 4000,
        },
        {
          id: "freeze",
          cue: "Freeze",
          reCue: "Hold still",
          detect: { source: "hip-position", transform: "abs-rate", max: 0.08, hysteresis: 0.04, holdMs: 1500 },
          timeoutMs: 5000,
        },
      ],
    },
    nextDrillId: "forehand-elbow-lead",
  },
};
