/**
 * Drills borrowed from other throws and swings, plus bodyweight workouts.
 *
 * - Forehand ≈ a baseball pitch: weight back, stride onto a front foot pointing at the target, hips
 *   then trunk then arm, the elbow leading and the forearm whipping through.
 * - Backhand ≈ a one-handed tennis backhand (and the lower body of batting): a closed stance, the
 *   front leg driving the turn, the shoulders staying a little behind the hips into the pull.
 * - Workouts: bodyweight only (no equipment assumed), for the legs and trunk that throwing uses.
 *
 * Sources and how well each comparison transfers: docs/RESEARCH-THROWING-BIOMECHANICS.md. None of
 * these drills has been tested on disc golfers; every live threshold is a placeholder unless it
 * comes from IDEAL_RANGES. Coached (live) versions only where the camera can actually judge the move.
 */
import type { AngleSource } from "../../core/live/types";
import { IDEAL_RANGES } from "../../core/measurements/idealRanges";
import type { Drill } from "../schema";
import { FOOTING, PHONE_OUT_OF_LINE, STOP_WITH_PAIN, WARM_UP } from "./common";

type LiveScript = NonNullable<Drill["live"]>;
type LiveCheck = LiveScript["checks"][number];

const FOREARM_THROUGH = IDEAL_RANGES["elbow-at-release-forehand"];
const ARM_EXTENDS = IDEAL_RANGES["elbow-at-release"];
const HIPS_FIRE_TO_POCKET = IDEAL_RANGES["hips-fire-to-pocket"];
const FOREHAND_ARM = IDEAL_RANGES["arm-torso-angle-forehand"];
const PLANT_KNEE = IDEAL_RANGES["plant-knee-at-plant"];
const HEAD_SWAY = IDEAL_RANGES["head-sway"];
const FINISH_SWAY = IDEAL_RANGES["follow-through-sway"];

/** A band edge that must exist (every range used here defines the edges read). */
function edge(v: number | undefined): number {
  if (v === undefined) throw new Error("IDEAL_RANGES edge missing");
  return v;
}

const ELBOW_ANGLE: AngleSource = { angle: ["throw-shoulder", "throw-elbow", "throw-wrist"] };
const ARM_TO_SIDE: AngleSource = { angle: ["throw-hip", "throw-shoulder", "throw-elbow"] };

const PITCH_EVIDENCE =
  "Adapted from common baseball pitching drills for the forehand, which research suggests moves like a pitch (docs/RESEARCH-THROWING-BIOMECHANICS.md). Written for this app; not tested on disc golfers. The live cues are rough 2D estimates with placeholder thresholds, not scientifically validated.";
const TENNIS_EVIDENCE =
  "Adapted from the one-handed tennis backhand, the closest studied stroke to a disc golf backhand (docs/RESEARCH-THROWING-BIOMECHANICS.md). Written for this app; not tested on disc golfers. The live cues are rough 2D estimates with placeholder thresholds, not scientifically validated.";
const WORKOUT_EVIDENCE =
  "A standard bodyweight exercise, chosen for the legs, balance and trunk rotation that throwing uses. Written for this app; general fitness, not scientifically validated for disc golf and not medical advice.";

const DRY_FOREHAND = "Dry reps only: hold on to the disc (or a towel). The phone is on your throwing-arm side, which is where a forehand flies.";
const SIDE_UPPER_FOREHAND =
  "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about chest height. It only needs to see you from the head to the hips. Stand side-on to the target with your chest toward the phone, so your throwing arm swings through on the phone's side.";
const SIDE_FULL =
  "Put the phone to the side of your throwing line, at right angles to it, 4 to 7 metres away, at about hip height, so your whole body and your step fit in the picture. Stand side-on to the target with your chest toward the phone.";
const SIDE_UPPER_BACKHAND =
  "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about chest height. It only needs to see you from the head to the hips. Stand side-on to the target, chest toward the phone.";

function forearmThrough(stepId: string): LiveCheck {
  return {
    id: "forearm-through",
    label: "Forearm snaps through",
    measures:
      "Straightest the throwing elbow gets in the half second after the snap (180° is straight). A forehand finishes with a bent arm, so the bar is lower than for a backhand. Threshold from the app's forehand release range.",
    measure: { kind: "value", source: ELBOW_ANGLE, aggregate: "max" },
    window: { from: `step:${stepId}`, to: `step:${stepId}`, endOffsetMs: 500 },
    pass: { min: edge(FOREARM_THROUGH.target.min) },
    warnMargin: edge(FOREARM_THROUGH.target.min) - edge(FOREARM_THROUGH.watch.min),
    idealRangeId: FOREARM_THROUGH.key,
    views: ["side"],
    cues: {
      belowMin: ["Let the forearm whip through", "Snap the forearm past the elbow"],
      pass: ["Good snap.", "Forearm through, nice."],
      fixed: "That's it, the forearm went through.",
      cantSee: "I lost your throwing arm. Keep it on the phone's side.",
    },
    tryDrillId: "forehand-towel-snaps",
  };
}

function finishSteady(stepId: string, tryDrillId = "finish-and-hold"): LiveCheck {
  return {
    id: "finish-steady",
    label: "Balanced finish",
    measures:
      "How much your head moves side to side in the picture while you hold the finish, in body heights. From the side that is forward and back wobble. Threshold from the app's balanced-finish range.",
    measure: { kind: "sway", point: "head", axis: "x" },
    window: { from: `step:${stepId}`, to: "rep-end" },
    pass: { max: edge(FINISH_SWAY.target.max) },
    warnMargin: edge(FINISH_SWAY.watch.max) - edge(FINISH_SWAY.target.max),
    idealRangeId: FINISH_SWAY.key,
    views: ["side"],
    cues: {
      aboveMax: ["Hold the finish still", "Finish balanced, then relax"],
      pass: ["Nice, balanced finish.", "Steady finish."],
      fixed: "Better, you held it still.",
      cantSee: "I couldn't judge your finish on that one.",
    },
    tryDrillId,
  };
}

function hipsBeforeArm(toStep: string, tryDrillId: string): LiveCheck {
  return {
    id: "hips-before-arm",
    label: "Hips turn before the arm",
    measures:
      "Time from the hips starting to turn (side-on hips narrow quickly in the picture) to the arm coming through, in milliseconds. The side view only gives a rough hip-turn moment. Threshold from the app's 'hips fire → power pocket' range.",
    measure: { kind: "gap", from: "hip-turn-start", to: `step:${toStep}` },
    pass: { min: edge(HIPS_FIRE_TO_POCKET.target.min) },
    warnMargin: edge(HIPS_FIRE_TO_POCKET.target.min) - edge(HIPS_FIRE_TO_POCKET.watch.min),
    idealRangeId: HIPS_FIRE_TO_POCKET.key,
    views: ["side"],
    cues: {
      belowMin: ["Hips first, then the arm", "Let the body pull the arm through"],
      pass: ["Hips first. Nice.", "Good order."],
      fixed: "Better, hips before the arm.",
      cantSee: "I couldn't time the hips on that one.",
    },
    tryDrillId,
  };
}

// =============================================================================================
// Forehand, from pitching
// =============================================================================================

export const FOREHAND_PITCHING_DRILLS: Drill[] = [
  {
    id: "forehand-rocker-throws",
    name: "Forehand Rocker Throws",
    objective: "Feel the body start the forehand: rock the weight back, then forward onto the front leg, and let the hips turn before the arm comes through (a pitcher's rocker drill).",
    skillLevel: "beginner",
    stage: "standstill",
    equipment: ["A disc (dry reps) or a few discs and a net", "Phone or laptop on a stand (optional, for the coach)"],
    gear: ["none"],
    setup: "Stand in your forehand stance with the feet already apart (front foot pointing roughly at the target), side-on, chest toward the phone.",
    steps: [
      "Rock the weight onto the back leg and take the disc back, elbow bent near your side.",
      "Rock forward onto the front leg. As the weight arrives, the hips start to turn toward the target.",
      "Only then does the elbow lead forward, with the forearm trailing.",
      "Snap the forearm through and hold a balanced finish on the front leg.",
    ],
    commonMistakes: ["Starting the arm before the weight has moved forward.", "Rocking without turning the hips (a push, not a turn).", "Falling off the front leg after release."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Start at half effort; stop if the inner elbow aches.", PHONE_OUT_OF_LINE],
    dosage: { reps: "3 sets of 8 slow rocks", duration: "10 minutes", frequency: "2–4 times a week" },
    whatToObserve: ["The hips turn before the arm comes through.", "The forearm whips through after the elbow.", "A steady finish on the front leg."],
    relatedMeasurementIds: ["interval-pelvis-start-to-power-pocket", "interval-torso-to-arm", "elbow-angle-at-release"],
    relatedEvents: ["pelvis-rotation-start", "arm-acceleration", "release"],
    relatedTechDiscMetrics: ["speed", "spin"],
    followUpTest: "Film 5 standstill forehands from behind in slow motion; check that the torso turns before the arm accelerates.",
    relatedResourceIds: [],
    styles: ["forehand"],
    topics: ["forehand", "sequencing"],
    origin: "app-original",
    evidenceNote: PITCH_EVIDENCE,
    live: {
      repType: "sequence",
      intro: "Forehand rocker throws, dry. I'll call each step and wait: rock back, rock forward and turn the hips, elbow leads, snap through, hold the finish.",
      safety: DRY_FOREHAND,
      limits:
        "Dry reps: the camera can't see the disc. From the side it sees the wrist moving along the target line, the elbow bend and the hips turning (side-on hips look narrower as they open), so the hip timing is rough. At slow speed the coach waits between steps, so the hips-first check only checks the order. Only head to hips needs to be in the picture. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement: SIDE_UPPER_FOREHAND,
          instructions:
            "Forehand stance, feet apart, side-on, chest toward the phone. Stand still and I'll call each step. Rock the weight back and forward; the hips turn as the weight arrives, then the elbow leads.",
          needsTarget: true,
        },
      ],
      checks: [hipsBeforeArm("elbow-lead", "hips-lead-rotations"), forearmThrough("snap"), finishSteady("finish")],
      sequence: {
        readyCue: "Stand still in your forehand stance, chest to the phone.",
        restMs: 1500,
        defaultTempo: "slow",
        steps: [
          { id: "back", cue: "Rock back", reCue: "Weight onto the back leg, disc back", detect: { source: "hand-forward", max: -0.15, hysteresis: 0.05, holdMs: 300 }, timeoutMs: 4000 },
          { id: "hips", cue: "Rock forward, turn the hips", reCue: "Weight forward, hips turn", detect: { source: "hip-width", transform: "rate", max: -0.2, hysteresis: 0.08, holdMs: 0 }, timeoutMs: 4000 },
          { id: "elbow-lead", cue: "Elbow leads", reCue: "Bring the elbow forward", detect: { source: "hand-forward", min: -0.05, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 4000 },
          { id: "snap", cue: "Snap through", reCue: "Let the forearm go", detect: { source: "hand-forward", min: 0.2, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 4000 },
          { id: "finish", cue: "Hold the finish", reCue: "Hold it still", detect: { source: "hip-position", transform: "abs-rate", max: 0.08, hysteresis: 0.04, holdMs: 1200 }, timeoutMs: 5000 },
        ],
      },
      nextDrillId: "forehand-stride-and-hold",
    },
  },
  {
    id: "forehand-towel-snaps",
    name: "Forehand Towel Snaps",
    objective: "Practise the elbow leading with a little space under it and the forearm snapping through, with a towel instead of a disc (a pitcher's towel drill).",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["A small hand towel", "Phone or laptop on a stand (optional, for the coach)"],
    gear: ["none"],
    setup: "Hold a small towel by one corner in your forehand hand. Forehand stance, side-on, chest toward the phone.",
    steps: [
      "Take the towel back with the elbow bent, a hand's width of space between the elbow and your ribs.",
      "Turn the hips, and let the elbow lead forward with the towel trailing.",
      "Snap the forearm through so the towel cracks out in front of you, toward the target.",
      "Hold the finish for a moment.",
    ],
    commonMistakes: ["Pinning the elbow to the ribs.", "Straightening the arm early so the towel swings instead of snapping.", "Only the arm moving, hips still."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Smooth snaps at first; stop if the inner elbow aches.", "Check nothing breakable is within reach of the towel."],
    dosage: { reps: "3 sets of 10", duration: "5–8 minutes", frequency: "Most days" },
    whatToObserve: ["The elbow leads with space under it.", "The towel snaps out in front, not off to the side."],
    relatedMeasurementIds: ["arm-torso-angle-power-pocket", "elbow-angle-at-release"],
    relatedEvents: ["elbow-extension", "release"],
    relatedTechDiscMetrics: ["spin"],
    followUpTest: "Film 5 forehands from a front-oblique angle; compare the upper arm vs torso angle and the elbow angle at release with your baseline.",
    relatedResourceIds: [],
    styles: ["forehand"],
    topics: ["forehand", "arm-path"],
    origin: "app-original",
    evidenceNote: PITCH_EVIDENCE,
    live: {
      repType: "sequence",
      intro: "Forehand towel snaps. I'll call each step and wait: towel back, elbow leads, snap, hold.",
      safety: "Smooth snaps; stop if the inner elbow aches. Keep the phone out of the towel's reach.",
      limits:
        "The camera can't see the towel. From the side it sees the elbow bend and the upper arm's angle to your side, but not the elbow drifting toward the phone, so the elbow-space check is rough. Only head to hips needs to be in the picture. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 10,
          placement: SIDE_UPPER_FOREHAND,
          instructions: "Towel in your forehand hand, side-on, chest toward the phone. I'll call each step. Keep a little space under the elbow as it leads.",
          needsTarget: true,
        },
      ],
      checks: [
        {
          id: "elbow-bent-on-lead",
          label: "Elbow bent as it leads",
          measures: "Throwing-elbow angle while the elbow leads (180° is straight). Straightening early shows as a big angle. Placeholder threshold.",
          measure: { kind: "value", source: ELBOW_ANGLE, aggregate: "median" },
          window: { from: "step:back", to: "step:elbow-lead", endOffsetMs: 100 },
          pass: { max: 130 },
          warnMargin: 15,
          views: ["side"],
          cues: {
            aboveMax: ["Keep the elbow bent. Elbow first.", "Don't straighten early."],
            pass: ["Elbow leading, nice."],
            fixed: "That's it, the elbow led.",
            cantSee: "I lost your throwing arm. Keep it on the phone's side.",
          },
          tryDrillId: "forehand-elbow-lead",
        },
        {
          id: "elbow-off-ribs",
          label: "Space under the elbow",
          measures:
            "Angle at the throwing shoulder between the side of your body and the upper arm while the elbow leads (small = elbow pinned to the ribs). From the side this is a rough reading. Threshold from the app's forehand upper-arm range.",
          measure: { kind: "value", source: ARM_TO_SIDE, aggregate: "median" },
          window: { from: "step:back", to: "step:elbow-lead", endOffsetMs: 100 },
          pass: { min: edge(FOREHAND_ARM.target.min) },
          warnMargin: edge(FOREHAND_ARM.target.min) - edge(FOREHAND_ARM.watch.min),
          idealRangeId: FOREHAND_ARM.key,
          views: ["side"],
          cues: {
            belowMin: ["A little space under the elbow", "Elbow off the ribs"],
            pass: ["Good space under the elbow."],
            fixed: "Better, the elbow's off your side.",
            cantSee: "I can't see your elbow clearly. Face the phone a bit more.",
          },
        },
        forearmThrough("snap"),
      ],
      sequence: {
        readyCue: "Stand still, side-on, chest to the phone.",
        restMs: 1200,
        defaultTempo: "slow",
        steps: [
          { id: "back", cue: "Towel back", reCue: "Take the towel back", detect: { source: "hand-forward", max: -0.15, hysteresis: 0.05, holdMs: 200 }, timeoutMs: 4000 },
          { id: "elbow-lead", cue: "Elbow leads", reCue: "Elbow forward first", detect: { source: "hand-forward", min: -0.05, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 4000 },
          { id: "snap", cue: "Snap", reCue: "Snap it out", detect: { source: "hand-forward", min: 0.2, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 4000 },
          { id: "hold", cue: "Hold", reCue: "Hold it", detect: { source: "hand-forward", min: 0.05, hysteresis: 0.05, holdMs: 800 }, timeoutMs: 4000 },
        ],
      },
      nextDrillId: "forehand-rocker-throws",
    },
  },
  {
    id: "forehand-stride-and-hold",
    name: "Forehand Stride and Hold",
    objective: "Land on a firm front leg with the foot pointing roughly at the target and hold that position before turning through (a pitcher's stride drill).",
    skillLevel: "intermediate",
    stage: "one-step",
    equipment: ["A disc to hold (no throwing)", "A mark on the ground for the front foot", "Phone or laptop on a stand (optional, for the coach)"],
    gear: ["none"],
    setup: "Stand one step behind your forehand plant mark, feet together, side-on, chest toward the phone.",
    steps: [
      "Stride onto the mark with the front foot pointing roughly at the target, and land on a firm, slightly bent leg.",
      "Hold that landing still for a moment, hips and shoulders still closed, the disc back.",
      "Now turn through over the front leg and hold the finish.",
    ],
    commonMistakes: ["Landing with the foot turned across the target line.", "Turning the hips before the foot is down.", "Sinking or wobbling on the landing leg."],
    safety: [WARM_UP, STOP_WITH_PAIN, FOOTING, PHONE_OUT_OF_LINE],
    dosage: { reps: "3 sets of 6", duration: "10 minutes", frequency: "2–3 times a week" },
    whatToObserve: ["The front foot points roughly at the target.", "A still, balanced landing before the turn."],
    relatedMeasurementIds: ["plant-foot-angle-at-plant", "plant-knee-angle-at-plant", "head-sway-throw"],
    relatedEvents: ["plant-foot-contact", "pelvis-rotation-start"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 forehands from behind; compare the plant-foot angle with your baseline.",
    relatedResourceIds: [],
    styles: ["forehand"],
    topics: ["forehand", "plant-and-brace", "balance"],
    origin: "app-original",
    evidenceNote: PITCH_EVIDENCE,
    live: {
      repType: "sequence",
      intro: "Forehand stride and hold, dry. I'll call each step and wait: stride and land, hold it, turn through, hold the finish.",
      safety: "Dry reps only: hold on to the disc. Flat, grippy ground, and keep the phone out of the disc's line.",
      limits:
        "From the side the camera sees the stride, the front knee and how still your head stays while you hold. It can't see which way the front foot points: check that by eye, or film from behind in Video Analysis. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "full-body",
          requiredLandmarks: ["plant-knee", "plant-ankle"],
          repTarget: 6,
          placement: SIDE_FULL,
          instructions: "Stand one step behind your mark, feet together, chest toward the phone. Stride onto the mark, hold still until I say turn, then turn through and hold the finish. Step back to the start each time.",
          needsTarget: false,
        },
      ],
      checks: [
        {
          id: "front-knee-firm",
          label: "Firm front leg",
          measures: "Hip–knee–ankle angle of the front leg just after it lands (180° is straight). Threshold from the app's 'plant knee at plant' range.",
          measure: { kind: "value", source: "plant-knee-angle", aggregate: "median" },
          window: { from: "plant", to: "plant", endOffsetMs: 150 },
          pass: { min: edge(PLANT_KNEE.target.min), max: edge(PLANT_KNEE.target.max) },
          warnMargin: Math.min(edge(PLANT_KNEE.target.min) - edge(PLANT_KNEE.watch.min), edge(PLANT_KNEE.watch.max) - edge(PLANT_KNEE.target.max)),
          idealRangeId: PLANT_KNEE.key,
          views: ["side"],
          cues: {
            belowMin: ["Firm up the front leg", "Less sink. Land on a firm leg."],
            aboveMax: ["A small bend in the front knee", "Don't lock the front knee"],
            pass: ["Solid landing.", "Good front leg."],
            fixed: "Better, firm but not locked.",
            cantSee: "I can't see your front leg clearly.",
          },
          tryDrillId: "forehand-plant-and-turn",
        },
        {
          id: "still-landing",
          label: "Still while you hold",
          measures: "How much your head moves forward and back while you hold the landing, in body heights. Threshold from the app's head-movement range.",
          measure: { kind: "sway", point: "head", axis: "x" },
          window: { from: "step:stride", to: "step:hold" },
          pass: { max: edge(HEAD_SWAY.target.max) },
          warnMargin: edge(HEAD_SWAY.watch.max) - edge(HEAD_SWAY.target.max),
          idealRangeId: HEAD_SWAY.key,
          views: ["side"],
          cues: {
            aboveMax: ["Land and stay still", "Hold the landing, don't drift"],
            pass: ["Nice still landing."],
            fixed: "Better, a still landing.",
            cantSee: "I couldn't follow your head on that one.",
          },
        },
        finishSteady("finish"),
      ],
      sequence: {
        ready: { source: "stride-width", max: 0.15, hysteresis: 0.03 },
        readyCue: "Stand one step behind your mark, feet together.",
        restMs: 2500,
        defaultTempo: "slow",
        steps: [
          { id: "stride", cue: "Stride and land", reCue: "Step onto your mark", detect: { source: "stride-width", min: 0.25, hysteresis: 0.05, holdMs: 250 }, timeoutMs: 4000 },
          { id: "hold", cue: "Hold it", reCue: "Hold still on the front leg", detect: { source: "hip-position", transform: "abs-rate", max: 0.08, hysteresis: 0.04, holdMs: 1500 }, timeoutMs: 5000 },
          { id: "turn", cue: "Now turn through", reCue: "Turn over the front leg", detect: { source: "hip-width", transform: "rate", max: -0.2, hysteresis: 0.08, holdMs: 0 }, timeoutMs: 4000 },
          { id: "finish", cue: "Hold the finish", reCue: "Hold it still", detect: { source: "hip-position", transform: "abs-rate", max: 0.08, hysteresis: 0.04, holdMs: 1200 }, timeoutMs: 5000 },
        ],
      },
      nextDrillId: "forehand-plant-and-turn",
    },
  },
];

// =============================================================================================
// Backhand, from the one-handed tennis backhand
// =============================================================================================

export const BACKHAND_TENNIS_DRILLS: Drill[] = [
  {
    id: "backhand-shadow-swings",
    name: "Backhand Shadow Swings (Tennis Style)",
    objective:
      "Rehearse a closed-stance backhand like a one-handed tennis backhand: shoulders turned well back, the front leg starts the turn, the hips lead, the shoulders stay a little behind, and the arm extends long through the finish.",
    skillLevel: "intermediate",
    stage: "standstill",
    equipment: ["A disc to hold (no throwing)", "Phone or laptop on a stand (optional, for the coach)"],
    gear: ["none"],
    setup: "Closed stance: side-on to the target, feet a little wider than the shoulders, chest toward the phone.",
    steps: [
      "Turn the shoulders back until your back is half toward the target, disc back and arm long.",
      "Push into the front leg so the hips start to turn first, shoulders still back.",
      "Let the hips pull the arm through, the elbow leading across the chest.",
      "Extend the arm long toward the target and hold the finish, balanced.",
    ],
    commonMistakes: ["Turning the shoulders and hips together.", "Swinging the arm before the front leg has started the turn.", "Cutting the finish short."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Turn smoothly; don't wrench the back.", PHONE_OUT_OF_LINE],
    dosage: { reps: "3 sets of 8", duration: "10 minutes", frequency: "2–4 times a week" },
    whatToObserve: ["The hips start before the arm comes through.", "A long, extended arm at the finish."],
    relatedMeasurementIds: ["interval-pelvis-to-torso-start", "interval-pelvis-start-to-power-pocket", "elbow-angle-at-release"],
    relatedEvents: ["pelvis-rotation-start", "torso-rotation-start", "power-pocket", "release"],
    relatedTechDiscMetrics: ["speed"],
    followUpTest: "Film 5 standstill backhands from behind in slow motion; check that the hips start turning before the shoulders.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["sequencing", "arm-path"],
    origin: "app-original",
    evidenceNote: TENNIS_EVIDENCE,
    live: {
      repType: "sequence",
      intro: "Tennis-style backhand shadow swings. I'll call each step and wait: shoulders back, front leg and hips go, pull through, extend and hold.",
      safety: "Dry reps only: hold on to the disc. Turn smoothly; keep the phone out of the disc's line.",
      limits:
        "From the side the camera sees the wrist along the target line, the elbow bend and the hips turning (side-on hips look narrower as they open), so the hip timing is rough, and the shoulders' own turn can't be timed from here. At slow speed the coach waits between steps, so the hips-first check only checks the order. Only head to hips needs to be in the picture. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement: SIDE_UPPER_BACKHAND,
          instructions: "Closed stance, side-on, chest toward the phone. I'll call each step. The front leg starts the turn, the hips go first, the shoulders follow, then the arm extends long.",
          needsTarget: true,
        },
      ],
      checks: [
        hipsBeforeArm("pull", "hips-lead-rotations"),
        {
          id: "arm-extends",
          label: "Arm long at the finish",
          measures: "Straightest the throwing elbow gets as you extend toward the target (180° is straight). Threshold from the app's backhand release range.",
          measure: { kind: "value", source: ELBOW_ANGLE, aggregate: "max" },
          window: { from: "step:pull", to: "step:extend", endOffsetMs: 300 },
          pass: { min: edge(ARM_EXTENDS.target.min) },
          warnMargin: edge(ARM_EXTENDS.target.min) - edge(ARM_EXTENDS.watch.min),
          idealRangeId: ARM_EXTENDS.key,
          views: ["side"],
          cues: {
            belowMin: ["Extend the arm long", "Reach out toward the target"],
            pass: ["Long finish, nice."],
            fixed: "Better, a long arm.",
            cantSee: "I lost your throwing arm on that one.",
          },
          tryDrillId: "towel-extension-snaps",
        },
        finishSteady("extend"),
      ],
      sequence: {
        readyCue: "Stand still in a closed stance, chest to the phone.",
        restMs: 1500,
        defaultTempo: "slow",
        steps: [
          { id: "back", cue: "Shoulders back", reCue: "Turn the shoulders back, disc back", detect: { source: "hand-forward", max: -0.3, hysteresis: 0.05, holdMs: 200 }, timeoutMs: 4000 },
          { id: "hips", cue: "Front leg, hips go", reCue: "Push the front leg, turn the hips", detect: { source: "hip-width", transform: "rate", max: -0.3, hysteresis: 0.1, holdMs: 0 }, timeoutMs: 4000 },
          { id: "pull", cue: "Pull through", reCue: "Let the hips pull the arm", detect: { source: "hand-forward", min: -0.05, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 4000 },
          { id: "extend", cue: "Extend and hold", reCue: "Reach long and hold", detect: { source: "hand-forward", min: 0.15, hysteresis: 0.05, holdMs: 1000 }, timeoutMs: 4000 },
        ],
      },
      nextDrillId: "standstill-hips-first-throws",
    },
  },
];

// =============================================================================================
// Bodyweight workouts (no equipment)
// =============================================================================================

const WORKOUT_SAFETY = "General fitness, not medical advice. If you have a joint or back condition, check with a health professional first.";

export const WORKOUT_DRILLS: Drill[] = [
  {
    id: "reverse-lunges",
    name: "Reverse Lunges",
    objective: "Build a strong, steady front leg for the plant and brace: step back into a lunge and drive up through the front foot.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["Nothing", "Phone or laptop on a stand (optional, for the coach)"],
    gear: ["none"],
    setup: "Stand tall with the feet hip-width apart on flat ground, with room to step back.",
    steps: [
      "Step one foot back and lower the back knee toward the ground.",
      "Keep the front knee over the front foot and the chest tall.",
      "Drive up through the front foot back to standing. That's one rep.",
      "Do all the reps on one side, then switch.",
    ],
    commonMistakes: ["The front knee caving inward.", "Leaning far forward.", "Pushing off the back foot instead of the front one."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Only go as low as is comfortable.", WORKOUT_SAFETY],
    dosage: { reps: "2–3 sets of 8 per leg", duration: "About 8 minutes", frequency: "2–3 times a week" },
    whatToObserve: ["A steady front knee over the foot.", "A tall chest."],
    relatedMeasurementIds: [],
    relatedEvents: [],
    relatedTechDiscMetrics: [],
    followUpTest: "After two weeks, check whether 8 steady reps per leg feel easier.",
    relatedResourceIds: [],
    styles: ["backhand", "forehand"],
    topics: ["fitness", "plant-and-brace"],
    origin: "app-original",
    evidenceNote: WORKOUT_EVIDENCE,
    live: {
      repType: "workout-rep",
      intro: "Reverse lunges. Step back, lower, and drive up through the front foot. I'll count and give one short tip after a rep when it helps.",
      safety: "Stop if anything hurts. Only go as low as is comfortable.",
      limits: "From the side the camera sees how low you go and how far you lean. It can't see the knee caving in from here. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "full-body",
          repTarget: 8,
          placement: "Put the phone to your side, 3 to 6 metres away, at about hip height, so your whole body is in the picture, with room to step back.",
          instructions: "Turn side-on to the phone. Step back into a lunge and drive up through the front foot. I'll count.",
          rep: { signal: "knee-angle", armAbove: 160, activeMax: 130, exitMargin: 10, minActiveMs: 300 },
          needsTarget: false,
        },
      ],
      checks: [
        {
          id: "lunge-depth",
          label: "Comfortable depth",
          measures: "Smallest knee angle in the rep (180° is straight). Placeholder threshold.",
          measure: { kind: "value", source: "knee-angle", aggregate: "min" },
          pass: { max: 110 },
          warnMargin: 15,
          views: ["side"],
          cues: {
            aboveMax: ["A little lower, only if comfortable"],
            pass: ["Good depth."],
            fixed: "Good, a bit deeper.",
            cantSee: "I can't see your legs clearly. Turn side-on.",
          },
        },
        {
          id: "lunge-chest-tall",
          label: "Chest tall",
          measures: "How far the line from hips to shoulders leans from vertical, at its most. Placeholder threshold.",
          measure: { kind: "value", source: "trunk-lean", aggregate: "max" },
          pass: { max: 30 },
          warnMargin: 8,
          views: ["side"],
          cues: {
            aboveMax: ["Chest up a little", "Stay tall as you go down"],
            pass: ["Nice and tall."],
            fixed: "Better, chest taller.",
            cantSee: "I can't see your back clearly. Turn side-on.",
          },
        },
      ],
      nextDrillId: "single-leg-balance-reach",
    },
  },
  {
    id: "single-leg-balance-reach",
    name: "Single-Leg Balance Reach",
    objective: "Train balance on one leg, the way you finish over the plant foot.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["Nothing (a wall or chair nearby for safety)"],
    gear: ["none"],
    setup: "Stand on one leg next to a wall or chair, the standing knee slightly soft.",
    steps: [
      "Balance on one leg for a moment.",
      "Reach the free foot forward, then out to the side, then behind you, lightly tapping the ground each time.",
      "Come back to standing tall between reaches.",
      "Do 3 rounds, then switch legs.",
    ],
    commonMistakes: ["Locking the standing knee.", "Letting the hips drop to one side.", "Rushing the reaches."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Keep a wall or chair within reach.", WORKOUT_SAFETY],
    dosage: { reps: "3 rounds of 3 reaches per leg", duration: "About 5 minutes", frequency: "Most days" },
    whatToObserve: ["A steady standing leg.", "Level hips."],
    relatedMeasurementIds: [],
    relatedEvents: [],
    relatedTechDiscMetrics: [],
    followUpTest: "After two weeks, check whether you can do all the reaches without touching the wall.",
    relatedResourceIds: [],
    styles: ["backhand", "forehand"],
    topics: ["fitness", "balance"],
    origin: "app-original",
    evidenceNote: WORKOUT_EVIDENCE,
  },
  {
    id: "split-stance-trunk-turns",
    name: "Split-Stance Trunk Turns",
    objective: "Loosen up the trunk turn the throw needs: turn the shoulders over still hips, then let the hips lead the turn back.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["Nothing"],
    gear: ["none"],
    setup: "Stand in a split stance (one foot a step ahead), arms folded across your chest.",
    steps: [
      "Keeping the hips still, turn the shoulders slowly toward the front leg, then away from it.",
      "Now let the hips start the turn and the shoulders follow, slowly.",
      "Breathe out as you turn. Switch the front foot halfway.",
    ],
    commonMistakes: ["Bouncing into the end of the turn.", "Holding the breath.", "Moving the hips during the shoulders-only part."],
    safety: [STOP_WITH_PAIN, "Slow, controlled turns only; never force the end range.", WORKOUT_SAFETY],
    dosage: { reps: "2 sets of 8 turns each way", duration: "About 4 minutes", frequency: "Most days, and before throwing" },
    whatToObserve: ["Smooth turns with the hips still in the first part.", "Hips first in the second part."],
    relatedMeasurementIds: [],
    relatedEvents: [],
    relatedTechDiscMetrics: [],
    followUpTest: "After two weeks, notice whether the shoulders turn further with the hips still.",
    relatedResourceIds: [],
    styles: ["backhand", "forehand"],
    topics: ["fitness", "sequencing"],
    origin: "app-original",
    evidenceNote: WORKOUT_EVIDENCE,
  },
  {
    id: "push-up-plus",
    name: "Push-Up Plus",
    objective: "Build the shoulder-blade control and pushing strength that keeps the throwing shoulder stable.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["Nothing (a bench or wall for an easier version)"],
    gear: ["none"],
    setup: "Hands under the shoulders on the floor, a bench or a wall, body in a straight line.",
    steps: [
      "Lower the chest toward the floor (or bench, or wall) with the elbows at about 45° to your sides.",
      "Push back up.",
      "At the top, push a little further so the shoulder blades spread apart (the 'plus'). That's one rep.",
    ],
    commonMistakes: ["Letting the hips sag.", "Flaring the elbows straight out to the sides.", "Skipping the 'plus' at the top."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Use a wall or bench if floor push-ups are too hard.", WORKOUT_SAFETY],
    dosage: { reps: "2–3 sets of 8–12", duration: "About 5 minutes", frequency: "2–3 times a week" },
    whatToObserve: ["A straight body line.", "The shoulder blades spreading at the top."],
    relatedMeasurementIds: [],
    relatedEvents: [],
    relatedTechDiscMetrics: [],
    followUpTest: "After two weeks, check whether you can do a few more steady reps.",
    relatedResourceIds: [],
    styles: ["backhand", "forehand"],
    topics: ["fitness"],
    origin: "app-original",
    evidenceNote: WORKOUT_EVIDENCE,
  },
  {
    id: "lateral-bounds",
    name: "Lateral Bounds",
    objective: "Build sideways power and a stable landing on one leg, like moving into the plant.",
    skillLevel: "intermediate",
    stage: "no-throw",
    equipment: ["Nothing", "Flat, grippy ground with room to the sides"],
    gear: ["none"],
    setup: "Stand on one leg with the knee slightly bent and room to bound sideways.",
    steps: [
      "Push off sideways and land on the other leg.",
      "Stick the landing for a moment: knee over the foot, chest up, balanced.",
      "Bound back the other way. Start small and only go further once the landings are steady.",
    ],
    commonMistakes: ["The landing knee caving inward.", "Bounding further than you can land steadily.", "Landing stiff-legged."],
    safety: [WARM_UP, STOP_WITH_PAIN, FOOTING, "Start with small bounds; skip this one if your knees or ankles are sore.", WORKOUT_SAFETY],
    dosage: { reps: "2–3 sets of 6 per side", duration: "About 5 minutes", frequency: "1–2 times a week" },
    whatToObserve: ["Steady, quiet landings.", "The knee tracking over the foot."],
    relatedMeasurementIds: [],
    relatedEvents: [],
    relatedTechDiscMetrics: [],
    followUpTest: "After two weeks, check whether you can bound a little further and still stick the landing.",
    relatedResourceIds: [],
    styles: ["backhand", "forehand"],
    topics: ["fitness", "balance", "plant-and-brace"],
    origin: "app-original",
    evidenceNote: WORKOUT_EVIDENCE,
  },
];
