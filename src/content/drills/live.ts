/**
 * Drills with a Live Coach script (camera + voice). All text is original to this app.
 *
 * ⚠ Every threshold in the `live` scripts is a hand-picked PLACEHOLDER, not a validated norm.
 * Live numbers are 2D estimates from a single camera; see the `limits` and `measures` text.
 */
import type { Drill } from "../schema";
import { STOP_WITH_PAIN, WARM_UP, FOOTING } from "./common";

const PHONE_SAFETY = "Keep the phone and stand out of the disc's line: these are dry reps with no throw, and the camera stays beside or behind you.";
const LIVE_EVIDENCE =
  "Written for this app from the owner's coaching model. The live checks are rough 2D estimates with placeholder thresholds; they are not scientifically validated. Judge the drill by whether your filmed throws change.";

export const LIVE_DRILLS: Drill[] = [
  {
    id: "pocket-elbow-up-reps",
    name: "Power Pocket Elbow-Up Reps (Live)",
    objective:
      "Rehearse the power pocket with the coach calling each step: reach back, pull through with the elbow leading, and hold the pocket with the elbow ahead of the chest line and up and away from the body.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["A disc to hold (no throwing)", "Phone or laptop on a stand, 3–5 m away"],
    setup:
      "Stand side-on to your target in your plant position, chest facing the phone. The phone stands to the side, at right angles to your throwing line, about hip height.",
    steps: [
      "Stand still, side-on to the target, chest facing the phone. The coach calls the first step when you are ready.",
      "'Reach back': reach back with the disc, keeping your chest facing the phone. The coach waits until it sees it.",
      "'Pull through, elbow first': pull through, leading with the elbow. It moves toward the target ahead of the line through both shoulders.",
      "'Hold the pocket': stop in the power pocket. Upper arm roughly square to your chest line and about 90° out from your side, not tucked against the ribs.",
      "Listen for the feedback, relax, and the next rep starts. Pick slow, medium or game speed before you start.",
    ],
    commonMistakes: [
      "Letting the elbow fall back behind the shoulder line as the body turns (shoulder collapse).",
      "Pinning the elbow to the ribs (elbow hugging).",
      "Shrugging the shoulder up to fake a high elbow.",
      "Turning the chest away from the phone, which hides the arm from the camera.",
    ],
    safety: [WARM_UP, STOP_WITH_PAIN, PHONE_SAFETY, "Slow, controlled reps only; don't snap the arm through."],
    dosage: { reps: "2 sets of 8 coached reps", duration: "About 5 minutes", frequency: "Most days, as a warm-up" },
    whatToObserve: [
      "Elbow ahead of the chest line in the pocket (the angle between the shoulder line and the upper arm stays at or above about 90°).",
      "Space between the elbow and the body (upper arm about 90° from the torso).",
    ],
    relatedMeasurementIds: ["shoulder-arm-angle-power-pocket", "arm-torso-angle-power-pocket"],
    relatedEvents: ["power-pocket"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 easy throws from behind and compare the power-pocket arm angles in Video Analysis with earlier clips.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["arm-path"],
    origin: "app-original",
    evidenceNote: LIVE_EVIDENCE,
    live: {
      repType: "sequence",
      intro: "Power pocket. I'll call each step and wait for you: reach back, pull through elbow first, hold the pocket.",
      safety: "Dry reps only. No throwing toward the phone.",
      limits:
        "Both angles live in a nearly flat, horizontal plane that a hip-height camera sees almost edge-on. The side view keeps the important part: whether the elbow is ahead of or behind your chest line, and how far it is from your side, as long as your chest faces the phone. When your chest turns away, or the upper arm points at the camera, the coach says it can't see instead of guessing. A rear camera sees the chest line end-on in this position, so it isn't used here. Only your head to hips needs to be in the picture, so you can stand closer and the arm looks bigger. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "upper-body",
          requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement:
            "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about chest height. It only needs to see you from the head to the hips. Stand so your chest faces the phone.",
          instructions:
            "Face the phone, side-on to the target, and stand still. I'll call each step and wait until I see it. Reach back, pull through elbow first, then hold the pocket until I give you feedback.",
          needsTarget: true,
        },
      ],
      checks: [
        {
          id: "elbow-ahead",
          label: "Elbow ahead of chest line",
          measures:
            "Angle at the throwing shoulder between the line to the other shoulder and the upper arm (shoulder collapse below about 90°). Side view only: from there the 90° line between 'ahead of' and 'behind' the chest line survives the flat picture; from behind, the chest line points at the camera.",
          measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "median" },
          pass: { min: 90 },
          warnMargin: 10,
          views: ["side"],
          cues: {
            belowMin: ["Elbow ahead of your chest", "Lead with the elbow", "Keep the elbow in front of the shoulder line"],
            pass: ["Elbow ahead. Nice.", "Good pocket."],
            fixed: "That's it, elbow ahead.",
            cantSee: "Turn your chest toward the phone so I can see your arm.",
          },
          tryDrillId: "elbow-ahead-pull-throughs",
        },
        {
          id: "elbow-up-away",
          label: "Elbow up and away",
          measures:
            "Angle at the throwing shoulder between the torso (shoulder to hip) and the upper arm; about 90° means up and away, much less means hugging. This angle faces a side camera when your chest faces the phone, so the side view is used.",
          measure: { kind: "value", source: "arm-torso-angle", aggregate: "median" },
          pass: { min: 75, max: 120 },
          warnMargin: 10,
          views: ["side"],
          cues: {
            belowMin: ["Elbow up and away from your side", "Make space under the elbow", "Don't hug the ribs"],
            aboveMax: ["Relax the shoulder down a little", "Elbow a touch lower"],
            pass: ["Good space under the elbow.", "Elbow up, nice."],
            fixed: "Better, elbow away from the body.",
            cantSee: "I can't see your elbow clearly. Face the phone a bit more.",
          },
          tryDrillId: "elbow-up-band-pulls",
        },
      ],
      sequence: {
        readyCue: "Stand still, side-on, chest to the phone.",
        restMs: 1500,
        defaultTempo: "slow",
        steps: [
          {
            id: "reach-back",
            cue: "Reach back",
            passThrough: true, // full reach-back is a split second: never pause on it
            reCue: "Reach back a bit further",
            detect: { source: "hand-forward", max: -0.3, hysteresis: 0.06, holdMs: 200 },
            timeoutMs: 4000,
          },
          {
            id: "pull-through",
            cue: "Pull through, elbow first",
            reCue: "Elbow leads. Pull through.",
            detect: { source: "hand-forward", min: -0.2, hysteresis: 0.05, holdMs: 0 },
            timeoutMs: 4000,
          },
          {
            id: "pocket",
            cue: "Hold the pocket",
            reCue: "Stop in the pocket",
            detect: { source: "hand-forward", min: -0.2, max: 0.22, hysteresis: 0.06, holdMs: 800 },
            timeoutMs: 4000,
            checks: ["elbow-ahead", "elbow-up-away"],
          },
        ],
      },
      nextDrillId: "pocket-pause-throws",
    },
  },
  {
    id: "step-and-plant-live",
    name: "Step-and-Plant Brace (Live)",
    objective:
      "Practise a firm, closed plant: the plant foot lands across the target line, the knee braces over the foot, and the hips fire right after the plant, with the camera checking each rep.",
    skillLevel: "beginner",
    stage: "one-step",
    equipment: ["A disc to hold at your chest (no throwing)", "Phone or laptop on a stand", "Flat, grippy ground"],
    setup:
      "Pick a spot to plant with a little room to step. First film from behind (looking down your target line), then from the side.",
    steps: [
      "Rear view: start facing the target, feet together, disc at your chest.",
      "Turn side-on and step onto your plant foot, toe across the target line or turned slightly away from the target.",
      "As the foot lands, let the hips start turning you toward the target. Plant first, then hips. Finish facing the target.",
      "Step straight back to the start without turning around, and repeat.",
      "Side view: from feet together, step into your plant, freeze for a second with the plant knee softly bent over the foot, then step back.",
    ],
    commonMistakes: [
      "Landing with the toe already pointing at the target (open), which weakens the brace.",
      "Opening the hips before the plant foot is down (spinning out).",
      "Locking the plant knee straight, or letting it sink and drift toward the target.",
      "Turning the toe so far away that the knee feels twisted.",
    ],
    safety: [
      WARM_UP,
      STOP_WITH_PAIN,
      FOOTING,
      "Keep the knee pointing roughly the same way as the toe; ease off if the knee feels twisted.",
      PHONE_SAFETY,
    ],
    dosage: { reps: "6 reps from behind, then 6 from the side", duration: "About 10 minutes", frequency: "2–3 sessions a week" },
    whatToObserve: [
      "Plant-foot direction to the target line (perpendicular or slightly closed).",
      "Hips start turning at or just after the plant, not before.",
      "Plant knee softly bent and over the foot, not locked or drifting forward.",
    ],
    relatedMeasurementIds: ["plant-foot-angle-at-plant", "plant-knee-angle-at-plant", "plant-knee-flex-change"],
    relatedEvents: ["plant-foot-contact", "brace-established"],
    relatedTechDiscMetrics: [],
    followUpTest: "Film 5 throws from behind and compare the plant-foot angle in Video Analysis with earlier clips.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["plant-and-brace", "sequencing"],
    origin: "app-original",
    evidenceNote: LIVE_EVIDENCE,
    live: {
      repType: "slow-rep",
      intro: "Step and plant. Plant first, then the hips. I'll check your foot, your timing and your brace.",
      safety: "No throwing. Keep the phone out of the disc's line.",
      limits:
        "From behind, the camera sees the foot's sideways direction well, but the toward-or-away part only as a small up-or-down shift, so it can't always tell an open toe from a closed one; then it says so. The plant moment and the hip turn are estimated from how the foot stops moving and how fast the hip line appears to widen. That needs a steady 15 or more frames per second, otherwise the coach skips the timing. The side view judges the knee, not the foot. All numbers are estimates.",
      views: [
        {
          view: "rear",
          framing: "full-body",
          repTarget: 6,
          placement:
            "Put the phone behind you, on your target line, looking toward the target, 5 to 8 metres back, at about hip height or a little higher.",
          instructions:
            "Start facing the target, feet together. Turn side-on and step into your plant, then let the hips turn you through to face the target. Step straight back without turning around, and go again.",
          rep: { signal: "shoulder-width", armAbove: 0.17, activeMax: 0.12, exitMargin: 0.03, minActiveMs: 700 },
          needsTarget: false,
        },
        {
          view: "side",
          framing: "lower-body",
          requiredLandmarks: ["plant-knee", "plant-ankle"],
          repTarget: 6,
          placement:
            "Put the phone to the side of your throwing line, at right angles to it, 3 to 6 metres away, at about knee height. It only needs to see you from the hips down. Stand side-on to the target, chest toward the phone.",
          instructions:
            "Feet together, chest toward the phone. Step into your plant and freeze for a second with the knee softly bent over the foot. Then step back and go again.",
          rep: { signal: "stride-width", armBelow: 0.15, activeMin: 0.3, exitMargin: 0.05, minActiveMs: 0, holdMs: 1000 },
          needsTarget: true,
        },
      ],
      checks: [
        {
          id: "plant-foot-closed",
          label: "Plant foot across the line",
          measures:
            "Angle between the plant foot (heel to toe) and the target line: 90° is perpendicular, more is closed (toe away from the target), less is open. Rear view only: from behind, the sideways part of the foot is seen at full size.",
          measure: { kind: "value", source: "plant-foot-direction", aggregate: "median" },
          pass: { min: 80, max: 135 },
          warnMargin: 8,
          views: ["rear"],
          cues: {
            belowMin: ["Turn the plant toe away from the target", "Land with the toe across the line"],
            aboveMax: ["Ease the toe back toward square", "That's very closed. Square it up a little."],
            pass: ["Good plant foot.", "Foot across the line, nice."],
            fixed: "Better, the foot is across the line.",
            cantSee: "I can't see your plant foot clearly from here.",
          },
          tryDrillId: "closed-plant-step-throughs",
        },
        {
          id: "hips-after-plant",
          label: "Hips fire after the plant",
          measures:
            "Time from the plant (foot stops moving) to the hips starting to turn (hip line starts widening quickly), in milliseconds. Negative means the hips went first. Rear view only: from behind, side-on hips look narrow and visibly widen as they open; from the side they barely change at first.",
          measure: { kind: "gap", from: "plant", to: "hip-turn-start" },
          pass: { min: -80, max: 350 },
          warnMargin: 60,
          views: ["rear"],
          cues: {
            belowMin: ["Hips opened before the plant. Land first.", "Land first, then fire the hips."],
            aboveMax: ["Plant, then fire the hips.", "Let the hips go right after the plant."],
            pass: ["Good. Plant, then hips.", "Nice timing."],
            fixed: "Better timing.",
            cantSee: "I couldn't time the hips on that one.",
          },
          tryDrillId: "hips-lead-rotations",
        },
        {
          id: "plant-knee-soft",
          label: "Plant knee soft, not locked",
          measures:
            "Hip–knee–ankle angle of the plant leg while you hold the plant (180° is straight). Side view only: the knee bends across the picture there.",
          measure: { kind: "value", source: "plant-knee-angle", aggregate: "median" },
          pass: { min: 140, max: 172 },
          warnMargin: 6,
          views: ["side"],
          cues: {
            belowMin: ["Firm up the front leg", "Stop the knee sinking. Brace."],
            aboveMax: ["Keep a small bend in the plant knee", "Don't lock the knee"],
            pass: ["Solid front leg.", "Good brace."],
            fixed: "Better, firm but not locked.",
            cantSee: "I can't see your plant leg clearly.",
          },
          tryDrillId: "one-step-brace",
        },
        {
          id: "knee-over-foot",
          label: "Knee over the foot",
          measures:
            "How far the plant knee sits ahead of the plant ankle toward the target, in body heights. Side view only: forward drift runs across the picture there.",
          measure: { kind: "value", source: "plant-knee-ahead", aggregate: "max" },
          pass: { max: 0.08 },
          warnMargin: 0.03,
          views: ["side"],
          cues: {
            aboveMax: ["Keep the knee over the foot", "Brace. Don't let the knee drift forward."],
            pass: ["Knee over the foot, good."],
            fixed: "Better, the knee stayed over the foot.",
            cantSee: "I can't see your plant knee clearly.",
          },
          tryDrillId: "plant-and-freeze",
        },
      ],
      nextDrillId: "one-step-brace",
    },
  },
  {
    id: "bodyweight-squat-live",
    name: "Bodyweight Squats (Live)",
    objective:
      "A simple strength-and-mobility set for the legs and hips with rep counting and gentle form cues. General fitness only, not a disc golf technique drill.",
    skillLevel: "beginner",
    stage: "no-throw",
    equipment: ["Nothing; a chair behind you is optional for confidence", "Phone or laptop on a stand"],
    setup: "Stand with your feet about shoulder-width apart, toes turned out slightly, on flat ground. Clear space around you.",
    steps: [
      "Push the hips back and bend the knees as if sitting onto a chair.",
      "Go only as low as feels comfortable, keeping the heels down and the chest fairly tall.",
      "Let the knees travel in line with your toes, not caving inward.",
      "Stand back up smoothly. That's one rep.",
    ],
    commonMistakes: ["Knees caving inward on the way up.", "Heels lifting off the ground.", "Folding far forward at the chest.", "Rushing the reps."],
    safety: [
      WARM_UP,
      STOP_WITH_PAIN,
      "Squat only to a depth that feels comfortable; there is no prize for going lower. If you have a knee, hip or back condition, check with a health professional first.",
      "Keep the camera stand out of the way so you can't trip over it.",
    ],
    dosage: { reps: "2 sets of 10 (5 per camera view)", duration: "About 5 minutes", frequency: "2–3 times a week" },
    whatToObserve: ["A comfortable, steady depth.", "Chest stays fairly tall.", "Knees track over the toes."],
    relatedMeasurementIds: [],
    relatedEvents: [],
    relatedTechDiscMetrics: [],
    followUpTest: "After two weeks, check whether 10 comfortable reps feel easier and the knee cue comes up less often.",
    relatedResourceIds: [],
    styles: ["backhand", "forehand"],
    topics: ["fitness", "balance"],
    origin: "app-original",
    evidenceNote:
      "A standard general-fitness exercise, written for this app. The cues are conservative rough 2D estimates with placeholder thresholds, not scientifically validated and not medical advice.",
    live: {
      repType: "workout-rep",
      intro: "Bodyweight squats. Only go as low as is comfortable. I'll count and give one short tip after a rep when it helps.",
      safety: "Stop if anything hurts. This is general fitness, not medical advice.",
      limits:
        "From the side the camera sees depth and how far you lean; from the front it sees whether the knees cave in. It can't see the heels lifting reliably, or anything about your joints themselves. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "full-body",
          repTarget: 5,
          placement: "Put the phone to your side, 3 to 6 metres away, at about hip height, so your whole body is in the picture.",
          instructions: "Turn side-on to the phone. Squat down to a comfortable depth and stand back up. I'll count.",
          rep: { signal: "knee-angle", armAbove: 160, activeMax: 140, exitMargin: 10, minActiveMs: 250 },
          needsTarget: false,
        },
        {
          view: "front",
          framing: "lower-body",
          repTarget: 5,
          placement: "Put the phone in front of you, 2 to 4 metres away, at about knee height. It only needs to see you from the hips down. Face it.",
          instructions: "Face the phone. Squat to a comfortable depth, knees in line with your toes. I'll count.",
          rep: { signal: "knee-angle", armAbove: 160, activeMax: 140, exitMargin: 10, minActiveMs: 250 },
          needsTarget: false,
        },
      ],
      checks: [
        {
          id: "knees-out",
          label: "Knees over toes",
          measures:
            "Distance between the knees divided by the distance between the ankles, at its narrowest in the rep. Well below 1 suggests the knees are caving in. Front view only: the knees' sideways movement runs across the picture there.",
          measure: { kind: "value", source: "knee-width-ratio", aggregate: "min" },
          pass: { min: 0.85 },
          warnMargin: 0.1,
          views: ["front"],
          cues: {
            belowMin: ["Knees out over your toes", "Push the knees out a little"],
            pass: ["Knees tracking well.", "Good knees."],
            fixed: "Better, knees over the toes.",
            cantSee: "I can't see your knees clearly. Face the phone.",
          },
        },
        {
          id: "squat-depth",
          label: "Comfortable depth",
          measures:
            "Smallest knee angle in the rep (180° is straight). Side view only: from the front the thigh points at the camera and the angle can't be read.",
          measure: { kind: "value", source: "knee-angle", aggregate: "min" },
          pass: { max: 115 },
          warnMargin: 15,
          views: ["side"],
          cues: {
            aboveMax: ["A little lower, only if comfortable", "Sit back a bit more if it feels fine"],
            pass: ["Good depth.", "Nice and low."],
            fixed: "Good, a bit deeper.",
            cantSee: "I can't see your legs clearly. Turn side-on.",
          },
        },
        {
          id: "chest-up",
          label: "Chest fairly tall",
          measures: "How far the line from hips to shoulders leans from vertical, at its most. Side view only.",
          measure: { kind: "value", source: "trunk-lean", aggregate: "max" },
          pass: { max: 50 },
          warnMargin: 8,
          views: ["side"],
          cues: {
            aboveMax: ["Chest up a little", "Keep the chest a bit taller"],
            pass: ["Good posture."],
            fixed: "Better, chest taller.",
            cantSee: "I can't see your back clearly. Turn side-on.",
          },
          tryDrillId: "hip-hinge-posture-holds",
        },
      ],
      nextDrillId: "hip-hinge-posture-holds",
    },
  },
  {
    id: "fire-hips-pull-through",
    name: "Fire the Hips to Pull Through (Live)",
    objective:
      "Rehearse the link from the legs to the arm with the coach calling each step: plant, fire the hips while the disc is still back, then pull through with the elbow up and ahead, and hold the power pocket.",
    skillLevel: "intermediate",
    stage: "one-step",
    equipment: ["A disc to hold (no throwing)", "Phone or laptop on a stand, 4–6 m away", "Flat, grippy ground"],
    setup:
      "Stand side-on to your target with your feet together and room for one step, chest facing the phone. The phone stands to the side, at right angles to your throwing line, about hip height, and sees you from head to feet.",
    steps: [
      "Feet together, side-on, chest to the phone. The coach starts when you're still.",
      "'Plant and reach back': step onto the plant foot, toe across the target line or turned slightly away, and reach back with the disc as you land. Land first.",
      "'Fire the hips': as soon as the plant is down, turn the hips toward the target while the disc stays back. Plant, then fire the hips.",
      "'Pull through, elbow up': let the hips pull the arm. The elbow leads, up and away from your side and ahead of the line through both shoulders.",
      "'Hold the pocket': stop in the power pocket until you hear the feedback. Pick slow, medium or game speed before you start.",
    ],
    commonMistakes: [
      "Opening the hips before the plant foot is down (spinning out).",
      "Pulling with the arm first and turning the hips late (arm-led).",
      "Letting the elbow fall behind the shoulder line as the body turns (shoulder collapse).",
      "Pinning the elbow to the ribs (elbow hugging).",
      "Turning the chest away from the phone before the pocket, which hides the arm from the camera.",
    ],
    safety: [
      WARM_UP,
      STOP_WITH_PAIN,
      FOOTING,
      PHONE_SAFETY,
      "Turn the hips smoothly; keep the knee pointing roughly the same way as the toe, and don't wrench the back.",
    ],
    dosage: { reps: "2 sets of 6 coached reps (slow), then 6 at medium speed", duration: "About 10 minutes", frequency: "2–3 sessions a week" },
    whatToObserve: [
      "The hips start turning at or just after the plant, not before.",
      "The disc is still back when the hips fire (hips fire at about the same moment as full reach-back).",
      "In the pocket, the elbow is ahead of the chest line (shoulder–upper-arm angle about 90° or more) and the upper arm is about 90° from the torso.",
    ],
    relatedMeasurementIds: [
      "interval-plant-to-pelvis-start",
      "interval-reach-back-to-pelvis-start",
      "interval-pelvis-start-to-power-pocket",
      "shoulder-arm-angle-power-pocket",
      "arm-torso-angle-power-pocket",
    ],
    relatedEvents: ["plant-foot-contact", "max-reach-back", "pelvis-rotation-start", "power-pocket"],
    relatedTechDiscMetrics: [],
    followUpTest:
      "Film 5 easy throws from behind and compare plant → hips fire and the power-pocket arm angles in Video Analysis with earlier clips.",
    relatedResourceIds: [],
    styles: ["backhand"],
    topics: ["sequencing", "arm-path", "plant-and-brace"],
    origin: "app-original",
    evidenceNote: LIVE_EVIDENCE,
    live: {
      repType: "sequence",
      intro: "Fire the hips to pull through. I'll call each step and wait: plant and reach back, fire the hips, pull through elbow up, hold the pocket.",
      safety: "Dry reps only. No throwing toward the phone.",
      limits:
        "Every step has to be seen from one camera, and the reach-back and the pocket can only be judged from the side, so this drill uses the side view with your whole body in the picture. From the side the hips look wide and narrow slowly as they start to open, so the hip timing is a rough estimate (it tends to look late); for exact timing, film from behind in Video Analysis or use the rear view of Step-and-Plant Brace. At slow tempo the coach pauses before each call, so it checks that the hips didn't open before the plant and that the disc was still back when they did, not the exact gap. The arm angles are only read while your chest faces the phone. The plant foot's direction can't be seen from the side. All numbers are estimates.",
      views: [
        {
          view: "side",
          framing: "full-body",
          requiredLandmarks: ["plant-ankle", "trail-ankle", "throw-shoulder", "throw-elbow", "throw-wrist"],
          repTarget: 8,
          placement:
            "Put the phone to the side of your throwing line, at right angles to it, 4 to 6 metres away, at about hip height, so your whole body from head to feet is in the picture. Stand side-on to the target, chest toward the phone.",
          instructions:
            "Feet together, side-on, chest to the phone, and stand still. I'll call each step and wait until I see it: plant and reach back, fire the hips, pull through with the elbow up, then hold the pocket until you hear the feedback.",
          needsTarget: true,
        },
      ],
      checks: [
        {
          id: "hips-not-before-plant",
          label: "Plant, then hips",
          measures:
            "Time from the plant (foot stops moving) to the hips starting to open, in milliseconds; negative means the hips went first (spinning out). The lower limit is the ideal range's (−20 ms). From the side the hip start is rough (best from behind), so the amber band is wider. The upper limit isn't used: at slow tempo the coach's pause makes the gap long.",
          measure: { kind: "gap", from: "plant", to: "hip-turn-start" },
          // Lower limit from IDEAL "plant-to-hips-fire" (target min −20 ms); amber widened to 60 ms for the rough side view.
          pass: { min: -20 },
          warnMargin: 60,
          views: ["side"],
          cues: {
            belowMin: ["Hips opened before the plant. Land first.", "Land first, then fire the hips."],
            pass: ["Good. Plant, then hips.", "Nice order."],
            fixed: "Better, plant first.",
            cantSee: "I couldn't time the hips on that one.",
          },
          tryDrillId: "closed-plant-step-throughs",
        },
        {
          id: "arm-waits-for-hips",
          label: "Disc still back when hips fire",
          measures:
            "Where your throwing hand is when the hips start to open: still behind your shoulders means the hips fired at about full reach-back; already by the chest means the arm pulled first (arm-led). Side view only: the hand moves across the picture there.",
          measure: { kind: "value", source: "hand-forward", aggregate: "median" },
          window: { from: "hip-turn-start", to: "hip-turn-start", endOffsetMs: 60 },
          // PLACEHOLDER: full reach-back reads about −0.3 or further back.
          pass: { max: -0.2 },
          warnMargin: 0.05,
          views: ["side"],
          cues: {
            aboveMax: ["The arm went first. Plant, then fire the hips.", "Keep the disc back until the hips go.", "Let the hips pull the arm."],
            pass: ["Hips led the arm. Nice.", "Good, the disc waited for the hips."],
            fixed: "Better, the hips led.",
            cantSee: "I couldn't see your hips start that time.",
          },
          tryDrillId: "hips-lead-rotations",
        },
        {
          id: "elbow-ahead",
          label: "Elbow ahead of chest line",
          measures:
            "Angle at the throwing shoulder between the line to the other shoulder and the upper arm, in the pocket (below about 90° is shoulder collapse). Side view, read only while your chest faces the phone; video analysis sees this best from behind, so the coach treats it as a rough reading.",
          measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "median" },
          idealRangeId: "shoulder-arm-angle",
          // Fallback only (IDEAL "shoulder-arm-angle": target ≥ 90°, watch ≥ 80°).
          pass: { min: 90 },
          warnMargin: 10,
          views: ["side"],
          cues: {
            belowMin: ["Keep the elbow ahead.", "Elbow first. Lead with it.", "Keep the elbow in front of your chest line."],
            pass: ["Elbow ahead. Nice.", "Good pocket."],
            fixed: "That's it, elbow ahead.",
            cantSee: "Turn your chest toward the phone so I can see your arm.",
          },
          tryDrillId: "pocket-elbow-up-reps",
        },
        {
          id: "elbow-up-away",
          label: "Elbow up and away",
          measures:
            "Angle at the throwing shoulder between the torso (shoulder to hip) and the upper arm, in the pocket; about 90° means up and away, much less means hugging. Side view, read only while your chest faces the phone, so the coach treats it as a rough reading.",
          measure: { kind: "value", source: "arm-torso-angle", aggregate: "median" },
          idealRangeId: "arm-torso-angle",
          // Fallback only (IDEAL "arm-torso-angle": target ≥ 80°, watch ≥ 70°).
          pass: { min: 80 },
          warnMargin: 10,
          views: ["side"],
          cues: {
            belowMin: ["Elbow up and away from your side.", "Make space under the elbow.", "Don't hug the ribs. Elbow up."],
            pass: ["Good space under the elbow.", "Elbow up, nice."],
            fixed: "Better, elbow away from the body.",
            cantSee: "I can't see your elbow clearly. Face the phone a bit more.",
          },
          tryDrillId: "elbow-up-band-pulls",
        },
      ],
      sequence: {
        ready: { source: "stride-width", max: 0.18, hysteresis: 0.03, holdMs: 500 },
        readyCue: "Feet together, side-on, chest to the phone.",
        restMs: 2000,
        defaultTempo: "slow",
        steps: [
          {
            // Owner: full reach-back comes at about the plant and is only brief, so it is part of this step, not held on its own.
            id: "plant",
            cue: "Plant and reach back",
            passThrough: true, // full reach-back is a split second: never pause on it
            reCue: "Step in and reach back.",
            detect: { source: "stride-width", min: 0.3, hysteresis: 0.05, holdMs: 150 },
            timeoutMs: 4000,
          },
          {
            id: "hips",
            cue: "Fire the hips",
            reCue: "Turn the hips. Disc stays back.",
            // From the side, side-on hips look wide and narrow as they open.
            detect: { source: "hip-width", transform: "rate", max: -0.08, hysteresis: 0.03, holdMs: 100 },
            timeoutMs: 4000,
          },
          {
            id: "pull-through",
            cue: "Pull through, elbow up",
            reCue: "Elbow leads. Pull through.",
            detect: { source: "hand-forward", min: -0.2, hysteresis: 0.05, holdMs: 0 },
            timeoutMs: 4000,
          },
          {
            id: "pocket",
            cue: "Hold the pocket",
            reCue: "Stop in the pocket",
            detect: { source: "hand-forward", min: -0.2, max: 0.22, hysteresis: 0.06, holdMs: 800 },
            timeoutMs: 4000,
            checks: ["elbow-ahead", "elbow-up-away"],
          },
        ],
      },
      nextDrillId: "pocket-elbow-up-reps",
    },
  },
];
