/**
 * Live Coach scripts for existing drills, keyed by drill id. Merged onto the drills in index.ts.
 * See docs/LIVE-COACH-AUTHORING.md. Every threshold is a placeholder unless it comes from IDEAL_RANGES.
 *
 * Arm, reach-back and finish drills (backhand). Owner's model: plant → hips fire ≈ full reach-back →
 * power pocket → release → follow-through. Full reach-back is a split second, not a held position.
 * Shoulder collapse = the chest line to upper-arm angle drops below ~90° in the pocket. Elbow hugging
 * = the upper arm is much less than ~90° from the torso.
 *
 * Thresholds marked IDEAL come from src/core/measurements/idealRanges.ts (pass = the target band,
 * warnMargin = the gap to the watch band). Everything marked PLACEHOLDER is hand-picked and must be
 * tuned from labelled clips.
 */
import { IDEAL_RANGES } from "../../core/measurements/idealRanges";
import type { Drill } from "../schema";
import { reachBackStep, type SequenceStep } from "./live-shared";

type LiveScript = NonNullable<Drill["live"]>;
type LiveCheck = LiveScript["checks"][number];
type LiveView = LiveScript["views"][number];

// ------------------------------------------------------------------------------------------------
// Thresholds taken from IDEAL_RANGES (the measure is the same angle / value as in Video Analysis)
// ------------------------------------------------------------------------------------------------
const SHOULDER_ARM = IDEAL_RANGES["shoulder-arm-angle"];
const ARM_TORSO = IDEAL_RANGES["arm-torso-angle"];
const ARM_TORSO_PULL_MIN = IDEAL_RANGES["arm-torso-pull-min"];
const ELBOW_AT_RELEASE = IDEAL_RANGES["elbow-at-release"];
const FINISH_SWAY = IDEAL_RANGES["follow-through-sway"];
const REACH_TO_HIPS = IDEAL_RANGES["reach-back-to-hips-fire"];

/** A band edge that must exist (IDEAL_RANGES types every edge as optional). */
function edge(v: number | undefined, what: string): number {
  if (v === undefined) throw new Error(`IDEAL_RANGES is missing ${what}`);
  return v;
}

/** Elbow ahead of the chest line in the pocket: ≥ 90° (owner), amber down to 80°. */
const ELBOW_AHEAD_PASS = { min: edge(SHOULDER_ARM.target.min, "shoulder-arm-angle target.min") };
const ELBOW_AHEAD_WARN = edge(SHOULDER_ARM.target.min, "shoulder-arm-angle target.min") - edge(SHOULDER_ARM.watch.min, "shoulder-arm-angle watch.min");
/** Smallest angle over a stretch of the pull: IDEAL uses the 80° fault edge for this noisier reading. */
const ELBOW_AHEAD_MIN_PASS = { min: edge(SHOULDER_ARM.watch.min, "shoulder-arm-angle watch.min") };
/** Elbow up and away: ≥ 80° (owner's ~90° with 2D allowance). The 120° top (shrugging) is a PLACEHOLDER. */
const ELBOW_UP_PASS = { min: edge(ARM_TORSO.target.min, "arm-torso-angle target.min"), max: 120 };
const ELBOW_UP_WARN = edge(ARM_TORSO.target.min, "arm-torso-angle target.min") - edge(ARM_TORSO.watch.min, "arm-torso-angle watch.min");

// ------------------------------------------------------------------------------------------------
// Shared text
// ------------------------------------------------------------------------------------------------
const SIDE_PLACEMENT_UPPER =
  "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about chest height. It only needs to see you from the head to the hips. Stand side-on to the target with your chest facing the phone.";

const ARM_ANGLES_LIMITS =
  "The pocket angles lie in a nearly flat, level plane that a chest-height camera sees at a slant. The side view keeps what matters (is the elbow ahead of or behind your chest line, and how far it is from your side) as long as your chest faces the phone. When your chest turns away, or the upper arm points at the camera, the coach says it can't see instead of guessing. From behind, the chest line points at the camera in the pocket, so the live coach doesn't use a rear camera for these angles (Video Analysis of filmed throws still prefers one).";

const UPPER_BODY_NOTE = "Only your head to hips needs to be in the picture, so you can stand closer and the arm looks bigger. All numbers are 2D estimates from one camera.";

// ------------------------------------------------------------------------------------------------
// Check builders shared by several drills
// ------------------------------------------------------------------------------------------------

/** Shoulder collapse check, judged as the median over the step it is attached to (a held pocket). */
function elbowAheadCheck(tryDrillId?: string): LiveCheck {
  return {
    id: "elbow-ahead",
    label: "Elbow ahead of chest line",
    measures:
      "Angle at the throwing shoulder between the line to the other shoulder and the upper arm; below about 90° the shoulder has collapsed (owner's definition, from IDEAL_RANGES). Side view only: the line between 'ahead of' and 'behind' the chest line survives the flat picture there, while from behind the chest line points at the camera.",
    measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "median" },
    pass: ELBOW_AHEAD_PASS,
    warnMargin: ELBOW_AHEAD_WARN,
    views: ["side"],
    cues: {
      belowMin: ["Elbow in front of your chest line", "Let the elbow lead", "Don't let the elbow fall back"],
      pass: ["Elbow ahead. Good.", "Nice pocket."],
      fixed: "That's it, elbow in front.",
      cantSee: "Turn your chest toward the phone so I can see the arm.",
    },
    ...(tryDrillId ? { tryDrillId } : {}),
  };
}

/** Elbow hugging check, median over the step it is attached to. */
function elbowUpCheck(tryDrillId?: string): LiveCheck {
  return {
    id: "elbow-up-away",
    label: "Elbow up and away",
    measures:
      "Angle at the throwing shoulder between the torso (shoulder to hip) and the upper arm; about 90° is up and away, well under 80° is hugging (IDEAL_RANGES). The 120° top for a shrugged shoulder is a placeholder. Side view: this angle faces the camera when your chest faces the phone.",
    measure: { kind: "value", source: "arm-torso-angle", aggregate: "median" },
    pass: ELBOW_UP_PASS,
    warnMargin: ELBOW_UP_WARN,
    views: ["side"],
    cues: {
      belowMin: ["Elbow up, away from your ribs", "Make room under the elbow", "Don't pin the elbow to your side"],
      aboveMax: ["Let the shoulder settle down", "Drop the shoulder away from your ear"],
      pass: ["Good space under the elbow.", "Elbow up. Nice."],
      fixed: "Better, the elbow is off your side.",
      cantSee: "I can't see your elbow well. Face the phone a bit more.",
    },
    ...(tryDrillId ? { tryDrillId } : {}),
  };
}

/** Elbow stays ahead after the pocket: the smallest angle over the step it is attached to. */
function elbowStaysAheadCheck(tryDrillId?: string): LiveCheck {
  return {
    id: "elbow-stays-ahead",
    label: "Elbow stays ahead through",
    measures:
      "Smallest angle between the chest line and the upper arm from the pocket onward, at the shoulder. A smallest-value reading is noisier, so it uses the 80° fault edge from IDEAL_RANGES instead of 90°. Side view only, and frames where your chest has turned away from the phone are skipped.",
    measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "min" },
    pass: ELBOW_AHEAD_MIN_PASS,
    warnMargin: 10,
    views: ["side"],
    cues: {
      belowMin: ["Keep the elbow in front as you turn", "Arm stays ahead of the chest", "Turn slower, let the arm keep up"],
      pass: ["Elbow stayed ahead.", "Good, arm kept up with the turn."],
      fixed: "Better, the elbow stayed ahead.",
      cantSee: "I lost your arm there. Keep the chest toward the phone longer.",
    },
    ...(tryDrillId ? { tryDrillId } : {}),
  };
}

/** Arm straightens out toward the target: largest elbow angle over the step it is attached to. */
function armExtendsCheck(tryDrillId?: string): LiveCheck {
  return {
    id: "arm-extends",
    label: "Arm extends toward the target",
    measures:
      "Largest shoulder–elbow–wrist angle as the arm goes out toward the target (180° is straight). Uses the IDEAL_RANGES release target (155°, amber to 140°), taken at its straightest instead of at the exact release. Side view: the arm straightens across the picture there.",
    measure: { kind: "value", source: { angle: ["throw-shoulder", "throw-elbow", "throw-wrist"] }, aggregate: "max" },
    pass: { min: edge(ELBOW_AT_RELEASE.target.min, "elbow-at-release target.min") },
    warnMargin: edge(ELBOW_AT_RELEASE.target.min, "elbow-at-release target.min") - edge(ELBOW_AT_RELEASE.watch.min, "elbow-at-release watch.min"),
    views: ["side"],
    cues: {
      belowMin: ["Let the arm go long toward the target", "Extend through, not just the wrist", "Reach out toward the target"],
      pass: ["Good extension.", "Arm went long. Nice."],
      fixed: "Better, the arm straightened out.",
      cantSee: "I can't see your forearm clearly. Keep the hand in the picture.",
    },
    ...(tryDrillId ? { tryDrillId } : {}),
  };
}

/** Owner: full reach-back is a split second. Times how long the hand stays at the back. */
function briefReachCheck(): LiveCheck {
  return {
    id: "brief-reach",
    label: "Reach-back is brief",
    measures:
      "How long, in milliseconds, the throwing hand stays at least 0.3 body heights behind your shoulders (PLACEHOLDER: under 350 ms). The owner's rule is that full reach-back is a split second; a long stay drags the arm. Side view: the reach runs across the picture.",
    measure: { kind: "held", source: "hand-forward", inRange: { max: -0.3 } },
    pass: { max: 350 },
    warnMargin: 150,
    views: ["side"],
    cues: {
      aboveMax: ["Don't wait at the back. Bounce off it.", "Reach and go, no pause", "Like a ball off a wall"],
      pass: ["Springy. Good.", "Nice bounce off the back."],
      fixed: "That's it, no wait at the back.",
      cantSee: "I couldn't time your reach on that one.",
    },
    tryDrillId: "towel-extension-snaps",
  };
}

/** The reach is still full when it is brief: the deepest the hand gets over the window (whole rep by default). */
function reachDepthCheck(tryDrillId = "reach-back-line-check"): LiveCheck {
  return {
    id: "reach-depth",
    label: "Reach still full",
    measures:
      "How far the throwing wrist gets behind the middle of your shoulders, in body heights (PLACEHOLDER: at least 0.35). Brief doesn't mean short. Side view: the reach runs across the picture.",
    measure: { kind: "value", source: "hand-forward", aggregate: "min" },
    pass: { max: -0.35 },
    warnMargin: 0.07,
    views: ["side"],
    cues: {
      aboveMax: ["Keep the reach full, just quick", "Full reach, then go", "Don't cut the reach short"],
      pass: ["Full and quick. Nice."],
      fixed: "Better, full reach and still quick.",
      cantSee: "I can't see your hand at the back.",
    },
    tryDrillId,
  };
}

/** A long (straight) arm at the back; judged over the window the caller gives (the reach only). */
function armLongCheck(window?: LiveCheck["window"]): LiveCheck {
  return {
    id: "arm-long",
    label: "Arm long at the back",
    measures:
      "Largest shoulder–elbow–wrist angle while you reach back (180° is straight; PLACEHOLDER: at least 150°). A bent elbow shortens the reach. Side view: the arm points back along the target line, across the picture.",
    measure: { kind: "value", source: { angle: ["throw-shoulder", "throw-elbow", "throw-wrist"] }, aggregate: "max" },
    ...(window ? { window } : {}),
    pass: { min: 150 },
    warnMargin: 10,
    views: ["side"],
    cues: {
      belowMin: ["Straighten the arm at the back", "Long arm, don't bend the elbow", "Reach with a long arm"],
      pass: ["Long arm. Good."],
      fixed: "Better, the arm is long.",
      cantSee: "I can't see your elbow at the back.",
    },
  };
}

// ------------------------------------------------------------------------------------------------
// Sequence detectors (hand-forward: −0.45 reached back, 0 by the chest, + out toward the target)
// ------------------------------------------------------------------------------------------------
const POCKET_BAND = { source: "hand-forward" as const, min: -0.2, max: 0.22, hysteresis: 0.06 };

/** "Go": spring forward straight from the reach-back (the hand passes the chest). */
const GO_STEP: SequenceStep = {
  id: "go",
  cue: "Go",
  reCue: "Spring forward",
  detect: { source: "hand-forward", min: 0.05, hysteresis: 0.05, holdMs: 0 },
  timeoutMs: 3000,
};

/** Upper-body side view used by every coached arm drill here. */
function sideUpperView(repTarget: number, instructions: string, extra?: Partial<LiveView>): LiveView {
  return {
    view: "side",
    framing: "upper-body",
    requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
    repTarget,
    placement: SIDE_PLACEMENT_UPPER,
    instructions,
    needsTarget: true,
    ...extra,
  };
}

// ------------------------------------------------------------------------------------------------
// Scripts
// ------------------------------------------------------------------------------------------------

export const LIVE_SCRIPTS_ARM: Record<string, LiveScript> = {
  // ---------------------------------------------------------------- REACH-BACK LINE CHECK
  "reach-back-line-check": {
    repType: "sequence",
    intro:
      "Reach-back check. I'll call reach back, you stop for a second so I can check it, then pull through slowly. In a real throw the reach is only a split second.",
    safety: "Dry reps, no throwing. Move slowly and don't force the shoulder.",
    limits:
      "From the side the camera sees how far the hand gets behind your shoulders, whether the arm is long or bent, and roughly how much the shoulders turn (they look narrower as your chest turns away from the phone; this depends on your build, so the number is rough). It can't see whether the disc stays above the line or swings out wide, because that movement is toward or away from the camera. Check the line with the drill's filmed rear clip. The one-second stop at the back is only for checking: at game speed the coach doesn't wait. " +
      UPPER_BODY_NOTE,
    views: [
      sideUpperView(
        10,
        "Stand side-on in your plant position, chest to the phone. When I say reach back, reach slowly and stop for a second at full reach. When I say pull through, come forward slowly.",
      ),
    ],
    checks: [
      {
        id: "reach-depth",
        label: "Full reach-back",
        measures:
          "How far the throwing wrist gets behind the middle of your shoulders along the target line, in body heights (PLACEHOLDER: at least 0.35). IDEAL_RANGES measures depth from the hips instead, so its number isn't reused. Side view: the reach runs across the picture.",
        measure: { kind: "value", source: "hand-forward", aggregate: "min" },
        pass: { max: -0.35 },
        warnMargin: 0.07,
        views: ["side"],
        cues: {
          aboveMax: ["Reach a little further back", "Let the arm go long behind you", "Full reach, then stop"],
          pass: ["Full reach. Good.", "Nice long reach."],
          fixed: "Better, that's a full reach.",
          cantSee: "I can't see your hand at the back. Stay in the picture.",
        },
        tryDrillId: "spring-back-rhythm",
      },
      armLongCheck(),
      {
        id: "shoulders-turn",
        label: "Shoulders turn with the arm",
        measures:
          "Narrowest the shoulder line looks during the reach, in body heights (PLACEHOLDER: 0.18 or less). From the side your shoulders look narrower as your chest turns away from the phone, so arm-only reaches with square shoulders stay wide. Rough: it depends on your build.",
        measure: { kind: "value", source: "shoulder-width", aggregate: "min" },
        pass: { max: 0.18 },
        warnMargin: 0.03,
        views: ["side"],
        cues: {
          aboveMax: ["Let the shoulders turn with the arm", "Turn your back a little toward the target", "Not just the arm, turn the shoulders"],
          pass: ["Good shoulder turn."],
          fixed: "Better, the shoulders turned.",
          cantSee: "I can't see both shoulders clearly.",
        },
        tryDrillId: "hips-lead-rotations",
      },
    ],
    sequence: {
      readyCue: "Stand still, side-on, chest to the phone.",
      restMs: 1500,
      defaultTempo: "slow",
      steps: [
        {
          id: "reach-back",
          cue: "Reach back slowly",
          reCue: "Reach a bit further back",
          // 1 s stop is part of this check-drill only (ignored at game speed).
          detect: { source: "hand-forward", max: -0.3, hysteresis: 0.06, holdMs: 1000 },
          timeoutMs: 5000,
          checks: ["reach-depth", "arm-long", "shoulders-turn"],
        },
        {
          id: "pull-through",
          cue: "Pull through slowly",
          reCue: "Now come forward",
          detect: { source: "hand-forward", min: -0.1, hysteresis: 0.05, holdMs: 0 },
          timeoutMs: 5000,
        },
      ],
    },
    nextDrillId: "spring-back-rhythm",
  },

  // ---------------------------------------------------------------- SPRING-BACK RHYTHM
  "spring-back-rhythm": {
    repType: "sequence",
    intro:
      "Spring-back rhythm. Plant, reach, go: bounce off the back with no wait. I'll call reach and go, and time how long your hand stays back.",
    safety: "Dry reps at half speed, or easy throws into a net. Keep the phone out of the disc's line.",
    limits:
      "The side view times how long your hand stays near full reach-back and how deep the reach is. The time limit is a placeholder: Video Analysis times the hand within 5% of its own deepest point (under about 80 ms), which needs 120 fps; the live coach can only time a fixed zone at the phone's frame rate, so it uses a looser number. The hips-fire timing from the side is a rough estimate and is skipped when the frame rate is too low. The plant isn't checked here because your feet aren't in the picture. " +
      UPPER_BODY_NOTE,
    views: [
      sideUpperView(
        10,
        "Stand one step behind your plant, chest to the phone. Step into the plant as I say reach back. Don't wait for my go: spring forward as soon as you reach full extension.",
      ),
    ],
    checks: [
      briefReachCheck(),
      reachDepthCheck(),
      {
        id: "hips-with-reach",
        label: "Hips fire with the reach",
        measures:
          "Time from full reach-back to the hips starting to turn, in ms (IDEAL_RANGES: about −50 to +30, hips at about the same moment). From the side the hip turn is only a rough estimate (the hip line narrows as it opens), so this check comes last and is skipped when unsure.",
        measure: { kind: "gap", from: "reach-back", to: "hip-turn-start" },
        pass: { min: edge(REACH_TO_HIPS.target.min, "reach-back-to-hips-fire target.min"), max: edge(REACH_TO_HIPS.target.max, "reach-back-to-hips-fire target.max") },
        warnMargin: Math.min(edge(REACH_TO_HIPS.target.min, "reach-back-to-hips-fire target.min") - edge(REACH_TO_HIPS.watch.min, "reach-back-to-hips-fire watch.min"), edge(REACH_TO_HIPS.watch.max, "reach-back-to-hips-fire watch.max") - edge(REACH_TO_HIPS.target.max, "reach-back-to-hips-fire target.max")),
        views: ["side"],
        cues: {
          belowMin: ["Hips went early. Reach, then turn.", "Let the reach and hips go together"],
          aboveMax: ["Fire the hips as the arm gets back", "Hips go with the reach, not after"],
          pass: ["Hips and reach together. Good."],
          fixed: "Better timing with the hips.",
          cantSee: "I couldn't time your hips on that one.",
        },
        tryDrillId: "hips-lead-rotations",
      },
    ],
    sequence: {
      readyCue: "Stand one step back, chest to the phone.",
      restMs: 1500,
      defaultTempo: "medium",
      steps: [
        {
          id: "reach",
          cue: "Reach back",
          passThrough: true, // full reach-back is a split second: never pause on it
          reCue: "Full reach back",
          // No hold: the reach-back is a split second.
          detect: { source: "hand-forward", max: -0.3, hysteresis: 0.06, holdMs: 0 },
          timeoutMs: 4000,
          checks: ["reach-depth"],
        },
        GO_STEP,
      ],
    },
    nextDrillId: "towel-extension-snaps",
  },

  // ---------------------------------------------------------------- POCKET-PAUSE THROWS
  "pocket-pause-throws": {
    repType: "sequence",
    intro:
      "Pocket pause. Reach back, pull into the pocket and pause with the elbow leading, then extend and release. I'll check the pocket and the extension.",
    safety: "Throw only into a net, or do dry reps. The phone stays beside you, never toward the net.",
    limits:
      ARM_ANGLES_LIMITS +
      " The extension is the straightest the elbow gets on the way out; a blurred wrist can hide it. The camera can't see the disc, its spin or its flight. " +
      UPPER_BODY_NOTE,
    views: [
      sideUpperView(
        8,
        "Stand in your plant position, side-on to the net, chest to the phone. Reach back, pull into the pocket and pause there until I say extend. Then throw easy, or go through the motion if dry.",
      ),
    ],
    checks: [
      elbowAheadCheck("elbow-ahead-pull-throughs"),
      elbowUpCheck("elbow-up-band-pulls"),
      armExtendsCheck("towel-extension-snaps"),
    ],
    sequence: {
      readyCue: "Stand still, side-on, chest to the phone.",
      restMs: 2500,
      defaultTempo: "slow",
      steps: [
        reachBackStep(),
        {
          id: "pocket",
          cue: "Pull to the pocket",
          reCue: "Stop by your chest, elbow first",
          detect: { ...POCKET_BAND, holdMs: 700 },
          timeoutMs: 4000,
          checks: ["elbow-ahead", "elbow-up-away"],
        },
        {
          id: "extend",
          cue: "Extend and release",
          reCue: "Now extend",
          detect: { source: "hand-forward", min: 0.35, hysteresis: 0.05, holdMs: 0 },
          timeoutMs: 4000,
          checks: ["arm-extends"],
        },
      ],
    },
    nextDrillId: "towel-extension-snaps",
  },

  // ---------------------------------------------------------------- TOWEL EXTENSION SNAPS
  "towel-extension-snaps": {
    repType: "sequence",
    intro:
      "Towel snaps. Reach back, pull through the pocket with the elbow in front, then let the arm go long so the towel cracks out toward the target. Low effort, good timing.",
    safety: "Fast arm: clear about 2 metres all round, nobody close, phone well outside the towel's reach.",
    limits:
      "The side view sees the elbow ahead of your chest line through the pull and how straight the arm gets on the way out. It can't hear the crack or see the towel, and a fast hand can blur, so at game speed some reps are skipped. The elbow check skips frames where your chest has turned away from the phone. " +
      UPPER_BODY_NOTE,
    views: [
      sideUpperView(
        10,
        "Hold the towel like a disc, side-on, chest to the phone, with clear space around you. Reach back, pull through the pocket, then snap the arm out toward the target. Keep moving; you don't need to wait for my calls.",
        {
          placement:
            "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away and well outside the towel's reach, at about chest height. It only needs to see you from the head to the hips. Chest to the phone.",
        },
      ),
    ],
    checks: [elbowStaysAheadCheck("elbow-ahead-pull-throughs"), armExtendsCheck()],
    sequence: {
      readyCue: "Stand still, side-on, chest to the phone.",
      restMs: 1500,
      defaultTempo: "medium",
      steps: [
        reachBackStep(),
        {
          id: "pocket",
          cue: "Through the pocket",
          reCue: "Pull in by your chest",
          detect: { ...POCKET_BAND, holdMs: 0 },
          timeoutMs: 3000,
        },
        {
          id: "snap",
          cue: "Snap it out",
          reCue: "Let the arm go long",
          detect: { source: "hand-forward", min: 0.35, hysteresis: 0.05, holdMs: 0 },
          timeoutMs: 3000,
          checks: ["elbow-stays-ahead", "arm-extends"],
        },
      ],
    },
    nextDrillId: "pocket-pause-throws",
  },

  // ---------------------------------------------------------------- ELBOW-UP BAND PULLS
  "elbow-up-band-pulls": {
    repType: "workout-rep",
    intro:
      "Elbow-up band pulls. Slow pull into the pocket, pause a second with the elbow up and away, then back slowly. I'll count and give one tip after a rep when it helps.",
    safety: "Light band, checked anchor, face out of the band's line. Never let it snap back.",
    limits:
      ARM_ANGLES_LIMITS +
      " A rep counts when your hand comes into the pocket zone by your chest and then leaves it again. The band itself isn't tracked. " +
      UPPER_BODY_NOTE,
    views: [
      {
        view: "side",
        framing: "upper-body",
        requiredLandmarks: ["throw-shoulder", "throw-elbow", "throw-wrist"],
        repTarget: 8,
        placement:
          "Anchor the band behind you along your target line. Put the phone to the side, at right angles to the line and clear of the band, 3 to 5 metres away, at chest height. Head to hips in the picture, chest to the phone.",
        instructions:
          "Start at reach-back with light tension. Pull slowly into the pocket, about four seconds, pause a second with the elbow up and away, then return slowly. I'll count each rep.",
        rep: { signal: "hand-forward", armBelow: -0.3, activeMin: -0.2, activeMax: 0.22, exitMargin: 0.06, minActiveMs: 400 },
        needsTarget: true,
      },
    ],
    checks: [
      { ...elbowUpCheck(), measures: elbowUpCheck().measures + " Judged over the time your hand is in the pocket zone." },
      {
        id: "elbow-never-drops",
        label: "Elbow doesn't drop in",
        measures:
          "Smallest torso to upper-arm angle while your hand is in the pocket zone (IDEAL_RANGES: 70° or more, amber to 60°). Catches the elbow sinking toward the hip as the band gets tighter. Side view, chest to the phone.",
        measure: { kind: "value", source: "arm-torso-angle", aggregate: "min" },
        window: { from: "rep-start", to: "rep-end" },
        pass: { min: edge(ARM_TORSO_PULL_MIN.target.min, "arm-torso-pull-min target.min") },
        warnMargin: edge(ARM_TORSO_PULL_MIN.target.min, "arm-torso-pull-min target.min") - edge(ARM_TORSO_PULL_MIN.watch.min, "arm-torso-pull-min watch.min"),
        views: ["side"],
        cues: {
          belowMin: ["Don't let the band pull the elbow down", "Elbow stays up as the band tightens", "Lighter band if the elbow sinks"],
          pass: ["Elbow stayed up all the way."],
          fixed: "Better, the elbow stayed up.",
          cantSee: "I lost your elbow. Face the phone a bit more.",
        },
      },
      { ...elbowAheadCheck(), measures: elbowAheadCheck().measures + " Judged over the time your hand is in the pocket zone." },
      {
        id: "pocket-pause",
        label: "One-second pause",
        measures:
          "How long, in milliseconds, your hand stays in the pocket zone by your chest (PLACEHOLDER: at least 900 ms for the one-second pause). A short time usually means the band is too strong or the rep was rushed. Side view.",
        measure: { kind: "held", source: "hand-forward", inRange: { min: -0.2, max: 0.22 } },
        pass: { min: 900 },
        warnMargin: 300,
        views: ["side"],
        cues: {
          belowMin: ["Pause a full second in the pocket", "Slower. Hold the pocket a moment."],
          pass: ["Good pause."],
          fixed: "Better, a proper pause.",
          cantSee: "I couldn't time the pause on that one.",
        },
      },
    ],
    nextDrillId: "elbow-ahead-pull-throughs",
  },

  // ---------------------------------------------------------------- ELBOW-AHEAD PULL-THROUGHS
  "elbow-ahead-pull-throughs": {
    repType: "sequence",
    intro:
      "Elbow-ahead pull-throughs. Quarter speed. I'll call each step: reach back, pull with the elbow leading, stop in the pocket, then finish slowly.",
    safety: "Soft foam only. Slow dry reps while a partner is close. Keep the phone out of the disc's line.",
    limits:
      ARM_ANGLES_LIMITS +
      " The foam or partner must not block the phone's view of your arm. The coach can't feel the foam touch; it judges the angles. " +
      UPPER_BODY_NOTE,
    views: [
      sideUpperView(
        8,
        "Plant position, chest to the phone, foam just behind your elbow path and out of the phone's view. Follow my calls at quarter speed. Stop in the pocket until I say finish.",
      ),
    ],
    checks: [elbowAheadCheck(), elbowStaysAheadCheck(), elbowUpCheck("elbow-up-band-pulls")],
    sequence: {
      readyCue: "Stand still, side-on, chest to the phone.",
      restMs: 2000,
      defaultTempo: "slow",
      steps: [
        reachBackStep(5000),
        {
          id: "pull",
          cue: "Pull, elbow leads",
          reCue: "Elbow first, slowly",
          detect: { source: "hand-forward", min: -0.2, hysteresis: 0.05, holdMs: 0 },
          timeoutMs: 5000,
        },
        {
          id: "pocket",
          cue: "Stop in the pocket",
          reCue: "Stop by your chest",
          detect: { ...POCKET_BAND, holdMs: 1000 },
          timeoutMs: 5000,
          checks: ["elbow-ahead", "elbow-up-away"],
        },
        {
          id: "finish",
          cue: "Finish slowly",
          reCue: "Now finish the motion",
          detect: { source: "hand-forward", min: 0.35, hysteresis: 0.05, holdMs: 0 },
          timeoutMs: 5000,
          checks: ["elbow-stays-ahead"],
        },
      ],
    },
    nextDrillId: "pocket-elbow-up-reps",
  },

  // ---------------------------------------------------------------- FINISH-AND-HOLD
  "finish-and-hold": {
    repType: "hold",
    intro: "Finish and hold. Throw easy, then freeze in your finish for three seconds. I'll count the hold and check how still you are.",
    safety: "Throw only into a net, or do dry reps. The phone stays beside or behind you, never toward the net.",
    limits:
      "The side view sees you tipping forward toward the target or back; the rear view sees you swaying sideways or spinning off. The hold starts once your hips (side view) or shoulders (rear view) have turned to face the target; a finish that turns much further may not be recognised from the side. Your feet aren't in the picture, so a step or hop is only seen as head and body movement. All numbers are 2D estimates from one camera.",
    views: [
      {
        view: "side",
        framing: "upper-body",
        repTarget: 5,
        placement:
          "Put the phone to the side of your throwing line, at right angles to it, 3 to 5 metres away, at about chest height. Head to hips in the picture. Start with your chest to the phone.",
        instructions:
          "Start side-on, chest to the phone. Throw easy into the net, or swing dry, and freeze in your finish for three seconds. I'll say when the hold counts.",
        // Hips look wide while side-on to the phone and narrow once they face the target. PLACEHOLDER numbers.
        rep: { signal: "hip-width", armAbove: 0.14, activeMax: 0.08, exitMargin: 0.03, minActiveMs: 0, holdMs: 3000 },
        needsTarget: false,
      },
      {
        view: "rear",
        framing: "upper-body",
        repTarget: 5,
        placement:
          "Put the phone behind you on your target line, looking toward the target, 4 to 6 metres back, at about chest height. Head to hips in the picture.",
        instructions:
          "Start side-on to the target. Throw easy into the net, or swing dry, and freeze facing the target for three seconds. I'll say when the hold counts.",
        // Shoulders look narrow side-on from behind and wide once they face the target. PLACEHOLDER numbers.
        rep: { signal: "shoulder-width", armBelow: 0.11, activeMin: 0.16, exitMargin: 0.03, minActiveMs: 0, holdMs: 3000 },
        needsTarget: false,
      },
    ],
    checks: [
      {
        id: "head-still-side",
        label: "Still finish (forward and back)",
        measures:
          "How much your head moves toward or away from the target during the hold, in body heights (IDEAL_RANGES balanced finish: under 0.05, amber to 0.1). Side view: tipping toward the target runs across the picture.",
        measure: { kind: "sway", point: "head", axis: "x" },
        pass: { max: edge(FINISH_SWAY.target.max, "follow-through-sway target.max") },
        warnMargin: edge(FINISH_SWAY.watch.max, "follow-through-sway watch.max") - edge(FINISH_SWAY.target.max, "follow-through-sway target.max"),
        views: ["side"],
        cues: {
          aboveMax: ["Ease off a little so you can hold it", "Don't tip toward the target", "Settle over the front leg"],
          pass: ["Solid finish.", "Balanced. Nice."],
          fixed: "Better, that's a finish you can hold.",
          cantSee: "I can't see your head clearly.",
        },
        tryDrillId: "hip-hinge-posture-holds",
      },
      {
        id: "chest-over-plant",
        label: "Chest stacked in the finish",
        measures:
          "How far the hips-to-shoulders line leans from vertical while you hold (PLACEHOLDER: 35° or less). A big lean usually means falling toward the target. Side view only.",
        measure: { kind: "value", source: "trunk-lean", aggregate: "median" },
        pass: { max: 35 },
        warnMargin: 8,
        views: ["side"],
        cues: {
          aboveMax: ["Chest up over the front leg", "Stand taller in the finish"],
          pass: ["Nice tall finish."],
          fixed: "Better, chest over the front leg.",
          cantSee: "I can't see your back clearly from here.",
        },
      },
      {
        id: "body-still-rear",
        label: "Still finish (side to side)",
        measures:
          "How much your shoulders move sideways during the hold, in body heights (PLACEHOLDER using the same 0.05 as the head figure, because the head may face away from a rear camera). Rear view: sideways sway runs across the picture.",
        measure: { kind: "sway", point: "shoulder-mid", axis: "x" },
        pass: { max: 0.05 },
        warnMargin: 0.05,
        views: ["rear"],
        cues: {
          aboveMax: ["Don't spin off. Freeze.", "Lower the effort until you can hold it", "Stay stacked over the plant"],
          pass: ["Steady finish.", "Good balance."],
          fixed: "Better, nice and steady.",
          cantSee: "I can't see your shoulders clearly.",
        },
      },
    ],
    nextDrillId: "hip-hinge-posture-holds",
  },

  // ---------------------------------------------------------------- HIP-HINGE POSTURE HOLDS
  "hip-hinge-posture-holds": {
    repType: "hold",
    intro: "Hip-hinge holds. Hinge a little from the hips, soft knees, and hold for five seconds while you make a slow small reach and pull. I'll check the posture.",
    safety: "Keep the back long. Stop if your lower back aches.",
    limits:
      "From the side the camera sees how far your trunk leans forward, whether it changes during the hold, the knee bend, and your head moving. It can't tell a hip hinge from a rounded lower back, because both lean the shoulders forward; check that in a mirror. The whole body is in the picture because the knees matter here. All numbers are 2D estimates.",
    views: [
      {
        view: "side",
        framing: "full-body",
        requiredLandmarks: ["throw-shoulder", "throw-hip"],
        repTarget: 10,
        placement:
          "Put the phone to your side, at right angles to your throwing line, 3 to 6 metres away, at about hip height, so your whole body is in the picture. Chest to the phone.",
        instructions:
          "Stand tall, then hinge forward a little from the hips with soft knees. Hold that posture for five seconds while you reach back and pull through slowly. Stand up between holds.",
        // Trunk lean from vertical: upright to arm, a slight forward hinge is the hold. PLACEHOLDER numbers.
        rep: { signal: "trunk-lean", armBelow: 6, activeMin: 10, activeMax: 40, exitMargin: 4, minActiveMs: 0, holdMs: 5000 },
        needsTarget: false,
      },
    ],
    checks: [
      {
        id: "hinge-amount",
        label: "Slight forward hinge",
        measures:
          "How far the hips-to-shoulders line leans from vertical during the hold (PLACEHOLDER: 12° to 35°). IDEAL_RANGES' torso lean at plant is a signed reading at one moment of a throw, not this hold, so it isn't reused. Side view only.",
        measure: { kind: "value", source: "trunk-lean", aggregate: "median" },
        pass: { min: 12, max: 35 },
        warnMargin: 5,
        views: ["side"],
        cues: {
          belowMin: ["Hinge a little more from the hips", "Hips back, chest slightly forward"],
          aboveMax: ["A bit less lean", "Too far over. Come up a little."],
          pass: ["Good posture.", "Nice hinge."],
          fixed: "That's the posture.",
          cantSee: "Turn side-on so I can see your back.",
        },
      },
      {
        id: "hinge-steady",
        label: "Chest angle stays the same",
        measures:
          "How much the trunk lean changes during the hold, in degrees (PLACEHOLDER: 8° or less). Catches popping up as the arm comes through. Side view only.",
        measure: { kind: "value", source: "trunk-lean", aggregate: "range" },
        window: { from: "rep-start", to: "rep-end" },
        pass: { max: 8 },
        warnMargin: 4,
        views: ["side"],
        cues: {
          aboveMax: ["Keep the same chest angle as the arm moves", "Don't pop up on the pull"],
          pass: ["Steady posture."],
          fixed: "Better, the posture held.",
          cantSee: "I couldn't follow your back on that one.",
        },
      },
      {
        id: "soft-knees",
        label: "Knees softly bent",
        measures: "Mean knee angle during the hold (180° is straight; PLACEHOLDER: 140° to 172°). Side view: the knee bends across the picture.",
        measure: { kind: "value", source: "knee-angle", aggregate: "median" },
        pass: { min: 140, max: 172 },
        warnMargin: 6,
        views: ["side"],
        cues: {
          belowMin: ["Not so deep. Just soft knees.", "Stand up a little"],
          aboveMax: ["Soften the knees a little", "Don't lock the knees"],
          pass: ["Good knees."],
          fixed: "Better, soft knees.",
          cantSee: "I can't see your legs clearly. Keep your feet in the picture.",
        },
      },
      {
        id: "head-steady",
        label: "Head height steady",
        measures:
          "How much your head moves during the hold, any direction, in body heights (PLACEHOLDER: under 0.05). Side view: up-down and toward-the-target movement both cross the picture.",
        measure: { kind: "sway", point: "head", axis: "both" },
        pass: { max: 0.05 },
        warnMargin: 0.03,
        views: ["side"],
        cues: {
          aboveMax: ["Keep your head at the same height", "Quiet head while the arm moves"],
          pass: ["Steady head."],
          fixed: "Better, quiet head.",
          cantSee: "I can't see your head clearly.",
        },
      },
    ],
    nextDrillId: "finish-and-hold",
  },

  // ---------------------------------------------------------------- STANDSTILL REACH-AND-GO (progression, #42)
  "standstill-reach-and-go": {
    repType: "sequence",
    intro: "Standstill reach and go. Feet set. Full reach back, then spring straight forward. I'll call reach and go, but don't wait for my go.",
    safety: "Dry reps at half speed, or easy throws into a net. Keep the phone out of the disc's line.",
    limits:
      "The side view times how long your hand stays near full reach-back, how deep the reach is and how straight the arm is at the back. The time limit is a placeholder: Video Analysis times the reach-back more precisely at 120 fps; the live coach uses the phone's frame rate, so it uses a looser number. The feet aren't in the picture, so the coach trusts you to keep them set. " +
      UPPER_BODY_NOTE,
    views: [
      sideUpperView(
        10,
        "Stand in your throwing stance, feet set, chest to the phone. When I say reach back, reach to full extension and spring forward straight away; don't wait for my go. Easy throws into a net, or dry.",
      ),
    ],
    checks: [briefReachCheck(), reachDepthCheck(), armLongCheck({ from: "step:reach-back", to: "step:go" })],
    sequence: {
      readyCue: "Stand in your stance, chest to the phone.",
      restMs: 1500,
      defaultTempo: "medium",
      steps: [reachBackStep(), GO_STEP],
    },
    nextDrillId: "spring-back-rhythm",
  },

  // ---------------------------------------------------------------- SHORT X-STEP TO THE POCKET (progression, #42)
  "x-step-to-pocket": {
    repType: "sequence",
    intro:
      "Short x-step to the pocket. Walk your cross step and plant, reach back as you land, then pull through elbow first and hold the pocket. Walking pace.",
    safety: "Dry reps only, at walking pace. Keep the phone and stand well off your path.",
    limits:
      ARM_ANGLES_LIMITS +
      " Only your last two steps fit in a head-to-hips picture, so start close to your plant spot. The feet aren't in the picture, so the coach doesn't judge the steps or the plant here (X-Step Rhythm Walk-Through does that). " +
      UPPER_BODY_NOTE,
    views: [
      sideUpperView(
        8,
        "Start two steps behind your plant spot, still in the picture, chest to the phone. When I call, walk the cross step and plant, reach back as the plant lands, pull through elbow first, and hold the pocket until you hear the feedback. Walk back and go again.",
        {
          placement:
            "Put the phone level with your plant spot, at right angles to your throwing line, on the side your chest faces when you're side-on, 4 to 5 metres away, at about chest height. Turn the phone sideways. It needs to see you from the head to the hips for your last two steps.",
        },
      ),
    ],
    checks: [elbowAheadCheck("pocket-elbow-up-reps"), elbowUpCheck("elbow-up-band-pulls"), reachDepthCheck("spring-back-rhythm")],
    sequence: {
      readyCue: "Two steps behind your plant spot, chest to the phone.",
      restMs: 2500,
      defaultTempo: "slow",
      steps: [
        { ...reachBackStep(6000), cue: "Cross, plant, reach back", reCue: "Step in and reach back" },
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
          detect: { ...POCKET_BAND, holdMs: 600 },
          timeoutMs: 4000,
          checks: ["elbow-ahead", "elbow-up-away"],
        },
      ],
    },
    nextDrillId: "x-step-plant-then-hips",
  },
};
