/**
 * Easy, no-equipment drills for the fixes that had too few of their own (issue #60). The 2-week
 * plan only uses drills that need nothing but a disc and the phone, are not advanced, and have a
 * Live Coach script (src/core/plan/generate.ts, planEligible); these fill those gaps.
 *
 * Every drill here is NEW AND AWAITING THE OWNER'S REVIEW (listed in docs/LIVE-COACH-AUTHORING.md,
 * "New drills awaiting owner review"). Each one is grounded in a finding of
 * docs/RESEARCH-THROWING-BIOMECHANICS.md, cited in its evidenceNote.
 *
 * Written for beginners and read aloud: the view's `instructions` and the script's `safety` line
 * are spoken before the reps, so they use short sentences and ask for slow, low-effort, dry reps
 * (hold on to the disc). Each drill is a few minutes. Thresholds come from IDEAL_RANGES where the
 * measure is the same; everything else is marked PLACEHOLDER.
 */
import { IDEAL_RANGES } from "../../core/measurements/idealRanges";
import type { AngleSource } from "../../core/live/types";
import type { Drill } from "../schema";
import { FOOTING, STOP_WITH_PAIN, WARM_UP } from "./common";
import {
  FACING_TARGET_FEET_REAR,
  FEET_TOGETHER,
  HIPS_OPEN_REAR,
  HIPS_OPEN_SIDE,
  HOLD_STILL,
  PLANT_DOWN_REAR,
  REAR_LIMITS_NOTE,
  hipsAfterPlantCheck,
  hipsBeforeShouldersCheck,
  ideal,
  idealLowerLimit,
  rearPlacement,
  reachBackStep,
  type LiveCheck,
  type SequenceStep,
} from "./live-shared";


// ------------------------------------------------------------------------------------------------
// Shared text
// ------------------------------------------------------------------------------------------------

/** One honest evidence line per drill; `basis` names the research finding it applies. */
function evidence(basis: string): string {
  return `Written for this app from ${basis} (docs/RESEARCH-THROWING-BIOMECHANICS.md). Not tested on disc golfers; new and awaiting the owner's review. The live checks are rough 2D estimates with placeholder thresholds, not scientifically validated.`;
}

const EASY = "Slow and easy: about a quarter of your normal speed, low effort. Hold on to the disc.";
const DOSAGE = { reps: "6–8 slow reps", duration: "About 3–4 minutes", frequency: "Most days" };

const SIDE_UPPER =
  "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about chest height. It only needs to see you from the head to the hips. Stand side-on to the target, chest toward the phone.";
const SIDE_UPPER_FOREHAND =
  "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about chest height. It only needs to see you from the head to the hips. Stand side-on to the target with your chest toward the phone, so your throwing arm swings through on the phone's side.";
const SIDE_FULL =
  "Put the phone to the side of your throwing line, at right angles to it, 4 to 6 metres away, at about hip height, so your whole body and your step fit in the picture. Stand side-on to the target, chest toward the phone.";
const SIDE_LOWER =
  "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about knee height. It only needs to see you from the hips down. Stand side-on to the target, chest toward the phone.";

const UPPER_NOTE = "Only your head to hips need to be in the picture. All numbers are 2D estimates from one camera.";
const HIP_SIDE_NOTE = "From the side, the hips look a little narrower as they open, so the hip-turn moment is a rough estimate.";

const ELBOW_ANGLE: AngleSource = { angle: ["throw-shoulder", "throw-elbow", "throw-wrist"] };

// ------------------------------------------------------------------------------------------------
// Checks shared by several drills here
// ------------------------------------------------------------------------------------------------

/** Plant, then hips, from the side (rough there): only the ideal range's lower limit, amber widened. */
const HIPS_NOT_BEFORE_PLANT_SIDE: LiveCheck = {
  id: "hips-not-before-plant",
  label: "Plant, then hips",
  measures:
    "Time from the plant (foot stops moving) to the hips starting to open, in milliseconds; negative means the hips went first. The lower limit is the ideal range's (−40 ms). From the side the hip start is rough, so the amber band is wider and no upper limit is used.",
  measure: { kind: "gap", from: "plant", to: "hip-turn-start" },
  pass: { min: IDEAL_RANGES["plant-to-hips-fire"].target.min },
  warnMargin: 60,
  views: ["side"],
  cues: {
    belowMin: ["Land first.", "Land, then turn the hips."],
    pass: ["Good. Plant, then hips.", "Nice order."],
    fixed: "Better, plant first.",
    cantSee: "Couldn't time the hips.",
  },
  tryDrillId: "land-then-turn",
};

/** The disc is still back when the hips start to open (side view). `max`: how far back counts. */
function armWaitsCheck(max: number, tryDrillId: string): LiveCheck {
  return {
    id: "arm-waits-for-hips",
    label: "Disc still back when hips go",
    measures:
      "Where your throwing hand is when the hips start to open: still behind your shoulders means the hips led; already by your chest means the arm went first. Side view only: the hand moves across the picture there. The hip start is rough from the side. PLACEHOLDER threshold.",
    measure: { kind: "value", source: "hand-forward", aggregate: "median" },
    window: { from: "hip-turn-start", to: "hip-turn-start", endOffsetMs: 60 },
    pass: { max },
    warnMargin: 0.05,
    views: ["side"],
    cues: {
      aboveMax: ["Hips first, then the arm.", "Disc waits for the hips.", "Let the hips start it."],
      pass: ["Hips led. Nice.", "Good, the disc waited."],
      fixed: "Better, the hips led.",
      cantSee: "Couldn't see your hips.",
    },
    tryDrillId,
  };
}

/** Hips start turning a little before the arm comes through (ideal 'hips fire → power pocket', lower limit). */
function hipsBeforeArmCheck(toStep: string, tryDrillId: string): LiveCheck {
  return {
    id: "hips-before-arm",
    label: "Hips turn before the arm",
    measures:
      "Time from the hips starting to turn to the arm coming through, in milliseconds. From the side the hip start is a rough estimate. Threshold from the app's 'hips fire → power pocket' range.",
    measure: { kind: "gap", from: "hip-turn-start", to: `step:${toStep}` },
    ...ideal("hips-fire-to-pocket"),
    views: ["side"],
    cues: {
      belowMin: ["Hips first, then the arm.", "Body pulls the arm."],
      pass: ["Hips first. Nice.", "Good order."],
      fixed: "Better, hips before the arm.",
      cantSee: "Couldn't time the hips.",
    },
    tryDrillId,
  };
}

/** Plant knee stays over the plant ankle from the landing on (side view). PLACEHOLDER. */
function kneeOverFootCheck(max: number): LiveCheck {
  return {
    id: "knee-over-foot",
    label: "Knee over the foot",
    measures:
      "How far the plant knee gets ahead of the plant ankle toward the target after the landing, in body heights. Side view only: forward drift runs across the picture there. PLACEHOLDER threshold.",
    measure: { kind: "value", source: "plant-knee-ahead", aggregate: "max" },
    window: { from: "plant", to: "rep-end" },
    pass: { max },
    warnMargin: 0.03,
    views: ["side"],
    cues: {
      aboveMax: ["Knee over the foot.", "Brace. Knee over foot."],
      pass: ["Knee over the foot, good."],
      fixed: "Better, knee over foot.",
      cantSee: "Can't see your plant knee.",
    },
  };
}

/** Plant knee softly bent on landing: the ideal 'plant knee at plant' range, read just after the landing. */
const LANDING_KNEE_CHECK: LiveCheck = {
  id: "landing-knee",
  label: "Soft knee on landing",
  measures:
    "Hip–knee–ankle angle of the plant leg just after it lands (180° is straight), the same angle video analysis reads at plant. Side view: the knee bends across the picture there.",
  measure: { kind: "value", source: "plant-knee-angle", aggregate: "median" },
  window: { from: "plant", to: "plant", endOffsetMs: 150 },
  ...ideal("plant-knee-at-plant"),
  views: ["side"],
  cues: {
    belowMin: ["Land a little taller.", "Firm up the front leg."],
    aboveMax: ["Land with a soft knee.", "Don't lock the knee."],
    pass: ["Good landing knee.", "Solid landing."],
    fixed: "Better landing.",
    cantSee: "Can't see your plant leg.",
  },
};

/** How deep the throwing hand gets behind the shoulders over the rep. PLACEHOLDER (as in Reach-Back Line Check). */
const REACH_DEPTH_CHECK: LiveCheck = {
  id: "reach-depth",
  label: "Full reach-back",
  measures:
    "How far the throwing wrist gets behind the middle of your shoulders along the target line, in body heights (PLACEHOLDER: at least 0.35). Side view: the reach runs across the picture.",
  measure: { kind: "value", source: "hand-forward", aggregate: "min" },
  window: { from: "rep-start", to: "rep-end" },
  pass: { max: -0.35 },
  warnMargin: 0.07,
  views: ["side"],
  cues: {
    aboveMax: ["Reach a little further back.", "Long arm behind you.", "Full reach, nice and easy."],
    pass: ["Full reach. Good.", "Nice long reach."],
    fixed: "Better, that's a full reach.",
    cantSee: "Keep your hand in view.",
  },
  tryDrillId: "shoulder-turn-reaches",
};

/** Straight arm at the back. PLACEHOLDER (as in Reach-Back Line Check). */
function armLongCheck(window: LiveCheck["window"]): LiveCheck {
  return {
    id: "arm-long",
    label: "Arm long at the back",
    measures:
      "Shoulder–elbow–wrist angle as the hand reaches back (180° is straight; PLACEHOLDER: at least 150°). A bent elbow shortens the reach. Side view: the arm points back along the target line, across the picture.",
    measure: { kind: "value", source: ELBOW_ANGLE, aggregate: "max" },
    window,
    pass: { min: 150 },
    warnMargin: 10,
    views: ["side"],
    cues: {
      belowMin: ["Straight arm at the back.", "Long arm, straight elbow."],
      pass: ["Long arm. Good."],
      fixed: "Better, the arm is long.",
      cantSee: "Can't see your elbow.",
    },
  };
}

/** Full reach-back is a split second (owner): time the hand spends well back. PLACEHOLDER (as in Spring-Back Rhythm). */
const BRIEF_REACH_CHECK: LiveCheck = {
  id: "brief-reach",
  label: "Reach-back is brief",
  measures:
    "How long, in milliseconds, the throwing hand stays at least 0.3 body heights behind your shoulders (PLACEHOLDER: under 350 ms). Full reach-back is a split second; a long stay drags the arm. Side view: the reach runs across the picture.",
  measure: { kind: "held", source: "hand-forward", inRange: { max: -0.3 } },
  pass: { max: 350 },
  warnMargin: 150,
  views: ["side"],
  cues: {
    aboveMax: ["Bounce off the back.", "Reach and go, no pause.", "Like a ball off a wall."],
    pass: ["Springy. Good.", "Nice bounce off the back."],
    fixed: "That's it, no wait.",
    cantSee: "Couldn't time the reach.",
  },
  tryDrillId: "bounce-back-swings",
};

/** Elbow up and away from the body (owner ~90°; IDEAL target min, amber to the watch edge). Side, rough. */
const ELBOW_UP_AWAY_CHECK: LiveCheck = {
  id: "elbow-up-away",
  label: "Elbow up and away",
  measures:
    "Angle at the throwing shoulder between the torso (shoulder to hip) and the upper arm; about 90° is up and away, well under 80° is hugging (IDEAL_RANGES). The 120° top for a shrugged shoulder is a placeholder. Side view: this angle faces the camera when your chest faces the phone.",
  measure: { kind: "value", source: "arm-torso-angle", aggregate: "median" },
  pass: { min: IDEAL_RANGES["arm-torso-angle"].target.min, max: 120 },
  warnMargin: (IDEAL_RANGES["arm-torso-angle"].target.min ?? 80) - (IDEAL_RANGES["arm-torso-angle"].watch.min ?? 70),
  views: ["side"],
  cues: {
    belowMin: ["Elbow up, off your ribs.", "Make room under the elbow.", "Elbow out to the side."],
    aboveMax: ["Let the shoulder settle down.", "Elbow a touch lower."],
    pass: ["Good space under the elbow.", "Elbow up. Nice."],
    fixed: "Better, elbow's off your side.",
    cantSee: "Face me a bit more.",
  },
};

/** Elbow ahead of the chest line (owner ≥ 90°; IDEAL). Side, rough. */
const ELBOW_AHEAD_CHECK: LiveCheck = {
  id: "elbow-ahead",
  label: "Elbow ahead of chest line",
  measures:
    "Angle at the throwing shoulder between the line to the other shoulder and the upper arm; below about 90° the elbow has fallen behind the chest line (IDEAL_RANGES). Side view, read only while your chest faces the phone.",
  measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "median" },
  pass: { min: IDEAL_RANGES["shoulder-arm-angle"].target.min },
  warnMargin: (IDEAL_RANGES["shoulder-arm-angle"].target.min ?? 90) - (IDEAL_RANGES["shoulder-arm-angle"].watch.min ?? 80),
  views: ["side"],
  cues: {
    belowMin: ["Elbow in front of your chest.", "Bring the elbow forward."],
    pass: ["Elbow ahead. Good."],
    fixed: "That's it, elbow in front.",
    cantSee: "Turn your chest to me.",
  },
  tryDrillId: "elbow-ahead-pull-throughs",
};

// ------------------------------------------------------------------------------------------------
// Sequence steps shared by several drills here
// ------------------------------------------------------------------------------------------------

const HOLD_FINISH: SequenceStep = { id: "finish", cue: "Hold the finish", reCue: "Hold still.", detect: HOLD_STILL, timeoutMs: 5000 };
const HIPS_NOW: SequenceStep = { id: "hips", cue: "Hips go now", reCue: "Turn the hips.", detect: HIPS_OPEN_SIDE, timeoutMs: 4000 };
/** Rear view: the shoulder line widens as the chest opens. */
const CHEST_FOLLOWS: SequenceStep = {
  id: "chest",
  cue: "Now the chest",
  reCue: "Let the chest follow.",
  detect: { source: "shoulder-width", transform: "rate", min: 0.1, hysteresis: 0.04, holdMs: 150 },
  timeoutMs: 5000,
};
/** The arm comes through past the chest toward the target (side view). */
function armThroughStep(id: string, cue: string): SequenceStep {
  return { id, cue, reCue: "Now bring the arm through.", detect: { source: "hand-forward", min: 0.05, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 4000 };
}
/** A step onto the plant foot (side view): the feet are clearly apart for a moment. */
function stepInStep(id: string, cue: string, opts: { passThrough?: boolean } = {}): SequenceStep {
  return {
    id,
    cue,
    reCue: "Step onto your plant foot.",
    detect: { source: "stride-width", min: 0.25, hysteresis: 0.05, holdMs: 150 },
    timeoutMs: 5000,
    ...(opts.passThrough ? { passThrough: true } : {}),
  };
}

/** Hand-forward rep for arm swings: armed with the hand forward, a rep is one trip well behind the shoulders. */
const SWING_REP = { signal: "hand-forward", armAbove: -0.1, activeMax: -0.25, exitMargin: 0.05, minActiveMs: 0 } as const;

// ================================================================================================
// The drills
// ================================================================================================

export const EASY_FIX_DRILLS: Drill[] = [
  // ---------------------------------------------------------------- torso-before-pelvis (BH + FH)
  {
    id: "folded-arm-hip-turns",
    name: "Folded-Arm Hip Turns",
    objective: "Feel the hips start the turn while the chest waits a moment, with the arms folded so they can't take over.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["Nothing (no disc needed)", "Phone on a stand behind you"],
    setup: "Stand side-on to the target in your throwing stance, feet a little wider than your shoulders. Fold your arms across your chest. The phone is behind you, looking toward the target.",
    steps: [
      "Stand side-on in your throwing stance. Fold your arms across your chest.",
      "Turn your shoulders back a little. Keep it gentle.",
      "Turn only your hips toward the target. Your chest stays back for a moment.",
      "Now let your chest follow the hips.",
      "Finish facing the target and hold still. Turn back and go again.",
    ],
    commonMistakes: ["Hips and chest turning together as one block.", "Twisting hard to make a big gap.", "Rushing the turn."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Small, gentle turns. Never force the twist."],
    dosage: DOSAGE,
    whatToObserve: ["The hip line opens before the shoulder line (rear view)."],
    relatedMeasurementIds: ["interval-pelvis-to-torso-start", "hip-shoulder-separation-lag"],
    relatedEvents: ["pelvis-rotation-start", "torso-rotation-start"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws from behind at 120 fps or more; compare the hips → shoulders turning delay in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand", "forehand"],
    topics: ["sequencing"],
    origin: "app-original",
    evidenceNote: evidence("the finding that the pelvis turns before the trunk in pitching and the one-handed tennis backhand [B1, B3, C1]"),
    live: {
      repType: "sequence",
      intro: "Folded-arm hip turns. I'll call: hips only, now the chest, hold the finish. Slow and gentle.",
      safety: "Small, gentle turns. Stop if your back or hips complain.",
      limits:
        "From behind, side-on hips and shoulders look narrow and widen as they open, so the camera can see which starts first. Only your head to hips need to be in the picture. At slow tempo the coach waits between calls, so it checks only the order (hips first), not the size of the gap. Timing needs a steady 15 or more frames per second. " +
        REAR_LIMITS_NOTE,
      views: [
        {
          view: "rear",
          framing: "upper-body",
          requiredLandmarks: ["left-hip", "right-hip", "left-shoulder", "right-shoulder"],
          repTarget: 8,
          placement: rearPlacement("upper-body"),
          instructions:
            "Stand side-on in your throwing stance. Fold your arms across your chest. When I say hips only, turn just your hips toward the target. Your chest stays back. When I say now the chest, let it follow. Hold the finish. Then turn back and wait for my call.",
          needsTarget: false,
        },
      ],
      checks: [hipsBeforeShouldersCheck("lower")],
      sequence: {
        readyCue: "Arms folded, side-on.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [
          { id: "hips", cue: "Hips only", reCue: "Turn just the hips.", detect: { ...HIPS_OPEN_REAR, holdMs: 150 }, timeoutMs: 5000 },
          CHEST_FOLLOWS,
          HOLD_FINISH,
        ],
      },
      nextDrillId: "hip-lead-step-turns",
    },
  },
  {
    id: "hip-lead-step-turns",
    name: "Step, Hips, Then Chest",
    objective: "Step into the plant, let the hips turn first while the chest stays back for a beat, then let the chest follow.",
    skillLevel: "beginner",
    stage: "one-step",
    equipment: ["A disc to hold at your chest (no throwing)", "Phone on a stand behind you"],
    setup: "Stand facing the target with your feet together and room for one step. Hold the disc at your chest. The phone is behind you, looking toward the target.",
    steps: [
      "Face the target, feet together, disc at your chest.",
      "Turn side-on and step onto your plant foot. Land first.",
      "Turn your hips toward the target. Your chest stays back for a moment.",
      "Now let your chest follow.",
      "Hold your finish. Step back to the start and go again.",
    ],
    commonMistakes: ["Opening the hips before the foot is down.", "Turning hips and chest together.", "Twisting the knee on the plant."],
    safety: [WARM_UP, STOP_WITH_PAIN, FOOTING, "Keep the knee pointing roughly the same way as the toe."],
    dosage: DOSAGE,
    whatToObserve: ["The hips open at or just after the plant.", "The hip line opens before the shoulder line (rear view)."],
    relatedMeasurementIds: ["interval-plant-to-pelvis-start", "interval-pelvis-to-torso-start", "hip-shoulder-separation-lag"],
    relatedEvents: ["plant-foot-contact", "pelvis-rotation-start", "torso-rotation-start"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws from behind at 120 fps or more; compare plant → hips fire and hips → shoulders in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["sequencing", "plant-and-brace"],
    origin: "app-original",
    evidenceNote: evidence(
      "the hip-lead separation step idea (section 8, idea 3): lead foot down, then pelvis, then trunk in pitching and batting [B1, B3], with the hips kept closed until the lead foot plants [E2]",
    ),
    live: {
      repType: "sequence",
      intro: "Step, hips, then chest. I'll call: step in, now the hips, now the chest, hold the finish.",
      safety: "No throwing. Step gently on flat, grippy ground.",
      limits:
        "From behind, the camera sees the plant foot land and the hip and shoulder lines widen as they open, so it can see which comes first. At slow tempo the coach waits between calls, so it checks only the order, not the size of the gaps. Timing needs a steady 15 or more frames per second. " +
        REAR_LIMITS_NOTE,
      views: [
        {
          view: "rear",
          framing: "full-body",
          requiredLandmarks: ["plant-heel", "plant-toe"],
          repTarget: 6,
          placement: rearPlacement("full-body"),
          instructions:
            "Face the target, feet together, disc at your chest. When I call, turn side-on and step onto your plant foot. Land first. Then turn your hips toward the target while your chest stays back. Then let your chest follow. Hold your finish, and step back to the start.",
          needsTarget: false,
        },
      ],
      checks: [hipsAfterPlantCheck("lower"), { ...hipsBeforeShouldersCheck("lower"), tryDrillId: "folded-arm-hip-turns" }],
      sequence: {
        ready: FACING_TARGET_FEET_REAR,
        readyCue: "Feet together, facing the target.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [
          { id: "plant", cue: "Step in. Land first.", reCue: "Step onto your plant foot.", detect: PLANT_DOWN_REAR, timeoutMs: 5000 },
          { id: "hips", cue: "Now the hips", reCue: "Turn the hips.", detect: HIPS_OPEN_REAR, timeoutMs: 4000 },
          CHEST_FOLLOWS,
          HOLD_FINISH,
        ],
      },
      nextDrillId: "folded-arm-hip-turns",
    },
  },

  // ---------------------------------------------------------------- arm-before-torso (BH + FH)
  {
    id: "half-turn-pause-swings",
    name: "Half-Turn Pause Swings",
    objective: "Feel the body turn before the arm: reach back, turn the hips and chest halfway with the disc still back, pause, then let the arm come through.",
    skillLevel: "beginner",
    stage: "standstill",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand"],
    setup: "Stand side-on in your backhand stance, feet set, chest toward the phone.",
    steps: [
      "Stand side-on, feet set, disc in your throwing hand.",
      "Reach back.",
      "Turn your hips and chest halfway to the target. The disc stays back.",
      "Pause for a moment.",
      "Now let the arm come through. Hold your finish.",
    ],
    commonMistakes: ["Pulling the arm before the body turns.", "Holding the reach-back itself; the pause is after the half turn.", "Swinging hard."],
    safety: [WARM_UP, STOP_WITH_PAIN, EASY],
    dosage: DOSAGE,
    whatToObserve: ["The disc is still behind you when the hips start to turn.", "The arm moves last."],
    relatedMeasurementIds: ["interval-torso-to-arm", "interval-reach-back-to-pelvis-start"],
    relatedEvents: ["torso-rotation-start", "arm-acceleration"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws from behind in slow motion; compare the torso → arm order in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["sequencing", "arm-path"],
    origin: "app-original",
    evidenceNote: evidence(
      "the proximal-to-distal order (trunk, then elbow, then hand) in pitching and the one-handed tennis backhand [B1, C1], and the higher arm loads seen when the trunk and arm start early [B12]",
    ),
    live: {
      repType: "sequence",
      intro: "Half-turn pause. I'll call: reach back, turn halfway with the disc back, pause, then the arm. Slow.",
      safety: "Dry reps only. Slow and easy. Keep the phone out of the disc's line.",
      limits:
        "From the side the camera sees where your throwing hand is along the target line and, roughly, when the hips start to open. " +
        HIP_SIDE_NOTE +
        " At slow tempo the coach waits between calls, so the timing check only means much at medium or game speed. " +
        UPPER_NOTE,
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement: SIDE_UPPER,
          instructions:
            "Stand side-on, feet set, chest to the phone. Hold the disc. When I say reach back, reach back. Then turn your hips and chest halfway to the target. The disc stays back. Pause. When I say now the arm, let the arm come through slowly. Hold your finish.",
          needsTarget: true,
        },
      ],
      checks: [armWaitsCheck(-0.2, "chest-hug-turns"), hipsBeforeArmCheck("arm", "chest-hug-turns")],
      sequence: {
        readyCue: "Stand still, chest to me.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [
          reachBackStep(),
          { id: "turn", cue: "Turn halfway, disc back", reCue: "Turn the hips. Disc waits.", detect: HIPS_OPEN_SIDE, timeoutMs: 4000 },
          { id: "pause", cue: "Pause", reCue: "Pause. Disc still back.", detect: { source: "hand-forward", max: -0.1, hysteresis: 0.05, holdMs: 500 }, timeoutMs: 4000 },
          armThroughStep("arm", "Now the arm"),
          HOLD_FINISH,
        ],
      },
      nextDrillId: "chest-hug-turns",
    },
  },
  {
    id: "chest-hug-turns",
    name: "Chest-Hug Turns",
    objective: "Turn the body with the disc hugged to your chest, so the arms can't lead. Only once you face the target does the throwing arm swing out.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["A disc to hold against your chest (no throwing)", "Phone on a stand"],
    setup: "Stand side-on to the target in your throwing stance, chest toward the phone. Hold the disc flat against your chest with both hands.",
    steps: [
      "Stand side-on, chest to the phone. Hug the disc to your chest with both hands.",
      "Turn your hips, then your chest, toward the target. The hands stay on your chest.",
      "Once you face the target, let go with the other hand.",
      "Let the throwing arm swing out slowly toward the target.",
      "Hold the finish for a moment. Then reset.",
    ],
    commonMistakes: ["Letting the hands leave the chest before the body has turned.", "Turning only the shoulders.", "Swinging the arm fast at the end."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Dry reps only. Turn smoothly; don't wrench the back."],
    dosage: DOSAGE,
    whatToObserve: ["The hands stay on the chest until the hips have turned.", "The arm moves last."],
    relatedMeasurementIds: ["interval-torso-to-arm"],
    relatedEvents: ["torso-rotation-start", "arm-acceleration"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws from behind in slow motion; compare the torso → arm order in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand", "forehand"],
    topics: ["sequencing"],
    origin: "app-original",
    evidenceNote: evidence(
      "the body-first order of pitching and the one-handed tennis backhand [B1, C1]; for the forehand also the survey finding that forehand throwers report more elbow injuries [A5], which an arm-led throw may add to",
    ),
    live: {
      repType: "sequence",
      intro: "Chest-hug turns. I'll call: turn with the disc on your chest, then the arm, then hold.",
      safety: "Dry reps only. Turn smoothly and stop if your back complains.",
      limits:
        "From the side the camera sees where your throwing hand is along the target line and, roughly, when the hips start to open. " +
        HIP_SIDE_NOTE +
        " It can't tell which hand holds the disc. " +
        UPPER_NOTE,
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement:
            "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about chest height. It only needs to see you from the head to the hips. Stand side-on to the target, chest toward the phone. For a forehand, that puts your throwing arm on the phone's side.",
          instructions:
            "Stand side-on, chest to the phone. Hug the disc flat to your chest with both hands. When I call, turn your hips, then your chest, toward the target. Keep your hands on your chest. When I say now the arm, let the throwing arm swing out slowly. Hold the finish.",
          needsTarget: true,
        },
      ],
      checks: [
        {
          id: "hands-stay",
          label: "Hands stay on the chest",
          measures:
            "How far the throwing hand gets out toward the target before the hips start to turn, in body heights. Near zero means it stayed on your chest. Side view only: the hand moves across the picture there. PLACEHOLDER threshold.",
          measure: { kind: "value", source: "hand-forward", aggregate: "max" },
          window: { from: "rep-start", to: "hip-turn-start", endOffsetMs: 150 },
          pass: { max: 0.18 },
          warnMargin: 0.05,
          views: ["side"],
          cues: {
            aboveMax: ["Hands stay on your chest.", "Turn first, arm later."],
            pass: ["Body first. Nice."],
            fixed: "Better, the body went first.",
            cantSee: "Can't see your hand.",
          },
          tryDrillId: "half-turn-pause-swings",
        },
        hipsBeforeArmCheck("arm", "half-turn-pause-swings"),
      ],
      sequence: {
        readyCue: "Disc on your chest.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [
          { id: "turn", cue: "Turn, hands stay", reCue: "Turn the hips. Hands stay.", detect: HIPS_OPEN_SIDE, timeoutMs: 5000 },
          { id: "arm", cue: "Now the arm", reCue: "Let the arm swing out.", detect: { source: "hand-forward", min: 0.25, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 5000 },
          { ...HOLD_FINISH, cue: "Hold it" },
        ],
      },
      nextDrillId: "half-turn-pause-swings",
    },
  },

  // ---------------------------------------------------------------- hips-fire-late (BH)
  {
    id: "reach-and-hips-together",
    name: "Reach and Hips Together",
    objective: "Make full reach-back and the start of the hip turn one moment: the hips go as soon as the disc gets back.",
    skillLevel: "beginner",
    stage: "standstill",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand"],
    setup: "Stand side-on in your backhand stance, feet set, chest toward the phone.",
    steps: [
      "Stand side-on, feet set, disc in your throwing hand.",
      "Reach back slowly.",
      "As the disc gets back, start turning your hips. Don't wait at the back.",
      "Let the arm follow the hips through.",
      "Hold your finish. Then reset.",
    ],
    commonMistakes: ["Waiting at the back before the hips go.", "Pulling the arm first.", "Rushing."],
    safety: [WARM_UP, STOP_WITH_PAIN, EASY],
    dosage: DOSAGE,
    whatToObserve: ["The hips start to turn at about the moment of full reach-back.", "The disc is still back when the hips go."],
    relatedMeasurementIds: ["interval-reach-back-to-pelvis-start", "interval-pelvis-start-to-power-pocket"],
    relatedEvents: ["max-reach-back", "pelvis-rotation-start"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws in slow motion (120 fps or more); compare full reach-back → hips fire in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["sequencing", "timing"],
    origin: "app-original",
    evidenceNote: evidence(
      "the finding that the pitching arm is fully cocked as the front foot lands while the pelvis is already turning [B4, B10], and Innova's advice that the reach-back peak meets the plant [E1] (the app's 'full reach-back → hips fire' range)",
    ),
    live: {
      repType: "sequence",
      intro: "Reach and hips together. I'll call: reach back, hips go now, pull through, hold. No waiting at the back.",
      safety: "Dry reps only. Slow and easy. Keep the phone out of the disc's line.",
      limits:
        "From the side the camera times the hand's furthest point back and, roughly, the start of the hip turn. " +
        HIP_SIDE_NOTE +
        " At slow tempo only the 'hips not before the reach' part of the timing is judged. Timing needs a steady 15 or more frames per second. " +
        UPPER_NOTE,
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement: SIDE_UPPER,
          instructions:
            "Stand side-on, feet set, chest to the phone. Hold the disc. When I say reach back, reach back slowly. As soon as it gets there, turn your hips. Don't wait at the back. Let the arm follow the hips through. Hold your finish.",
          needsTarget: true,
        },
      ],
      checks: [
        armWaitsCheck(-0.2, "half-turn-pause-swings"),
        {
          id: "hips-with-reach",
          label: "Hips go with the reach",
          measures:
            "Time from full reach-back (hand furthest back) to the hips starting to turn, in milliseconds. Threshold from the app's 'full reach-back → hips fire' range. From the side the hip start is a rough estimate.",
          measure: { kind: "gap", from: "reach-back", to: "hip-turn-start" },
          ...ideal("reach-back-to-hips-fire"),
          views: ["side"],
          cues: {
            belowMin: ["Reach, then turn.", "Reach first, then hips."],
            aboveMax: ["Hips go at the back.", "Don't wait at the back."],
            pass: ["Reach and hips together. Good."],
            fixed: "Better timing.",
            cantSee: "Couldn't time the hips.",
          },
          tryDrillId: "step-reach-turn",
        },
      ],
      sequence: {
        readyCue: "Stand still, chest to me.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [reachBackStep(), HIPS_NOW, armThroughStep("pull", "Pull through"), HOLD_FINISH],
      },
      nextDrillId: "step-reach-turn",
    },
  },
  {
    id: "step-reach-turn",
    name: "Step, Reach, Turn",
    objective: "One slow step into the plant while reaching back, then the hips turn as the foot lands, with the disc still back.",
    skillLevel: "beginner",
    stage: "one-step",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand", "Flat, grippy ground"],
    setup: "Stand side-on to the target, feet together, one step behind your plant spot, chest toward the phone.",
    steps: [
      "Feet together, side-on, chest to the phone.",
      "Step onto your plant foot and reach back as you step.",
      "As the foot lands, turn your hips. The disc is still back.",
      "Let the arm follow the hips through.",
      "Hold your finish. Step back and go again.",
    ],
    commonMistakes: ["Landing and waiting before the hips turn.", "Pulling the arm before the hips.", "A long, rushed step."],
    safety: [WARM_UP, STOP_WITH_PAIN, FOOTING, EASY],
    dosage: DOSAGE,
    whatToObserve: ["The hips turn right after the plant, not before and not long after.", "The disc is still back when the hips go."],
    relatedMeasurementIds: ["interval-reach-back-to-pelvis-start", "interval-plant-to-pelvis-start", "interval-pelvis-start-to-power-pocket"],
    relatedEvents: ["plant-foot-contact", "max-reach-back", "pelvis-rotation-start"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws in slow motion (120 fps or more); compare full reach-back → hips fire in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["sequencing", "plant-and-brace"],
    origin: "app-original",
    evidenceNote: evidence(
      "the finding that in pitching the pelvis is already turning as the front foot lands and peaks soon after [B10, B2], with the arm cocked at that moment [B4]; and the coaching advice that the reach-back peak meets the plant [E1]",
    ),
    live: {
      repType: "sequence",
      intro: "Step, reach, turn. I'll call: step and reach back, hips go now, pull through, hold.",
      safety: "Dry reps only. Step gently on flat, grippy ground.",
      limits:
        "From the side, with your whole body in the picture, the camera sees the step land, where your throwing hand is, and roughly when the hips start to open. " +
        HIP_SIDE_NOTE +
        " At slow tempo the coach pauses before each call, so it only checks that the hips didn't open before the plant. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "full-body",
          requiredLandmarks: ["plant-ankle", "trail-ankle", "throw-wrist"],
          repTarget: 6,
          placement: SIDE_FULL,
          instructions:
            "Stand side-on, feet together, chest to the phone. When I call, step onto your plant foot and reach back as you step. As the foot lands, turn your hips. The disc is still back. Then let the arm follow. Hold your finish, and step back to the start.",
          needsTarget: true,
        },
      ],
      checks: [HIPS_NOT_BEFORE_PLANT_SIDE, armWaitsCheck(-0.2, "reach-and-hips-together")],
      sequence: {
        ready: FEET_TOGETHER,
        readyCue: "Feet together, side-on.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [stepInStep("plant", "Step and reach back", { passThrough: true }), HIPS_NOW, armThroughStep("pull", "Pull through"), HOLD_FINISH],
      },
      nextDrillId: "reach-and-hips-together",
    },
  },

  // ---------------------------------------------------------------- hips-fire-early (BH + FH)
  {
    id: "land-then-turn",
    name: "Land, Then Turn",
    objective: "Step into the plant and let the foot land and settle first. Only then turn the hips.",
    skillLevel: "beginner",
    stage: "one-step",
    equipment: ["A disc to hold at your chest (no throwing), or nothing", "Phone on a stand", "Flat, grippy ground"],
    setup: "Stand side-on to the target, feet together, one step behind your plant spot, chest toward the phone.",
    steps: [
      "Feet together, side-on, chest to the phone.",
      "Step onto your plant foot. Land first.",
      "Feel the foot settle. Then turn your hips toward the target.",
      "Keep the knee over the foot as you turn.",
      "Hold the finish. Step back and go again.",
    ],
    commonMistakes: ["Turning the hips while the foot is still in the air.", "The knee drifting past the foot.", "Rushing the step."],
    safety: [WARM_UP, STOP_WITH_PAIN, FOOTING, "Keep the knee pointing roughly the same way as the toe."],
    dosage: DOSAGE,
    whatToObserve: ["The hips start to turn at or just after the plant, not before.", "The knee stays over the plant foot."],
    relatedMeasurementIds: ["interval-plant-to-pelvis-start", "plant-knee-flex-change"],
    relatedEvents: ["plant-foot-contact", "pelvis-rotation-start"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws in slow motion (120 fps or more); compare plant → hips fire in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand", "forehand"],
    topics: ["plant-and-brace", "sequencing"],
    origin: "app-original",
    evidenceNote: evidence(
      "the coaching advice to keep the hips closed until the lead foot starts to plant [E2], and the pitching finding that the pelvis peaks just after foot contact [B2, B10] (the app's 'plant → hips fire' range)",
    ),
    live: {
      repType: "sequence",
      intro: "Land, then turn. I'll call: step and land, now turn the hips, hold the finish.",
      safety: "No throwing. Step gently on flat, grippy ground.",
      limits:
        "From the side the camera sees the step land, the plant knee, and roughly when the hips start to open. " +
        HIP_SIDE_NOTE +
        " Only your hips to feet need to be in the picture. At slow tempo the coach pauses before each call, so it only checks that the hips didn't open before the plant. It can't see which way the plant foot points. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "lower-body",
          requiredLandmarks: ["plant-hip", "plant-knee", "plant-ankle"],
          repTarget: 6,
          placement: SIDE_LOWER,
          instructions:
            "Stand side-on, feet together, chest to the phone. When I call, step onto your plant foot. Land first. When I say turn, turn your hips toward the target. Keep the knee over the foot. Hold the finish, and step back to the start.",
          needsTarget: true,
        },
      ],
      checks: [{ ...HIPS_NOT_BEFORE_PLANT_SIDE, tryDrillId: "plant-and-freeze" }, kneeOverFootCheck(0.08)],
      sequence: {
        ready: FEET_TOGETHER,
        readyCue: "Feet together, side-on.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [stepInStep("plant", "Step and land"), { ...HIPS_NOW, cue: "Now turn the hips" }, HOLD_FINISH],
      },
      nextDrillId: "plant-and-freeze",
    },
  },

  // ---------------------------------------------------------------- short-reach-back (BH)
  {
    id: "shoulder-turn-reaches",
    name: "Shoulder-Turn Reaches",
    objective: "Get a longer reach-back by turning the shoulders with the arm, not by swinging the arm alone.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand"],
    setup: "Stand side-on in your backhand stance, feet set, chest toward the phone.",
    steps: [
      "Stand side-on, feet set, disc in your throwing hand.",
      "Turn your shoulders away from the target as the arm reaches back.",
      "Keep the arm long. Your back turns partly toward the target.",
      "Come forward slowly to your chest.",
      "Go only as far as is comfortable.",
    ],
    commonMistakes: ["Reaching with the arm only, shoulders square.", "Bending the elbow at the back.", "Forcing the shoulder."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Move slowly; never force the shoulder past a comfortable range."],
    dosage: DOSAGE,
    whatToObserve: ["How far the hand gets behind the shoulders.", "The shoulders turn with the arm (they look narrower from the side)."],
    relatedMeasurementIds: ["reach-back-wrist-distance", "shoulder-width-ratio-at-plant"],
    relatedEvents: ["max-reach-back"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws from the side; compare reach-back distance in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["reach-back"],
    origin: "app-original",
    evidenceNote: evidence(
      "the closed-stance one-handed tennis backhand, where the shoulders turn well back and stay behind the hips into the stroke [C1]. The research note found no study of reach-back depth itself (section 4, 'Full reach-back'), so the depth target is a placeholder",
    ),
    live: {
      repType: "sequence",
      intro: "Shoulder-turn reaches. I'll call: turn and reach back, then come forward slowly. No stop at the back.",
      safety: "Dry reps only. Move slowly and never force the shoulder.",
      limits:
        "From the side the camera sees how far the hand gets behind your shoulders, whether the arm is long, and roughly how much the shoulders turn (they look narrower as your chest turns away from the phone; this depends on your build). It can't see whether the disc swings out wide. " +
        UPPER_NOTE,
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement: SIDE_UPPER,
          instructions:
            "Stand side-on, feet set, chest to the phone. Hold the disc. When I say reach back, turn your shoulders away from the target. Let the arm reach back with them. Keep it long. Then come forward slowly to your chest. Only go as far as is comfortable.",
          needsTarget: true,
        },
      ],
      checks: [
        REACH_DEPTH_CHECK,
        armLongCheck({ from: "reach-back", to: "reach-back", startOffsetMs: -150, endOffsetMs: 150 }),
        {
          id: "shoulders-turn",
          label: "Shoulders turn with the arm",
          measures:
            "Narrowest the shoulder line looks during the rep, in body heights (PLACEHOLDER: 0.18 or less). From the side your shoulders look narrower as your chest turns away from the phone, so arm-only reaches stay wide. Rough: it depends on your build.",
          measure: { kind: "value", source: "shoulder-width", aggregate: "min" },
          window: { from: "rep-start", to: "rep-end" },
          pass: { max: 0.18 },
          warnMargin: 0.03,
          views: ["side"],
          cues: {
            aboveMax: ["Turn the shoulders too.", "Back a bit to the target."],
            pass: ["Good shoulder turn."],
            fixed: "Better, the shoulders turned.",
            cantSee: "Can't see both shoulders.",
          },
        },
      ],
      sequence: {
        readyCue: "Stand still, chest to me.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [
          { ...reachBackStep(5000), cue: "Turn and reach back", reCue: "Turn the shoulders. Reach." },
          { id: "forward", cue: "Come forward slowly", reCue: "Now come forward.", detect: { source: "hand-forward", min: -0.1, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 5000 },
        ],
      },
      nextDrillId: "long-arm-reach-swings",
    },
  },
  {
    id: "long-arm-reach-swings",
    name: "Long-Arm Reach Swings",
    objective: "Loosen up a long, straight-arm reach-back with easy swings that go a little further back each time.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand"],
    setup: "Stand side-on in your backhand stance, feet set, chest toward the phone, with room to swing your arm.",
    steps: [
      "Stand side-on, feet set, disc in your throwing hand.",
      "Swing the arm back slowly with a straight elbow.",
      "Swing it forward to your chest.",
      "Each swing, go a little further back, if comfortable.",
      "Keep the swings smooth and easy.",
    ],
    commonMistakes: ["Bending the elbow at the back.", "Swinging hard or fast.", "Forcing the shoulder."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Easy swings; never force the shoulder past a comfortable range."],
    dosage: DOSAGE,
    whatToObserve: ["How far the hand gets behind the shoulders.", "A straight arm at the back."],
    relatedMeasurementIds: ["reach-back-wrist-distance"],
    relatedEvents: ["max-reach-back"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws from the side; compare reach-back distance in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["reach-back"],
    origin: "app-original",
    evidenceNote: evidence(
      "the shoulders-back, long-arm position of the closed-stance one-handed tennis backhand [C1]. The research note found no study of reach-back depth (section 4, 'Full reach-back'), so the depth target is a placeholder",
    ),
    live: {
      repType: "slow-rep",
      intro: "Long-arm reach swings. Swing back with a straight arm, then forward to your chest. I count each swing.",
      safety: "Easy swings. Never force the shoulder.",
      limits:
        "From the side the camera sees how far the hand gets behind your shoulders and how straight the arm is. A swing counts when the hand goes well behind your shoulders and comes back. It can't see whether the disc swings out wide. " +
        UPPER_NOTE,
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement: SIDE_UPPER,
          instructions:
            "Stand side-on, feet set, chest to the phone. Hold the disc. Swing the arm back slowly with a straight elbow. Then swing it forward to your chest. Each swing, go a little further back, if it's comfortable. I count each swing.",
          rep: SWING_REP,
          needsTarget: true,
        },
      ],
      checks: [{ ...REACH_DEPTH_CHECK, tryDrillId: "shoulder-turn-reaches" }, armLongCheck({ from: "rep-start", to: "rep-end" })],
      nextDrillId: "shoulder-turn-reaches",
    },
  },

  // ---------------------------------------------------------------- reach-back-drag (BH)
  {
    id: "bounce-back-swings",
    name: "Bounce-Back Swings",
    objective: "Easy arm swings that turn around at the back without stopping, like a ball bouncing off a wall: a full reach that lasts only a split second.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand"],
    setup: "Stand side-on in your backhand stance, feet set, chest toward the phone, with room to swing your arm.",
    steps: [
      "Stand side-on, feet set, disc in your throwing hand.",
      "Swing the arm back to a full reach.",
      "Don't stop at the back. Bounce straight off it.",
      "Swing forward to your chest, smooth and easy.",
      "Keep a steady rhythm, about half speed.",
    ],
    commonMistakes: ["Pausing at the back.", "Cutting the reach short to be quick.", "Swinging hard."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Half speed at most; don't whip the shoulder or elbow."],
    dosage: DOSAGE,
    whatToObserve: ["How long the hand stays near full reach-back.", "The reach stays full."],
    relatedMeasurementIds: ["reach-back-hold-time", "reach-back-wrist-distance"],
    relatedEvents: ["max-reach-back"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws from the side at 120 fps or more; compare the reach-back hold time in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["reach-back", "timing"],
    origin: "app-original",
    evidenceNote: evidence(
      "the finding that the gaps in a throw are short (about 24 ms from peak pelvis to peak trunk speed in pitchers [B3]), and that the pitching arm is cocked as the foot lands and goes straight on [B4]; the 'split second' reach is the owner's model",
    ),
    live: {
      repType: "slow-rep",
      intro: "Bounce-back swings. Swing back to a full reach and bounce straight off it. I count each swing and time the back.",
      safety: "Half speed at most. Don't whip the shoulder or elbow.",
      limits:
        "From the side the camera times how long your hand stays well behind your shoulders, and how deep the reach is. The time limit is a placeholder: the phone's frame rate limits how precisely it can time a split second. " +
        UPPER_NOTE,
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement: SIDE_UPPER,
          instructions:
            "Stand side-on, feet set, chest to the phone. Hold the disc. Swing the arm back to a full reach. Don't stop at the back. Bounce straight off it, like a ball off a wall. Swing forward to your chest. Keep it smooth, about half speed. I count each swing.",
          rep: SWING_REP,
          needsTarget: true,
        },
      ],
      checks: [{ ...BRIEF_REACH_CHECK, tryDrillId: "step-reach-go" }, { ...REACH_DEPTH_CHECK, tryDrillId: "long-arm-reach-swings" }],
      nextDrillId: "step-reach-go",
    },
  },
  {
    id: "step-reach-go",
    name: "Step, Reach, Go",
    objective: "One slow step into the plant: reach back as the foot lands, then go straight away, with no wait at the back.",
    skillLevel: "beginner",
    stage: "one-step",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand", "Flat, grippy ground"],
    setup: "Stand side-on to the target, feet together, one step behind your plant spot, chest toward the phone.",
    steps: [
      "Feet together, side-on, chest to the phone.",
      "Step onto your plant foot. Reach back as the foot lands.",
      "Go straight away. Don't wait at the back.",
      "Swing through and hold your finish.",
      "Step back and go again.",
    ],
    commonMistakes: ["Reaching back long before the step.", "Waiting at the back after the plant.", "A rushed, long step."],
    safety: [WARM_UP, STOP_WITH_PAIN, FOOTING, "Dry reps only, about half speed."],
    dosage: DOSAGE,
    whatToObserve: ["Full reach-back comes as the foot lands.", "The hand doesn't stay at the back."],
    relatedMeasurementIds: ["reach-back-hold-time", "interval-plant-to-reach-back"],
    relatedEvents: ["plant-foot-contact", "max-reach-back"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws from the side at 120 fps or more; compare the reach-back hold time and plant → full reach-back in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["reach-back", "timing"],
    origin: "app-original",
    evidenceNote: evidence(
      "Innova's advice that the reach-back peak meets the plant [E1], the pitching arm being fully cocked as the front foot lands [B4], and the short gaps between the phases of a throw [B3] (the app's 'plant → full reach-back' range)",
    ),
    live: {
      repType: "sequence",
      intro: "Step, reach, go. I'll call: step and reach back, then go. No waiting at the back.",
      safety: "Dry reps only, about half speed. Step gently on flat, grippy ground.",
      limits:
        "From the side, with your whole body in the picture, the camera sees the step land and times your hand at the back. The plant-to-reach timing is only judged at medium and game speed: at slow speed you step and reach in your own time. Timing needs a steady 15 or more frames per second. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "full-body",
          requiredLandmarks: ["plant-ankle", "trail-ankle", "throw-wrist"],
          repTarget: 6,
          placement: SIDE_FULL,
          instructions:
            "Stand side-on, feet together, chest to the phone. When I call, step onto your plant foot and reach back as the foot lands. Then go straight away. Don't wait at the back. Swing through and hold your finish. Step back to the start each time.",
          needsTarget: true,
        },
      ],
      checks: [
        BRIEF_REACH_CHECK,
        {
          id: "reach-at-plant",
          label: "Full reach as the foot lands",
          measures:
            "Time from the plant (foot stops moving) to full reach-back (hand furthest back), in milliseconds; negative means the reach came first. Threshold from the app's 'plant → full reach-back' range. Side view, whole body. Judged at medium and game speed only.",
          measure: { kind: "gap", from: "plant", to: "reach-back" },
          ...ideal("plant-to-reach-back"),
          tempos: ["medium", "game"],
          views: ["side"],
          cues: {
            belowMin: ["Reach as the foot lands.", "Step, then full reach."],
            aboveMax: ["Reach back as you land.", "Land and reach together."],
            pass: ["Reach and plant together. Nice."],
            fixed: "Better timing.",
            cantSee: "Couldn't time the plant.",
          },
          tryDrillId: "step-reach-turn",
        },
      ],
      sequence: {
        ready: FEET_TOGETHER,
        readyCue: "Feet together, side-on.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [
          { ...reachBackStep(5000), cue: "Step and reach back", reCue: "Step in and reach back." },
          { id: "go", cue: "Go", reCue: "Spring forward.", detect: { source: "hand-forward", min: 0.05, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 3000 },
          HOLD_FINISH,
        ],
      },
      nextDrillId: "bounce-back-swings",
    },
  },

  // ---------------------------------------------------------------- elbow-hugging (BH)
  {
    id: "pocket-box-holds",
    name: "Pocket Box Holds",
    objective: "Learn the power-pocket shape by holding it still: the elbow up and out from your side, and bent at about a right angle.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand"],
    setup: "Stand side-on in your backhand stance, feet set, chest toward the phone.",
    steps: [
      "Stand side-on, chest to the phone, disc in your throwing hand.",
      "Bring the disc in front of your chest.",
      "Lift the elbow out from your side, about level with your shoulder.",
      "Bend the elbow to about a right angle. That's the box.",
      "Hold for two seconds. Lower the arm and relax.",
    ],
    commonMistakes: ["The elbow sinking to the ribs.", "Shrugging the shoulder up to the ear.", "The elbow falling behind the chest."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Relax the shoulder down; no strain."],
    dosage: DOSAGE,
    whatToObserve: ["Space between the elbow and the body (upper arm about 90° from the torso).", "The elbow bent about 90°."],
    relatedMeasurementIds: ["arm-torso-angle-power-pocket", "shoulder-arm-angle-power-pocket"],
    relatedEvents: ["power-pocket"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 easy throws from behind; compare the upper arm vs torso angle in the power pocket in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["arm-path"],
    origin: "app-original",
    evidenceNote: evidence(
      "the box / pocket hold idea (section 8, idea 4): pitchers hold the upper arm about 90° from the trunk (93° ± 11°) with the elbow bent about 90° [B4, B8], the same shape Innova describes for the power pocket [E1]",
    ),
    live: {
      repType: "hold",
      intro: "Pocket box holds. Make the box shape and hold it for two seconds. I say the rep number when it's time to relax.",
      safety: "Relax the shoulder down. Stop if the shoulder hurts.",
      limits:
        "The angles are read from the side while your chest faces the phone. When your chest turns away, the coach says it can't see instead of guessing. The elbow-bend target comes from the research note (about 90°) and is a placeholder. " +
        UPPER_NOTE,
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement: SIDE_UPPER,
          instructions:
            "Stand side-on, chest to the phone. Hold the disc in front of your chest. Lift the elbow out from your side, about level with your shoulder. Bend it to about a right angle. Hold that box until I say the rep number. Then lower the arm and relax.",
          // A rep = the upper arm held well out from the side for 2 s. PLACEHOLDER numbers.
          rep: { signal: "arm-torso-angle", armBelow: 45, activeMin: 70, activeMax: 125, exitMargin: 8, minActiveMs: 0, holdMs: 2000 },
          needsTarget: false,
        },
      ],
      checks: [
        { ...ELBOW_UP_AWAY_CHECK, tryDrillId: "box-shape-pulls" },
        {
          id: "elbow-bend",
          label: "Elbow bent about 90°",
          measures:
            "Shoulder–elbow–wrist angle while you hold the box (180° is straight). PLACEHOLDER 70–110°, from the research note's proposed power-pocket reference (about 90°). Side view: the forearm crosses the picture when your chest faces the phone.",
          measure: { kind: "value", source: ELBOW_ANGLE, aggregate: "median" },
          pass: { min: 70, max: 110 },
          warnMargin: 15,
          views: ["side"],
          cues: {
            belowMin: ["Open the elbow a little."],
            aboveMax: ["Bend the elbow more.", "Elbow to a right angle."],
            pass: ["Good box shape."],
            fixed: "Better, that's the box.",
            cantSee: "Can't see your forearm.",
          },
        },
        ELBOW_AHEAD_CHECK,
      ],
      nextDrillId: "box-shape-pulls",
    },
  },
  {
    id: "box-shape-pulls",
    name: "Keep-the-Box Pulls",
    objective: "Pull slowly from reach-back to the power pocket without the elbow sinking toward your ribs on the way.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand"],
    setup: "Stand side-on in your backhand stance, feet set, chest toward the phone.",
    steps: [
      "Stand side-on, feet set, disc in your throwing hand.",
      "Reach back.",
      "Pull slowly toward your chest. Keep the elbow up and out from your side.",
      "Stop in the pocket, with the box shape, for a moment.",
      "Relax and reset.",
    ],
    commonMistakes: ["The elbow dropping toward the hip during the pull.", "Shrugging the shoulder.", "Pulling fast."],
    safety: [WARM_UP, STOP_WITH_PAIN, EASY],
    dosage: DOSAGE,
    whatToObserve: ["The elbow stays up and away through the whole pull.", "Space under the elbow in the pocket."],
    relatedMeasurementIds: ["arm-torso-angle-power-pocket", "min-arm-torso-angle-pull", "arm-torso-angle-pull-median"],
    relatedEvents: ["power-pocket"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 easy throws from behind; compare the smallest upper arm vs torso angle during the pull in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["arm-path"],
    origin: "app-original",
    evidenceNote: evidence(
      "the pitching finding that the upper arm stays about 90° from the trunk from foot contact to release (93° ± 11° and 94° ± 8° [B4, B8]), and the coaching advice to keep the elbow well away from the chest in the pocket [E2]",
    ),
    live: {
      repType: "sequence",
      intro: "Keep-the-box pulls. I'll call: reach back, pull keeping the box, stop in the pocket. Slow.",
      safety: "Dry reps only. Slow and easy.",
      limits:
        "The angles are read from the side while your chest faces the phone. At full reach-back your chest turns away, so the coach only reads them from the start of the pull. " +
        UPPER_NOTE,
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement: SIDE_UPPER,
          instructions:
            "Stand side-on, feet set, chest to the phone. Hold the disc. When I say reach back, reach back. Then pull slowly toward your chest. Keep the elbow up and out from your side the whole way. Stop in the pocket until I give feedback.",
          needsTarget: true,
        },
      ],
      checks: [
        {
          id: "elbow-never-drops",
          label: "Elbow doesn't drop in",
          measures:
            "Smallest torso to upper-arm angle from the start of the pull to the end of the pocket stop (IDEAL_RANGES 'smallest during the pull': 70° or more, amber to 60°). Catches the elbow sinking toward the hip. Side view, chest to the phone.",
          measure: { kind: "value", source: "arm-torso-angle", aggregate: "min" },
          window: { from: "step:pull", to: "step:pocket:end" },
          pass: { min: IDEAL_RANGES["arm-torso-pull-min"].target.min },
          warnMargin: (IDEAL_RANGES["arm-torso-pull-min"].target.min ?? 70) - (IDEAL_RANGES["arm-torso-pull-min"].watch.min ?? 60),
          views: ["side"],
          cues: {
            belowMin: ["Elbow up as you pull.", "Keep the box.", "Elbow off your ribs."],
            pass: ["Elbow stayed up."],
            fixed: "Better, the elbow stayed up.",
            cantSee: "Face me a bit more.",
          },
          tryDrillId: "pocket-box-holds",
        },
        { ...ELBOW_UP_AWAY_CHECK, tryDrillId: "pocket-box-holds" },
      ],
      sequence: {
        readyCue: "Stand still, chest to me.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [
          reachBackStep(5000),
          { id: "pull", cue: "Pull, keep the box", reCue: "Pull slowly, elbow up.", detect: { source: "hand-forward", min: -0.2, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 5000 },
          {
            id: "pocket",
            cue: "Stop in the pocket",
            reCue: "Stop by your chest.",
            detect: { source: "hand-forward", min: -0.2, max: 0.22, hysteresis: 0.06, holdMs: 800 },
            timeoutMs: 5000,
            checks: ["elbow-up-away"],
          },
        ],
      },
      nextDrillId: "pocket-box-holds",
    },
  },

  // ---------------------------------------------------------------- short-final-stride (BH)
  {
    id: "long-step-freeze",
    name: "Long Step and Freeze",
    objective: "Take one long, low step into the plant and freeze on it, so a longer final stride feels normal and balanced.",
    skillLevel: "beginner",
    stage: "one-step",
    equipment: ["A disc to hold at your chest (no throwing)", "Phone on a stand", "Flat, grippy ground"],
    setup: "Stand side-on to the target, feet together, chest toward the phone, with room to step toward the target.",
    steps: [
      "Feet together, side-on, chest to the phone.",
      "Take one long, low step toward the target onto your plant foot.",
      "Make it a bit longer than feels normal, but comfortable.",
      "Freeze for two seconds, knee over the foot.",
      "Step back to feet together.",
    ],
    commonMistakes: ["A short, upright step.", "Lunging so far the knee drifts past the foot.", "Wobbling on the landing."],
    safety: [WARM_UP, STOP_WITH_PAIN, FOOTING, "Only as long as you can land under control."],
    dosage: DOSAGE,
    whatToObserve: ["The stride length at the plant.", "The knee stays over the plant foot."],
    relatedMeasurementIds: ["stride-length", "plant-knee-angle-at-plant"],
    relatedEvents: ["plant-foot-contact"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 approach throws from the side; compare the final stride length in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["footwork", "plant-and-brace"],
    origin: "app-original",
    evidenceNote: evidence(
      "the stride-and-freeze idea (section 8, idea 1) and pitching stride lengths of about 0.5–0.75 body heights [B8, B11]; pitching transfers only weakly here, so the app keeps its own placeholder stride target",
    ),
    live: {
      repType: "hold",
      intro: "Long step and freeze. One long, low step, then freeze for two seconds. I say the rep number when to step back.",
      safety: "Step only as long as you can land under control. Flat, grippy ground.",
      limits:
        "From the side the feet move across the picture, so the camera can measure the step and the knee over the foot. It can't see which way the plant foot points. Finding the landing needs a steady 15 or more frames per second. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "full-body",
          requiredLandmarks: ["plant-ankle", "trail-ankle", "plant-knee"],
          repTarget: 6,
          placement: SIDE_FULL,
          instructions:
            "Stand side-on, feet together, chest to the phone. Take one long, low step toward the target onto your plant foot. Make it a bit longer than normal, but comfortable. Freeze with the knee over the foot until I say the rep number. Then step back to feet together.",
          // A rep = the feet stay well apart for 2 s. PLACEHOLDER numbers.
          rep: { signal: "stride-width", armBelow: 0.15, activeMin: 0.3, exitMargin: 0.05, minActiveMs: 0, holdMs: 2000 },
          needsTarget: true,
        },
      ],
      checks: [
        {
          id: "final-stride",
          label: "Long step",
          measures:
            "Distance between your ankles across the picture just after the plant lands, in body heights: the same final-stride length video analysis measures. Side view only: the stride runs across the picture there.",
          measure: { kind: "value", source: "stride-width", aggregate: "median" },
          window: { from: "plant", to: "plant", endOffsetMs: 100 },
          ...ideal("stride-length"),
          views: ["side"],
          cues: {
            belowMin: ["A bit longer step.", "Longer, lower step."],
            pass: ["Good long step.", "Nice stride."],
            fixed: "Better, a longer step.",
            cantSee: "Couldn't see both feet.",
          },
          tryDrillId: "cross-step-plant-walks",
        },
        kneeOverFootCheck(0.08),
      ],
      nextDrillId: "cross-step-plant-walks",
    },
  },
  {
    id: "cross-step-plant-walks",
    name: "Cross-Step to Plant Walks",
    objective: "Walk only the end of the x-step, slowly: a small cross step behind, then one long step onto the plant foot.",
    skillLevel: "beginner",
    stage: "run-up",
    equipment: ["A disc to hold (no throwing), or nothing", "Phone on a stand", "Flat, grippy ground with room to walk"],
    setup: "Mark a start spot. Stand there side-on to the target, chest toward the phone.",
    steps: [
      "Stand side-on at your start spot, chest to the phone.",
      "Take a small cross step behind with your back foot.",
      "Then one long step onto your plant foot.",
      "Hold the plant for a second.",
      "Walk back to the start and go again.",
    ],
    commonMistakes: ["A big cross step and a short plant step.", "Turning to face the target before the plant.", "Speeding up."],
    safety: [WARM_UP, STOP_WITH_PAIN, FOOTING, "Walking pace only. Keep the phone well off your path."],
    dosage: DOSAGE,
    whatToObserve: ["The plant step is the longest step.", "A steady landing."],
    relatedMeasurementIds: ["stride-length"],
    relatedEvents: ["plant-foot-contact"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 approach throws from the side; compare the final stride length in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["footwork"],
    origin: "app-original",
    evidenceNote: evidence(
      "pitching stride lengths of about 0.5–0.75 body heights [B8, B11] (weak transfer), and Innova's advice to stagger the feet so the hips can rotate [E1]",
    ),
    live: {
      repType: "full-speed-rep",
      intro: "Cross-step to plant. Walk slowly: small cross step, long plant step, hold. One tip after each walk.",
      safety: "Walking pace only. Keep the phone well off your path.",
      limits:
        "From the side the feet and hips travel across the picture, so the camera can count your steps and measure the last one. It can't see which way the plant foot points. Counting steps needs a steady 15 or more frames per second. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "full-body",
          requiredLandmarks: ["plant-ankle", "trail-ankle"],
          repTarget: 6,
          placement:
            "Put the phone to the side of your walk, at right angles to it, 5 to 7 metres away, at about hip height, level with the middle of the walk. Your whole body must stay in the picture from the start to the plant.",
          instructions:
            "Stand side-on at your start spot, chest to the phone. Walk slowly. Take a small cross step behind, then one long step onto your plant foot. Hold the plant for a second. Then walk back to the start. I only count walks toward the target.",
          // A rep = one burst of travel toward the target. PLACEHOLDER numbers (as in X-Step Rhythm Walk-Through).
          rep: { signal: "hip-position", transform: "rate", armBelow: 0.03, activeMin: 0.08, exitMargin: 0.055, minActiveMs: 600 },
          needsTarget: true,
        },
      ],
      checks: [
        {
          id: "final-stride",
          label: "Long plant step",
          measures:
            "Distance between your ankles across the picture just after the plant lands, in body heights: the same final-stride length video analysis measures. Side view only: the stride runs across the picture there.",
          measure: { kind: "value", source: "stride-width", aggregate: "median" },
          window: { from: "plant", to: "plant", endOffsetMs: 100 },
          ...ideal("stride-length"),
          views: ["side"],
          cues: {
            belowMin: ["Longer plant step.", "Long last step."],
            pass: ["Good long plant step."],
            fixed: "Better, a longer last step.",
            cantSee: "Couldn't see both feet.",
          },
          tryDrillId: "long-step-freeze",
        },
        {
          id: "two-steps",
          label: "Cross step, then plant",
          measures: "Number of foot landings during the walk: a cross step and a plant step is about two. Side view: the feet travel across the picture there. PLACEHOLDER range.",
          measure: { kind: "steps", foot: "any" },
          pass: { min: 2, max: 4 },
          warnMargin: 1,
          views: ["side"],
          cues: {
            belowMin: ["Cross step, then plant."],
            aboveMax: ["Just two steps."],
            pass: ["Nice and smooth."],
            fixed: "Better, two clean steps.",
            cantSee: "Couldn't count the steps.",
          },
        },
      ],
      nextDrillId: "x-step-rhythm-walkthrough",
    },
  },

  // ---------------------------------------------------------------- slow-brace (BH + FH; FH was thin)
  {
    id: "front-leg-block-steps",
    name: "Front-Leg Block Steps",
    objective: "Step onto a softly bent front leg, then firm it up and let it straighten a little as you turn over it.",
    skillLevel: "beginner",
    stage: "one-step",
    equipment: ["A disc to hold at your chest (no throwing), or nothing", "Phone on a stand", "Flat, grippy ground"],
    setup: "Stand side-on to the target, feet together, one step behind your plant spot, chest toward the phone.",
    steps: [
      "Feet together, side-on, chest to the phone.",
      "Step onto your front foot with a soft knee.",
      "Turn your hips over it, and push the front leg a little straighter as you turn.",
      "Don't lock the knee.",
      "Hold the finish. Step back and go again.",
    ],
    commonMistakes: ["The knee keeps sinking as you turn.", "Locking the knee straight.", "Leaning forward past the front foot."],
    safety: [WARM_UP, STOP_WITH_PAIN, FOOTING, "Firm, not locked: keep a small bend in the knee."],
    dosage: DOSAGE,
    whatToObserve: ["A soft knee on landing.", "The front leg firms up and straightens a little as you turn."],
    relatedMeasurementIds: ["plant-knee-angle-at-plant", "plant-knee-flex-change", "interval-plant-to-brace"],
    relatedEvents: ["plant-foot-contact", "brace-established"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws from the side; compare the plant-knee angle change in Video Analysis.",
    relatedResourceIds: [],
    styles: ["backhand", "forehand"],
    topics: ["plant-and-brace"],
    origin: "app-original",
    evidenceNote: evidence(
      "the lead-leg block idea (section 8, idea 2): faster pitchers straighten the front knee 17° ± 13° between foot contact and release, slower ones about 5° [B5, B6], and in the one disc golf force-plate study a harder front-leg brake went with a faster disc [A1]",
    ),
    live: {
      repType: "sequence",
      intro: "Front-leg block. I'll call: step and land, turn on a firm leg, hold the finish.",
      safety: "No throwing. Firm, not locked. Flat, grippy ground.",
      limits:
        "From the side the camera sees the plant knee bend and straighten across the picture. Only your hips to feet need to be in the picture. It can't measure exactly how much the knee straightened since the landing, so it checks that the knee lands soft and is firmer by the finish. Loose trousers hide the knee. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "lower-body",
          requiredLandmarks: ["plant-hip", "plant-knee", "plant-ankle"],
          repTarget: 6,
          placement: SIDE_LOWER,
          instructions:
            "Stand side-on, feet together, chest to the phone. When I call, step onto your front foot with a soft knee. Then turn your hips over it. Push the front leg a little straighter as you turn. Don't lock the knee. Hold the finish, and step back to the start.",
          needsTarget: true,
        },
      ],
      checks: [
        LANDING_KNEE_CHECK,
        {
          id: "leg-firms-up",
          label: "Front leg firms up",
          measures:
            "Straightest the plant knee gets from the hip turn to the end of the rep (180° is straight). PLACEHOLDER: at least 155°, so a leg that landed bent has straightened a little. The research note's 'straighten, don't fold' finding; the live coach has no change measure yet. Side view only.",
          measure: { kind: "value", source: "plant-knee-angle", aggregate: "max" },
          window: { from: "step:turn", to: "rep-end" },
          pass: { min: 155 },
          warnMargin: 10,
          views: ["side"],
          cues: {
            belowMin: ["Push the front leg straighter.", "Firm leg as you turn."],
            pass: ["Good block.", "Front leg firmed up."],
            fixed: "Better, a firm front leg.",
            cantSee: "Can't see your plant leg.",
          },
          tryDrillId: "one-step-brace",
        },
        kneeOverFootCheck(0.08),
      ],
      sequence: {
        ready: FEET_TOGETHER,
        readyCue: "Feet together, side-on.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [stepInStep("plant", "Step and land"), { ...HIPS_NOW, id: "turn", cue: "Turn on a firm leg", reCue: "Turn. Firm front leg." }, HOLD_FINISH],
      },
      nextDrillId: "forehand-step-and-stick",
    },
  },

  // ---------------------------------------------------------------- forehand
  {
    id: "forehand-step-and-stick",
    name: "Forehand Step and Stick",
    objective: "Stride onto the front foot and stick the landing straight away: the front leg catches you and you stop still.",
    skillLevel: "beginner",
    stage: "one-step",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand", "Flat, grippy ground"],
    setup: "Stand one step behind your forehand plant spot, feet close together, side-on, chest toward the phone.",
    steps: [
      "Feet together, side-on, chest to the phone, disc in your forehand grip.",
      "Stride onto your front foot, toe pointing roughly at the target.",
      "Stick the landing. Stop still straight away.",
      "Hold still for a moment, knee over the foot.",
      "Step back and go again.",
    ],
    commonMistakes: ["Drifting forward after the landing.", "Landing on a locked knee.", "A big, rushed stride."],
    safety: [WARM_UP, STOP_WITH_PAIN, FOOTING, "Dry reps only. Land softly."],
    dosage: DOSAGE,
    whatToObserve: ["You stop still soon after the foot lands.", "A soft, firm front knee."],
    relatedMeasurementIds: ["interval-plant-to-brace", "plant-knee-angle-at-plant", "head-sway-throw"],
    relatedEvents: ["plant-foot-contact", "brace-established"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 forehands in slow motion (120 fps or more); mark plant and brace and compare the interval in Video Analysis.",
    relatedResourceIds: [],
    styles: ["forehand"],
    topics: ["forehand", "plant-and-brace", "balance"],
    origin: "app-original",
    evidenceNote: evidence(
      "the pitching finding that the pelvis peaks very soon after foot contact (about 12% of the time to release [B2]), which needs a front leg that firms up within tens of milliseconds, and the disc golf link between a hard front-leg brake and disc speed [A1]",
    ),
    live: {
      repType: "sequence",
      intro: "Forehand step and stick. I'll call: stride and stick, then freeze. Stop still straight away.",
      safety: "Dry reps only: hold on to the disc. Land softly on flat, grippy ground.",
      limits:
        "From the side the camera sees the stride land, the front knee, and how much your head keeps moving just after the landing. It can't see which way the front foot points. Finding the landing needs a steady 15 or more frames per second. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "full-body",
          requiredLandmarks: ["plant-knee", "plant-ankle"],
          repTarget: 6,
          placement:
            "Put the phone to the side of your throwing line, at right angles to it, 4 to 6 metres away, at about hip height, so your whole body and your step fit in the picture. Stand side-on to the target with your chest toward the phone.",
          instructions:
            "Stand one step back, feet together, chest to the phone. Hold the disc in your forehand grip. When I call, stride onto your front foot, toe roughly at the target. Stick the landing. Stop still straight away. Hold until I give feedback, then step back.",
          needsTarget: true,
        },
      ],
      checks: [
        {
          id: "quick-stick",
          label: "Stops still after landing",
          measures:
            "How much your head moves forward and back in the half second after the landing, in body heights. A slow brace keeps you drifting. Side view: that movement runs across the picture. PLACEHOLDER, starting from the app's head-movement number (0.1).",
          measure: { kind: "sway", point: "head", axis: "x" },
          window: { from: "plant", to: "plant", endOffsetMs: 500 },
          pass: { max: IDEAL_RANGES["head-sway"].target.max },
          warnMargin: 0.05,
          views: ["side"],
          cues: {
            aboveMax: ["Stick it. Stop still.", "Land and stop.", "Front leg catches you."],
            pass: ["Stuck it. Nice.", "Quick, still landing."],
            fixed: "Better, a quick stop.",
            cantSee: "Lost your head there.",
          },
          tryDrillId: "front-leg-block-steps",
        },
        LANDING_KNEE_CHECK,
        kneeOverFootCheck(0.1),
      ],
      sequence: {
        ready: { source: "stride-width", max: 0.15, hysteresis: 0.03 },
        readyCue: "One step back, feet together.",
        restMs: 2500,
        defaultTempo: "slow",
        steps: [stepInStep("stride", "Stride and stick"), { id: "freeze", cue: "Freeze", reCue: "Hold still.", detect: { ...HOLD_STILL, holdMs: 1500 }, timeoutMs: 5000 }],
      },
      nextDrillId: "forehand-stride-and-hold",
    },
  },
  {
    id: "forehand-hips-first-shadows",
    name: "Forehand Hips-First Shadow Turns",
    objective: "A slow forehand shadow turn where the hips start, the chest follows, and the arm comes last.",
    skillLevel: "beginner",
    stage: "standstill",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand behind you"],
    setup: "Forehand stance, feet set, side-on to the target. The phone is behind you, looking toward the target.",
    steps: [
      "Forehand stance, feet set, disc back by your hip, elbow bent.",
      "Turn your hips toward the target first. Your chest stays back a moment.",
      "Then let your chest follow.",
      "The arm comes last. Hold on to the disc.",
      "Hold your finish. Then reset.",
    ],
    commonMistakes: ["Hips and chest turning together.", "The arm starting the turn.", "Letting go of the disc."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Dry reps only. Smooth and slow; stop if the inner elbow aches."],
    dosage: DOSAGE,
    whatToObserve: ["The hip line opens before the shoulder line (rear view)."],
    relatedMeasurementIds: ["interval-pelvis-to-torso-start", "hip-shoulder-separation-lag"],
    relatedEvents: ["pelvis-rotation-start", "torso-rotation-start"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 forehands from behind at 120 fps or more; compare the hips → shoulders turning delay in Video Analysis.",
    relatedResourceIds: [],
    styles: ["forehand"],
    topics: ["forehand", "sequencing"],
    origin: "app-original",
    evidenceNote: evidence(
      "the pitching order of pelvis, then trunk, then arm [B1], with peak pelvis speed coming before peak trunk speed (about 12% vs 36% of foot contact → release [B2]); the forehand moves most like a pitch (section 6)",
    ),
    live: {
      repType: "sequence",
      intro: "Forehand hips-first turns, dry. I'll call: hips first, now the chest, arm last and hold.",
      safety: "Dry reps only: hold on to the disc. Smooth and slow.",
      limits:
        "From behind, side-on hips and shoulders look narrow and widen as they open, so the camera can see which starts first. It doesn't judge the arm from behind. At slow tempo the coach waits between calls, so it checks only the order. Only your head to hips need to be in the picture. Timing needs a steady 15 or more frames per second. " +
        REAR_LIMITS_NOTE,
      views: [
        {
          view: "rear",
          framing: "upper-body",
          requiredLandmarks: ["left-hip", "right-hip", "left-shoulder", "right-shoulder"],
          repTarget: 8,
          placement: rearPlacement("upper-body"),
          instructions:
            "Forehand stance, feet set, side-on. Disc back by your hip, elbow bent. When I say hips first, turn your hips toward the target. Your chest stays back. When I say now the chest, let it follow. Then the arm comes last. Hold on to the disc, and hold your finish.",
          needsTarget: false,
        },
      ],
      checks: [
        {
          id: "hips-before-shoulders",
          label: "Hips start before shoulders",
          measures:
            "Time from the hips starting to open to the shoulders starting to open, in milliseconds; zero or negative means they turned together or the shoulders went first. Rear view only. Only the lower limit of the app's forehand range is used, because the coach's pauses stretch the gap.",
          measure: { kind: "gap", from: "hip-turn-start", to: "shoulder-turn-start" },
          ...idealLowerLimit("hips-before-shoulders-forehand"),
          views: ["rear"],
          cues: {
            belowMin: ["Hips first.", "Hips first. Chest follows."],
            pass: ["Hips first. Nice.", "Good order."],
            fixed: "Better, the hips led.",
            cantSee: "Couldn't time the turn.",
          },
          tryDrillId: "folded-arm-hip-turns",
        },
      ],
      sequence: {
        readyCue: "Forehand stance, side-on.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [
          { id: "hips", cue: "Hips first", reCue: "Turn just the hips.", detect: { ...HIPS_OPEN_REAR, holdMs: 150 }, timeoutMs: 5000 },
          CHEST_FOLLOWS,
          { ...HOLD_FINISH, cue: "Arm last, then hold" },
        ],
      },
      nextDrillId: "forehand-disc-waits",
    },
  },
  {
    id: "forehand-disc-waits",
    name: "Forehand: Disc Waits for the Hips",
    objective: "A slow forehand shadow rep where the disc stays back while the hips start to turn, then the elbow leads.",
    skillLevel: "beginner",
    stage: "standstill",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand"],
    setup: "Forehand stance, feet set, side-on, chest toward the phone, so your throwing arm is on the phone's side.",
    steps: [
      "Forehand stance, feet set, chest to the phone.",
      "Take the disc back, elbow bent near your side.",
      "Turn your hips toward the target. The disc stays back.",
      "Then the elbow leads forward. Hold on to the disc.",
      "Hold your finish. Then reset.",
    ],
    commonMistakes: ["The arm moving before the hips.", "Straightening the arm early.", "Swinging hard."],
    safety: [WARM_UP, STOP_WITH_PAIN, "Dry reps only. Stop if the inner elbow aches."],
    dosage: DOSAGE,
    whatToObserve: ["The disc is still back when the hips start to turn.", "The elbow leads after the hips."],
    relatedMeasurementIds: ["interval-torso-to-arm", "interval-reach-back-to-pelvis-start", "interval-pelvis-start-to-power-pocket"],
    relatedEvents: ["max-reach-back", "pelvis-rotation-start", "arm-acceleration"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 forehands from behind in slow motion; compare the torso → arm order in Video Analysis.",
    relatedResourceIds: [],
    styles: ["forehand"],
    topics: ["forehand", "sequencing"],
    origin: "app-original",
    evidenceNote: evidence(
      "the pitching order of pelvis, then trunk, then arm [B1], the pelvis already turning as the front foot lands [B10], and the survey finding that forehand throwers report more elbow injuries [A5], which an arm-led forehand may add to",
    ),
    live: {
      repType: "sequence",
      intro: "Forehand, disc waits. I'll call: disc back, hips turn and the disc waits, elbow leads, hold the finish.",
      safety: "Dry reps only: hold on to the disc. Stop if the inner elbow aches.",
      limits:
        "Dry reps: the camera can't see the disc. From the side it sees where your throwing hand is along the target line and, roughly, when the hips start to open. " +
        HIP_SIDE_NOTE +
        " " +
        UPPER_NOTE,
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement: SIDE_UPPER_FOREHAND,
          instructions:
            "Forehand stance, feet set, chest to the phone. When I say disc back, take it back with the elbow bent near your side. Then turn your hips toward the target. The disc stays back. When I say elbow leads, bring the elbow forward. Hold on to the disc, and hold your finish.",
          needsTarget: true,
        },
      ],
      checks: [armWaitsCheck(-0.08, "forehand-rocker-throws"), hipsBeforeArmCheck("elbow-lead", "forehand-rocker-throws")],
      sequence: {
        readyCue: "Forehand stance, chest to me.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [
          { id: "back", cue: "Disc back", reCue: "Disc back a bit.", detect: { source: "hand-forward", max: -0.15, hysteresis: 0.05, holdMs: 200 }, timeoutMs: 4000 },
          { ...HIPS_NOW, cue: "Hips turn, disc waits", reCue: "Hips first. Disc stays back." },
          { id: "elbow-lead", cue: "Elbow leads", reCue: "Bring the elbow forward.", detect: { source: "hand-forward", min: -0.05, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 4000 },
          HOLD_FINISH,
        ],
      },
      nextDrillId: "forehand-stride-turn",
    },
  },
  {
    id: "forehand-stride-turn",
    name: "Forehand Stride and Turn",
    objective: "Stride onto the front foot with the disc back, and start the hip turn as the foot lands: not before, and not long after.",
    skillLevel: "beginner",
    stage: "one-step",
    equipment: ["A disc to hold (no throwing)", "Phone on a stand", "Flat, grippy ground"],
    setup: "Stand one step behind your forehand plant spot, feet close together, side-on, chest toward the phone.",
    steps: [
      "Feet together, side-on, chest to the phone, disc in your forehand grip.",
      "Stride onto your front foot with the disc back.",
      "As the foot lands, turn your hips. The disc is still back.",
      "Then the elbow leads forward. Hold on to the disc.",
      "Hold your finish. Step back and go again.",
    ],
    commonMistakes: ["Turning the hips while the foot is still in the air.", "Landing and waiting before the hips turn.", "The arm going first."],
    safety: [WARM_UP, STOP_WITH_PAIN, FOOTING, "Dry reps only. Stop if the inner elbow aches."],
    dosage: DOSAGE,
    whatToObserve: ["The hips start to turn as the foot lands.", "The disc is still back when the hips go."],
    relatedMeasurementIds: ["interval-plant-to-pelvis-start", "interval-reach-back-to-pelvis-start", "interval-pelvis-start-to-power-pocket"],
    relatedEvents: ["plant-foot-contact", "max-reach-back", "pelvis-rotation-start"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 forehands in slow motion (120 fps or more); compare plant → hips fire and full reach-back → hips fire in Video Analysis.",
    relatedResourceIds: [],
    styles: ["forehand"],
    topics: ["forehand", "plant-and-brace", "sequencing"],
    origin: "app-original",
    evidenceNote: evidence(
      "the pitching findings that the pelvis is already turning as the front foot lands and peaks soon after [B10, B2], with the arm still cocked at that moment [B4], and the coaching advice to keep the hips closed until the lead foot plants [E2]",
    ),
    live: {
      repType: "sequence",
      intro: "Forehand stride and turn, dry. I'll call: stride with the disc back, turn the hips now, elbow leads, hold.",
      safety: "Dry reps only: hold on to the disc. Step gently on flat, grippy ground.",
      limits:
        "From the side, with your whole body in the picture, the camera sees the stride land, where your throwing hand is, and roughly when the hips start to open. " +
        HIP_SIDE_NOTE +
        " At slow tempo the coach pauses before each call, so it only checks that the hips didn't open before the plant. It can't see which way the front foot points. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "full-body",
          requiredLandmarks: ["plant-ankle", "trail-ankle", "throw-wrist"],
          repTarget: 6,
          placement:
            "Put the phone to the side of your throwing line, at right angles to it, 4 to 6 metres away, at about hip height, so your whole body and your step fit in the picture. Stand side-on to the target with your chest toward the phone, so your throwing arm is on the phone's side.",
          instructions:
            "Stand one step back, feet together, chest to the phone, disc in your forehand grip. When I call, stride onto your front foot with the disc back. As the foot lands, turn your hips. Then the elbow leads. Hold on to the disc. Hold your finish, and step back.",
          needsTarget: true,
        },
      ],
      checks: [{ ...HIPS_NOT_BEFORE_PLANT_SIDE, tryDrillId: "land-then-turn" }, armWaitsCheck(-0.08, "forehand-disc-waits")],
      sequence: {
        ready: { source: "stride-width", max: 0.15, hysteresis: 0.03 },
        readyCue: "One step back, feet together.",
        restMs: 2500,
        defaultTempo: "slow",
        steps: [
          stepInStep("stride", "Stride, disc back", { passThrough: true }),
          { ...HIPS_NOW, cue: "Turn the hips now" },
          { id: "elbow-lead", cue: "Elbow leads", reCue: "Bring the elbow forward.", detect: { source: "hand-forward", min: -0.05, hysteresis: 0.05, holdMs: 0 }, timeoutMs: 4000 },
          HOLD_FINISH,
        ],
      },
      nextDrillId: "forehand-disc-waits",
    },
  },
];
