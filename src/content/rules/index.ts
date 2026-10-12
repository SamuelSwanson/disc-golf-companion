/**
 * Coaching rules as data. Rules refer to measurements, events and drills BY ID ONLY.
 *
 * ⚠ All thresholds below are PLACEHOLDER HEURISTICS picked by hand for the MVP. They are not
 * validated norms, not derived from research data, and will change once labelled clips exist.
 * The engine also says so to the user in a `limitations` line.
 *
 * Template placeholders: {value} = formatted value of the first trigger, {abs} = the same but
 * without a minus sign, {label} = the measurement label.
 */
import type { CoachingRule } from "../../core/coaching/ruleTypes";

const SIDE_HINT = "Posture, stride, reach-back and knee measures need a side view (camera at right angles to the throwing line).";
const SIDE_OR_REAR_HINT = "Plant-foot movement needs a side or rear view.";
const ROTATION_HINT = "Rotation and sequencing measures need a rear view (behind you, looking down the target line) or a front-oblique view.";
const DISTANCE_CAVEAT = "This video does not establish that this caused lower distance or accuracy.";
const ARM_ANGLE_HINT = "Upper-arm angles in the power pocket need a rear, front-oblique or side view.";
const ARM_ANGLE_SIDE_CAVEAT =
  "Filmed from the side, this angle opens toward or away from the camera, so the app sees only part of it — treat it as a rough hint. A rear-view clip shows it better.";

const FOOT_ANGLE_HINT = "Plant-foot direction needs a rear view (behind you, looking down the target line), a front-oblique view, or — roughly — a side view.";
const FOOT_SIDE_CAVEAT =
  "Filmed from the side, the app can only judge the foot's direction from how long the foot looks, so treat this as a rough hint — a clip from behind shows it better.";

export const COACHING_RULES: CoachingRule[] = [
  {
    id: "low-pose-detection",
    title: "The app lost track of you in part of the clip",
    claimType: "direct",
    requiredMeasurements: ["pose-detection-rate"],
    requiredEvents: [],
    styles: ["backhand", "forehand"],
    views: ["side", "rear", "front-oblique", "other"],
    viewHint: "",
    // Placeholder: below 80% of frames, many measurements become unreliable.
    triggers: [{ measurementId: "pose-detection-rate", below: 0.8, scale: 0.2 }],
    priority: 10,
    wording: {
      supported: "A person was detected in only {value} of frames, so some measurements may be missing or less reliable.",
      possible: "A person seems to have been detected in only about {value} of frames; some measurements may be unreliable.",
      insufficient: "Pose tracking looks patchy in this clip, but the detection figure itself is uncertain.",
    },
    drillIds: ["filming-setup"],
    why: "Better footage makes every other observation more trustworthy.",
    followUpCheck: "Re-film using the filming guide and check that the detected-frames figure goes up.",
    displayAsPercent: true,
  },
  {
    id: "plant-foot-slide",
    title: "Plant foot moved after landing",
    claimType: "direct",
    requiredMeasurements: ["plant-foot-drift"],
    requiredEvents: ["plant-foot-contact", "release"],
    styles: ["backhand", "forehand"],
    views: ["side", "rear"],
    viewHint: SIDE_OR_REAR_HINT,
    // Placeholder: > 0.05 body heights (~9 cm for a 1.8 m player) between plant and release.
    triggers: [{ measurementId: "plant-foot-drift", above: 0.05, scale: 0.05 }],
    priority: 8,
    wording: {
      supported: "Your plant foot moved about {value} between landing and release in this clip.",
      possible: "Your plant foot appears to have moved about {value} after landing, but tracking of the foot was not clear enough to be sure.",
      insufficient: "There may have been some plant-foot movement after landing, but the measurement is too uncertain to say.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["plant-and-freeze", "one-step-brace", "forehand-plant-and-turn"],
    why: "This drill practises landing the plant foot and keeping it still through the throw.",
    followUpCheck: "Film 5 throws from the same position; compare plant-foot drift with this clip.",
  },
  // Plant-foot direction. BACKHAND ONLY: a forehand plant is usually more open (toe nearer the
  // target), so these angles and thresholds don't carry over.
  {
    id: "plant-foot-open",
    title: "Plant foot turned toward the target",
    claimType: "technique",
    requiredMeasurements: ["plant-foot-angle-at-plant"],
    requiredEvents: ["plant-foot-contact"],
    styles: ["backhand"],
    views: ["rear", "front-oblique", "side"],
    viewHint: FOOT_ANGLE_HINT,
    // Placeholder: under 70° to the target line during the brace (90° = perpendicular; > 90° = toe
    // turned slightly away, which many players use for a firm brace).
    triggers: [{ measurementId: "plant-foot-angle-at-plant", below: 70, scale: 10 }],
    priority: 7,
    wording: {
      possible:
        "Your plant foot looks turned toward the target (about {value}). Many players brace better with the foot roughly perpendicular to the target line or the toe turned slightly away — that firm brace helps the hips drive the throw.",
      insufficient:
        "Your plant foot may have been turned toward the target, but the camera couldn't show the foot's direction clearly enough to say.",
    },
    caveat: DISTANCE_CAVEAT,
    viewCaveats: { side: FOOT_SIDE_CAVEAT },
    drillIds: ["closed-plant-step-throughs", "one-step-brace"],
    why: "Planting on a marked line across the target line makes the foot direction easy to feel and check.",
    followUpCheck: "Film 5 throws from behind (looking down the target line); compare the plant-foot angle with this clip.",
  },
  {
    id: "plant-foot-spins-open",
    title: "Plant foot turned toward the target before release",
    claimType: "technique",
    requiredMeasurements: ["plant-foot-rotation-after-plant"],
    requiredEvents: ["plant-foot-contact", "release"],
    styles: ["backhand"],
    views: ["rear"],
    viewHint: "Plant-foot turning is only checked from a rear view (behind you, looking down the target line).",
    // Placeholder: the toe turned more than 30° toward the target between plant and release.
    triggers: [{ measurementId: "plant-foot-rotation-after-plant", above: 30, scale: 15 }],
    priority: 5,
    wording: {
      possible:
        "Your plant foot seems to have turned about {value} toward the target between plant and release. A foot that stays put until the disc is gone may give the hips a firmer base to turn against.",
      insufficient: "Your plant foot may have turned on the ground before release, but the foot was not seen clearly enough to say.",
    },
    caveat: "A heel lifting off the ground can look like a turn from behind. " + DISTANCE_CAVEAT,
    drillIds: ["closed-plant-step-throughs", "plant-and-freeze"],
    why: "Planting across the line and freezing in the finish makes it easy to feel whether the foot spins.",
    followUpCheck: "Film 5 throws from behind; compare how much the plant foot turns between plant and release.",
  },
  {
    id: "head-drift-forward",
    title: "Head moved toward the target after plant",
    claimType: "direct",
    requiredMeasurements: ["head-drift"],
    requiredEvents: ["plant-foot-contact", "release"],
    styles: ["backhand", "forehand"],
    views: ["side"],
    viewHint: SIDE_HINT,
    // Placeholder: > 0.12 body heights of forward head travel between plant and release.
    triggers: [{ measurementId: "head-drift", above: 0.12, scale: 0.06 }],
    priority: 5,
    wording: {
      supported: "Your head travelled about {value} toward the target between plant and release.",
      possible: "Your head appears to have moved about {value} toward the target after plant; the tracking is not precise enough to be sure.",
      insufficient: "Your head may have moved toward the target after plant, but the measurement is too uncertain to say.",
    },
    caveat: "Some forward movement is normal; this clip alone doesn't show whether this amount is a problem for you.",
    drillIds: ["finish-and-hold", "hip-hinge-posture-holds"],
    why: "Holding a balanced finish helps you notice whether your weight keeps drifting forward.",
    followUpCheck: "Film 5 throws from the side; compare head movement toward the target with this clip.",
  },
  {
    id: "plant-knee-folding",
    title: "Plant knee kept bending after landing",
    claimType: "technique",
    requiredMeasurements: ["plant-knee-flex-change"],
    requiredEvents: ["plant-foot-contact", "release"],
    styles: ["backhand", "forehand"],
    views: ["side"],
    viewHint: SIDE_HINT,
    // Placeholder: more than 15° of extra knee bend between plant and release.
    triggers: [{ measurementId: "plant-knee-flex-change", below: -15, scale: 10 }],
    priority: 7,
    wording: {
      possible: "Your plant knee bent about {abs} more between plant and release. One possible reading is that the front leg is giving way rather than bracing.",
      insufficient: "The plant knee may have bent further after landing, but the knee angle measurement is too uncertain to interpret.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["one-step-brace", "plant-and-freeze", "forehand-plant-and-turn"],
    why: "This drill focuses on a plant leg that holds its bend instead of folding further.",
    followUpCheck: "Film 5 throws from the side; compare the plant-knee angle change with this clip.",
  },
  {
    id: "slow-brace",
    title: "Brace came late after plant",
    claimType: "technique",
    requiredMeasurements: ["interval-plant-to-brace"],
    requiredEvents: ["plant-foot-contact", "brace-established"],
    styles: ["backhand", "forehand"],
    views: ["side", "rear", "front-oblique", "other"],
    viewHint: "",
    // Placeholder: > 150 ms from plant contact to a stable brace.
    triggers: [{ measurementId: "interval-plant-to-brace", above: 150, scale: 50 }],
    priority: 6,
    wording: {
      possible: "About {value} passed between plant-foot contact and a stable brace. That may mean the plant leg is slow to firm up.",
      insufficient: "The time from plant to brace looked long, but the timing is too imprecise at this frame rate or event quality to interpret.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["one-step-brace", "plant-and-freeze"],
    why: "Short-approach throws let you practise firming up the plant leg quickly.",
    followUpCheck: "Film 5 throws in slow motion (120 fps or more); mark plant and brace and compare the interval.",
  },
  {
    id: "short-reach-back",
    title: "Reach-back looked short",
    claimType: "technique",
    requiredMeasurements: ["reach-back-wrist-distance"],
    requiredEvents: [],
    styles: ["backhand"],
    views: ["side"],
    viewHint: SIDE_HINT,
    // Placeholder: wrist less than 0.15 body heights behind the hips at full reach.
    triggers: [{ measurementId: "reach-back-wrist-distance", below: 0.15, scale: 0.1 }],
    priority: 5,
    wording: {
      possible: "At full reach-back your wrist was about {value} behind your hips. A fuller reach is one possible area to explore.",
      insufficient: "Your reach-back may have been short, but the wrist tracking is too uncertain to say.",
    },
    caveat: "Many players throw well with a shorter reach; " + DISTANCE_CAVEAT.toLowerCase(),
    drillIds: ["reach-back-line-check"],
    why: "This drill practises a straight, full reach along the target line at slow speed.",
    followUpCheck: "Film 5 throws from the side; compare reach-back distance with this clip.",
  },
  {
    // Owner's model: the reach-back is a split second — plant, full extension for a brief moment,
    // then it springs forward. Staying back longer can mean the arm is dragging.
    id: "reach-back-drag",
    title: "Arm stayed back at full reach-back",
    claimType: "technique",
    requiredMeasurements: ["reach-back-hold-time"],
    requiredEvents: ["plant-foot-contact"],
    styles: ["backhand"],
    views: ["side"],
    viewHint: SIDE_HINT,
    // Placeholder: near full reach-back for more than 120 ms (≈ 7 frames at 60 fps).
    triggers: [{ measurementId: "reach-back-hold-time", above: 120, scale: 40 }],
    priority: 6,
    wording: {
      possible:
        "Your arm stayed near full reach-back for about {value}. The throw is springy — reaching back for only a split second and letting it spring forward usually keeps the motion fluid and explosive; staying back longer can mean dragging the arm.",
      insufficient:
        "Your arm may have stayed near full reach-back for a while, but at this frame rate or tracking quality the timing is too uncertain to say.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["spring-back-rhythm"],
    why: "A spoken 'plant – reach – GO' count trains the arm to turn around at the back straight away.",
    followUpCheck: "Film 5 throws from the side at 120 fps or more; compare the reach-back hold time with this clip.",
  },
  {
    id: "large-torso-lean-at-release",
    title: "Large torso lean at release",
    claimType: "technique",
    requiredMeasurements: ["torso-lean-at-release"],
    requiredEvents: ["release"],
    styles: ["backhand", "forehand"],
    views: ["side"],
    viewHint: SIDE_HINT,
    // Placeholder: more than 35° from vertical at release.
    triggers: [{ measurementId: "torso-lean-at-release", above: 35, scale: 10 }],
    priority: 4,
    wording: {
      possible: "Your torso was about {value} from vertical at release. That may be more lean than you can control consistently.",
      insufficient: "Your torso lean at release may have been large, but the measurement is too uncertain to interpret.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["hip-hinge-posture-holds", "finish-and-hold"],
    why: "Posture holds help you find a hinge you can keep through the throw.",
    followUpCheck: "Film 5 throws from the side; compare torso lean at release with this clip.",
  },
  {
    id: "bent-elbow-at-release-backhand",
    title: "Throwing elbow quite bent at release",
    claimType: "technique",
    requiredMeasurements: ["elbow-angle-at-release"],
    requiredEvents: ["release"],
    styles: ["backhand"],
    views: ["side", "rear", "front-oblique"],
    viewHint: "Elbow angle needs a side, rear or front-oblique view.",
    // Placeholder: below 140° (180° = straight) as projected in the image.
    triggers: [{ measurementId: "elbow-angle-at-release", below: 140, scale: 15 }],
    priority: 6,
    wording: {
      possible: "Your throwing elbow measured about {value} at release (180° is straight, as seen by the camera). One possible reading is that the arm hadn't fully extended yet.",
      insufficient: "The elbow may have been bent at release, but the arm tracking near release is too uncertain to say.",
    },
    caveat: "2D angles depend on camera angle. " + DISTANCE_CAVEAT,
    drillIds: ["pocket-pause-throws", "towel-extension-snaps"],
    why: "This drill isolates the arm pulling through the pocket and extending toward the target.",
    followUpCheck: "Film 5 standstill throws from the same position; compare elbow angle at release with this clip.",
  },
  {
    id: "bent-elbow-at-release-forehand",
    title: "Throwing elbow very bent at forehand release",
    claimType: "technique",
    requiredMeasurements: ["elbow-angle-at-release"],
    requiredEvents: ["release"],
    styles: ["forehand"],
    views: ["side", "rear", "front-oblique"],
    viewHint: "Elbow angle needs a side, rear or front-oblique view.",
    // Placeholder: below 110° for forehand (forehands are released with a more bent arm).
    triggers: [{ measurementId: "elbow-angle-at-release", below: 110, scale: 15 }],
    priority: 6,
    wording: {
      possible: "Your elbow measured about {value} at forehand release. One possible reading is that the forearm hadn't whipped through yet.",
      insufficient: "The elbow may have been very bent at release, but the arm tracking is too uncertain to say.",
    },
    caveat: "2D angles depend on camera angle. " + DISTANCE_CAVEAT,
    drillIds: ["forehand-elbow-lead", "forehand-short-flicks"],
    why: "This drill practises the elbow leading and the forearm whipping through.",
    followUpCheck: "Film 5 forehands from the same front-oblique position; compare elbow angle at release.",
  },
  // Upper arm in the power pocket. BACKHAND ONLY for now: in a forehand the elbow leads close to
  // the side and the arm works in a different plane, so these angles and thresholds don't carry over.
  {
    id: "shoulder-collapse",
    title: "Arm may be lagging behind the chest (shoulder collapse)",
    claimType: "technique",
    requiredMeasurements: ["shoulder-arm-angle-power-pocket"],
    optionalMeasurements: ["min-shoulder-arm-angle-pull"],
    requiredEvents: [],
    styles: ["backhand"],
    views: ["rear", "front-oblique", "side"],
    viewHint: ARM_ANGLE_HINT,
    // Placeholders: upper arm vs chest line under 90° in the power pocket, or under 80° at any
    // point of the pull (pocket → release). Target ~90° or more.
    triggers: [
      { measurementId: "shoulder-arm-angle-power-pocket", below: 90, scale: 10 },
      { measurementId: "min-shoulder-arm-angle-pull", below: 80, scale: 10 },
    ],
    triggerMode: "any",
    priority: 6,
    wording: {
      possible:
        "In the power pocket the angle between your upper arm and your chest line (the line through both shoulders) measured about {value}, and its smallest during the pull was {value2}; the target is about 90° or more. One possible reading is that your throwing elbow fell back behind the chest line as your body turned. Keeping the elbow ahead of the chest line helps the arm stay sped up through the pull.",
      insufficient:
        "Your throwing arm may have lagged behind your chest in the power pocket, but this angle can't be seen clearly enough in this clip to say.",
    },
    caveat: "2D angles depend on camera angle. " + DISTANCE_CAVEAT,
    viewCaveats: { side: ARM_ANGLE_SIDE_CAVEAT },
    drillIds: ["elbow-ahead-pull-throughs", "pocket-pause-throws"],
    why: "Slow pulls with the elbow leading help you feel the arm staying ahead of the chest as the body turns.",
    followUpCheck: "Film 5 throws from behind (camera slightly above shoulder height if you can); compare the upper arm vs chest line angle in the power pocket.",
  },
  {
    id: "elbow-hugging",
    title: "Elbow may be tucked against the body",
    claimType: "technique",
    requiredMeasurements: ["arm-torso-angle-power-pocket"],
    optionalMeasurements: ["min-arm-torso-angle-pull"],
    requiredEvents: [],
    styles: ["backhand"],
    views: ["rear", "front-oblique", "side"],
    viewHint: ARM_ANGLE_HINT,
    // Placeholders: upper arm vs torso under 70° in the power pocket, or under 60° at any point of
    // the pull. Target around 90° (elbow up and away).
    triggers: [
      { measurementId: "arm-torso-angle-power-pocket", below: 70, scale: 10 },
      { measurementId: "min-arm-torso-angle-pull", below: 60, scale: 10 },
    ],
    triggerMode: "any",
    priority: 6,
    wording: {
      possible:
        "In the power pocket the angle between your upper arm and your torso measured about {value}, and its smallest during the pull was {value2}. One possible reading is that the elbow was hugging the body instead of staying up and away. Aim to keep the elbow up and away from the body, around 90°.",
      insufficient:
        "Your elbow may have been tucked in against your body in the power pocket, but this angle can't be seen clearly enough in this clip to say.",
    },
    caveat: "2D angles depend on camera angle. " + DISTANCE_CAVEAT,
    viewCaveats: { side: ARM_ANGLE_SIDE_CAVEAT },
    drillIds: ["elbow-up-band-pulls", "pocket-pause-throws"],
    why: "Slow band pulls let you rehearse the elbow staying up and away from your side through the pocket.",
    followUpCheck: "Film 5 throws from behind; compare the upper arm vs torso angle in the power pocket with this clip.",
  },
  {
    id: "torso-before-pelvis",
    title: "Shoulders may have started turning before the hips",
    claimType: "technique",
    requiredMeasurements: ["interval-pelvis-to-torso-start"],
    requiredEvents: ["pelvis-rotation-start", "torso-rotation-start"],
    styles: ["backhand", "forehand"],
    views: ["rear", "front-oblique"],
    viewHint: ROTATION_HINT,
    // Placeholder: torso start BEFORE pelvis start (negative interval).
    triggers: [{ measurementId: "interval-pelvis-to-torso-start", below: 0, scale: 30 }],
    priority: 6,
    wording: {
      possible: "The torso started rotating about {abs} before the pelvis in this clip. That may mean the shoulders are leading the hips.",
      insufficient: "The marked rotation order suggests the shoulders led, but the timing is too imprecise to interpret.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["hips-lead-rotations"],
    why: "Slow rotations help you feel the hips start the turn before the shoulders.",
    followUpCheck: "Film 5 throws from behind at 120 fps or more; mark pelvis and torso rotation starts and compare the order.",
  },
  {
    id: "arm-before-torso",
    title: "Arm may have accelerated before the torso turned",
    claimType: "technique",
    requiredMeasurements: ["interval-torso-to-arm"],
    requiredEvents: ["torso-rotation-start", "arm-acceleration"],
    styles: ["backhand", "forehand"],
    views: ["rear", "front-oblique"],
    viewHint: ROTATION_HINT,
    // Placeholder: arm acceleration BEFORE torso rotation start (negative interval).
    triggers: [{ measurementId: "interval-torso-to-arm", below: 0, scale: 30 }],
    priority: 6,
    wording: {
      possible: "The upper arm started accelerating about {abs} before the torso began to turn. That may mean the arm is starting the throw.",
      insufficient: "The marked events suggest the arm moved first, but the timing is too imprecise to interpret.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["hips-lead-rotations", "pocket-pause-throws"],
    why: "Practising the hips → shoulders → arm order at slow speed makes the sequence easier to feel.",
    followUpCheck: "Film 5 throws from behind in slow motion; mark torso and arm events and compare the order.",
  },
  {
    id: "short-final-stride",
    title: "Final stride looked short",
    claimType: "technique",
    requiredMeasurements: ["stride-length"],
    requiredEvents: ["plant-foot-contact"],
    styles: ["backhand"],
    views: ["side"],
    viewHint: SIDE_HINT,
    // Placeholder: final stride shorter than 0.3 body heights.
    triggers: [{ measurementId: "stride-length", below: 0.3, scale: 0.1 }],
    priority: 3,
    wording: {
      possible: "Your final stride measured about {value}. A short stride is one possible limit on how much you can use your legs.",
      insufficient: "Your final stride may have been short, but the foot tracking is too uncertain to say.",
    },
    caveat: "Standstill throws naturally have a short stride. " + DISTANCE_CAVEAT,
    drillIds: ["x-step-rhythm-walkthrough", "approach-speed-ramp"],
    why: "Walking through the X-step builds a repeatable final stride.",
    followUpCheck: "Film 5 approach throws from the side; compare stride length and how consistent it is.",
  },
];
