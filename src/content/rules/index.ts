/**
 * Coaching rules as data. Rules refer to measurements, events and drills BY ID ONLY.
 *
 * ⚠ All thresholds are PLACEHOLDER HEURISTICS picked by hand for the MVP. They are not validated
 * norms, not derived from research data, and will change once labelled clips exist. The engine also
 * says so to the user in a `limitations` line.
 *
 * NO NUMBERS HERE: every threshold comes from the ideal-positions table
 * (src/core/measurements/idealRanges.ts) through `t(rangeKey, measurementId, fireWhen)` (idealTrigger),
 * where fireWhen is "fault" (outside the watch band — the usual choice) or "leaves-target" (outside
 * the target band — used where the owner's own definition is the target edge). A test checks this.
 *
 * WINDOW VARIANTS: rules whose single-frame value is read at an event that is often only estimated
 * (power pocket, hips fire) or that needs release have a `windowVariant` reading a multi-frame
 * window instead; the engine prefers it when the single-frame event is weak (see ruleTypes.ts).
 *
 * DRILLS: `drillIds` best first. The easy no-equipment drills added for issue #60
 * (src/content/drills/easy-fixes.ts, awaiting the owner's review) go after the existing ones.
 *
 * Template placeholders: {value} = formatted value of the first trigger, {abs} = the same but
 * without a minus sign, {value2} = the second trigger's value, {label} = the measurement label.
 */
import { idealTrigger as t } from "../../core/coaching/idealTrigger";
import type { CoachingRule } from "../../core/coaching/ruleTypes";
import { IDEAL_RANGES } from "../../core/measurements/idealRanges";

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

/** Owner's shoulder-collapse line (~90°), from the table — used in wording. */
const SHOULDER_ARM_TARGET = IDEAL_RANGES["shoulder-arm-angle"].target.min;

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
    // Below the watch band (80% of frames), many measurements become unreliable.
    triggers: [t("pose-detection", "pose-detection-rate", "fault")],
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
    // Past the watch band: > 0.05 body heights (~9 cm for a 1.8 m player) between plant and release.
    triggers: [t("plant-foot-slide", "plant-foot-drift", "fault")],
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
    windowVariant: {
      anchorEvents: ["plant-foot-contact", "release"],
      requiredMeasurements: ["plant-foot-slide-early"],
      requiredEvents: ["plant-foot-contact"],
      triggers: [t("plant-foot-slide", "plant-foot-slide-early", "fault")],
      windowWords: "the 150 ms after plant",
      wording: {
        supported: "Your plant foot moved about {value} in the first 150 ms after landing in this clip.",
        possible: "Your plant foot appears to have moved about {value} in the first 150 ms after landing, but tracking of the foot was not clear enough to be sure.",
        insufficient: "There may have been some plant-foot movement just after landing, but the measurement is too uncertain to say.",
      },
      followUpCheck: "Film 5 throws from the same position; compare the plant-foot slide in the 150 ms after landing with this clip.",
    },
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
    // Below the watch band (70°) to the target line during the brace. Target (owner): about
    // perpendicular (90°) or the toe slightly closed.
    triggers: [t("plant-foot-angle", "plant-foot-angle-at-plant", "fault", "low")],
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
    // Forehand: the plant foot should point roughly at the target, like a pitcher's front foot.
    id: "forehand-plant-foot-across",
    title: "Forehand plant foot turned across the target line",
    claimType: "technique",
    requiredMeasurements: ["plant-foot-angle-at-plant"],
    requiredEvents: ["plant-foot-contact"],
    styles: ["forehand"],
    views: ["rear", "front-oblique", "side"],
    viewHint: FOOT_ANGLE_HINT,
    // Past the forehand watch band: more than about 50° off pointing at the target.
    triggers: [t("plant-foot-angle-forehand", "plant-foot-angle-at-plant", "fault", "high")],
    priority: 7,
    wording: {
      possible:
        "Your plant foot looks turned well across the target line (about {value} off pointing at the target). In a forehand, as in a pitch, the front foot usually points roughly at the target so the hips can turn through over it.",
      insufficient:
        "Your plant foot may have been turned across the target line, but the camera couldn't show the foot's direction clearly enough to say.",
    },
    caveat: DISTANCE_CAVEAT,
    viewCaveats: { side: FOOT_SIDE_CAVEAT },
    drillIds: ["forehand-stride-and-hold", "forehand-plant-and-turn"],
    why: "Striding onto a marked spot with the toe toward the target, and holding it, makes the foot direction easy to feel.",
    followUpCheck: "Film 5 forehands from behind (looking down the target line); compare the plant-foot angle with this clip.",
  },
  {
    id: "plant-foot-spins-open",
    title: "Plant foot turned toward the target before release",
    claimType: "technique",
    requiredMeasurements: ["plant-foot-rotation-after-plant"],
    requiredEvents: ["plant-foot-contact", "release"],
    styles: ["backhand"],
    views: ["rear", "front-oblique"],
    viewHint: "Plant-foot turning is only checked from a rear view (behind you, looking down the target line) or a front-oblique view.",
    // Past the watch band: the toe turned more than 30° toward the target between plant and release.
    triggers: [t("plant-foot-turn", "plant-foot-rotation-after-plant", "fault", "high")],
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
    windowVariant: {
      anchorEvents: ["plant-foot-contact", "release"],
      requiredMeasurements: ["plant-foot-turn-early"],
      requiredEvents: ["plant-foot-contact"],
      triggers: [t("plant-foot-turn", "plant-foot-turn-early", "fault", "high")],
      windowWords: "the 150 ms after plant",
      wording: {
        possible:
          "Your plant foot seems to have turned about {value} toward the target within 150 ms of landing. A foot that stays put until the disc is gone may give the hips a firmer base to turn against.",
        insufficient: "Your plant foot may have turned on the ground just after landing, but the foot was not seen clearly enough to say.",
      },
      followUpCheck: "Film 5 throws from behind; compare how much the plant foot turns in the 150 ms after landing.",
    },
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
    // Past the watch band: > 0.12 body heights of forward head travel between plant and release.
    triggers: [t("head-drift", "head-drift", "fault", "high")],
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
    windowVariant: {
      anchorEvents: ["plant-foot-contact", "release"],
      requiredMeasurements: ["head-sway-throw"],
      requiredEvents: ["plant-foot-contact"],
      triggers: [t("head-sway", "head-sway-throw", "fault")],
      windowWords: "the whole throw",
      wording: {
        supported: "Your head moved over a range of about {value} during the throw (plant → release).",
        possible: "Your head appears to have moved over a range of about {value} during the throw; the tracking is not precise enough to be sure.",
        insufficient: "Your head may have moved a lot during the throw, but the measurement is too uncertain to say.",
      },
      followUpCheck: "Film 5 throws from the side; compare how far your head moves during the throw.",
    },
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
    // Past the watch band: more than 15° of extra knee bend between plant and release.
    triggers: [t("plant-knee-give", "plant-knee-flex-change", "fault")],
    priority: 7,
    wording: {
      possible: "Your plant knee bent about {abs} more between plant and release. One possible reading is that the front leg is giving way rather than bracing.",
      insufficient: "The plant knee may have bent further after landing, but the knee angle measurement is too uncertain to interpret.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["one-step-brace", "plant-and-freeze", "forehand-plant-and-turn"],
    why: "This drill focuses on a plant leg that holds its bend instead of folding further.",
    followUpCheck: "Film 5 throws from the side; compare the plant-knee angle change with this clip.",
    windowVariant: {
      anchorEvents: ["plant-foot-contact", "release"],
      requiredMeasurements: ["plant-knee-give-early"],
      requiredEvents: ["plant-foot-contact"],
      triggers: [t("plant-knee-give", "plant-knee-give-early", "fault")],
      windowWords: "the 150 ms after plant",
      wording: {
        possible: "Your plant knee bent about {abs} more in the 150 ms after landing. One possible reading is that the front leg is giving way rather than bracing.",
        insufficient: "The plant knee may have kept bending just after landing, but the knee angle measurement is too uncertain to interpret.",
      },
      followUpCheck: "Film 5 throws from the side; compare how much the plant knee bends in the 150 ms after landing.",
    },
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
    // Past the watch band: > 150 ms from plant contact to a stable brace.
    triggers: [t("plant-to-brace", "interval-plant-to-brace", "fault")],
    priority: 6,
    wording: {
      possible: "About {value} passed between plant-foot contact and a stable brace. That may mean the plant leg is slow to firm up.",
      insufficient: "The time from plant to brace looked long, but the timing is too imprecise at this frame rate or event quality to interpret.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["one-step-brace", "plant-and-freeze", "front-leg-block-steps", "forehand-step-and-stick"],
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
    // Below the watch band: wrist less than 0.15 body heights behind the hips at full reach.
    triggers: [t("reach-back-distance", "reach-back-wrist-distance", "fault")],
    priority: 5,
    wording: {
      possible: "At full reach-back your wrist was about {value} behind your hips. A fuller reach is one possible area to explore.",
      insufficient: "Your reach-back may have been short, but the wrist tracking is too uncertain to say.",
    },
    caveat: "Many players throw well with a shorter reach; " + DISTANCE_CAVEAT.toLowerCase(),
    drillIds: ["reach-back-line-check", "shoulder-turn-reaches", "long-arm-reach-swings"],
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
    // Past the watch band: near full reach-back for more than 120 ms (≈ 7 frames at 60 fps).
    triggers: [t("reach-back-hold", "reach-back-hold-time", "fault")],
    priority: 6,
    wording: {
      possible:
        "Your arm stayed near full reach-back for about {value}. The throw is springy — reaching back for only a split second and letting it spring forward usually keeps the motion fluid and explosive; staying back longer can mean dragging the arm.",
      insufficient:
        "Your arm may have stayed near full reach-back for a while, but at this frame rate or tracking quality the timing is too uncertain to say.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["spring-back-rhythm", "bounce-back-swings", "step-reach-go"],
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
    // Past the watch band: more than 35° from vertical at release.
    triggers: [t("torso-lean-at-release", "torso-lean-at-release", "fault")],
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
    // Below the watch band: under 140° (180° = straight) as projected in the image.
    triggers: [t("elbow-at-release", "elbow-angle-at-release", "fault")],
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
    // Below the forehand watch band: under 110° (forehands are released with a more bent arm).
    triggers: [t("elbow-at-release-forehand", "elbow-angle-at-release", "fault")],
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
    // Owner's definition: below ~90° in the power pocket (leaving the target band). The noisier
    // "smallest during the pull" only counts below the watch band (80°).
    triggers: [
      t("shoulder-arm-angle", "shoulder-arm-angle-power-pocket", "leaves-target"),
      t("shoulder-arm-angle", "min-shoulder-arm-angle-pull", "fault"),
    ],
    triggerMode: "any",
    priority: 6,
    wording: {
      possible: `In the power pocket the angle between your upper arm and your chest line (the line through both shoulders) measured about {value}, and its smallest during the pull was {value2}; the target is about ${SHOULDER_ARM_TARGET}° or more. One possible reading is that your throwing elbow fell back behind the chest line as your body turned. Keeping the elbow ahead of the chest line helps the arm stay sped up through the pull.`,
      insufficient:
        "Your throwing arm may have lagged behind your chest in the power pocket, but this angle can't be seen clearly enough in this clip to say.",
    },
    caveat: "2D angles depend on camera angle. " + DISTANCE_CAVEAT,
    viewCaveats: { side: ARM_ANGLE_SIDE_CAVEAT },
    drillIds: ["elbow-ahead-pull-throughs", "pocket-pause-throws"],
    why: "Slow pulls with the elbow leading help you feel the arm staying ahead of the chest as the body turns.",
    followUpCheck: "Film 5 throws from behind (camera slightly above shoulder height if you can); compare the upper arm vs chest line angle in the power pocket.",
    // The automatic power pocket is only ever an estimate, so unless you mark it the late-pull
    // window (which doesn't depend on the pocket frame) is used.
    windowVariant: {
      anchorEvents: ["power-pocket"],
      requiredMeasurements: ["shoulder-arm-angle-pull-median"],
      optionalMeasurements: ["shoulder-arm-angle-pull-in-range"],
      requiredEvents: [],
      triggers: [
        t("shoulder-arm-angle", "shoulder-arm-angle-pull-median", "leaves-target"),
        t("shoulder-arm-in-range", "shoulder-arm-angle-pull-in-range", "fault"),
      ],
      triggerMode: "any",
      windowWords: "the late part of the pull",
      wording: {
        possible: `Over the late part of the pull the angle between your upper arm and your chest line was typically about {value}, and it was at or past ${SHOULDER_ARM_TARGET}° in {value2} of frames; the target is about ${SHOULDER_ARM_TARGET}° or more through the pocket. One possible reading is that your throwing elbow fell back behind the chest line as your body turned. Keeping the elbow ahead of the chest line helps the arm stay sped up through the pull.`,
        insufficient:
          "Your throwing arm may have lagged behind your chest during the pull, but this angle can't be seen clearly enough in this clip to say.",
      },
      followUpCheck: "Film 5 throws from behind (camera slightly above shoulder height if you can); compare the typical upper arm vs chest line angle over the late pull.",
    },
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
    // Below the watch bands: upper arm vs torso under 70° in the power pocket, or under 60° at any
    // point of the pull. Target (owner) around 90° (elbow up and away).
    triggers: [
      t("arm-torso-angle", "arm-torso-angle-power-pocket", "fault"),
      t("arm-torso-pull-min", "min-arm-torso-angle-pull", "fault"),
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
    drillIds: ["elbow-up-band-pulls", "pocket-pause-throws", "pocket-box-holds", "box-shape-pulls"],
    why: "Slow band pulls let you rehearse the elbow staying up and away from your side through the pocket.",
    followUpCheck: "Film 5 throws from behind; compare the upper arm vs torso angle in the power pocket with this clip.",
    windowVariant: {
      anchorEvents: ["power-pocket"],
      requiredMeasurements: ["arm-torso-angle-pull-median"],
      requiredEvents: [],
      triggers: [t("arm-torso-angle", "arm-torso-angle-pull-median", "fault")],
      windowWords: "the late part of the pull",
      wording: {
        possible:
          "Over the late part of the pull the angle between your upper arm and your torso was typically about {value}. One possible reading is that the elbow was hugging the body instead of staying up and away. Aim to keep the elbow up and away from the body, around 90°.",
        insufficient: "Your elbow may have been tucked in against your body during the pull, but this angle can't be seen clearly enough in this clip to say.",
      },
      followUpCheck: "Film 5 throws from behind; compare the typical upper arm vs torso angle over the late pull with this clip.",
    },
  },
  {
    // Forehand: a tucked elbow is taught, so only an elbow pinned to the ribs is flagged.
    id: "forehand-elbow-pinned",
    title: "Forehand elbow may be pinned to the ribs",
    claimType: "technique",
    requiredMeasurements: ["arm-torso-angle-power-pocket"],
    requiredEvents: [],
    styles: ["forehand"],
    views: ["front-oblique", "rear", "side"],
    viewHint: ARM_ANGLE_HINT,
    triggers: [t("arm-torso-angle-forehand", "arm-torso-angle-power-pocket", "fault")],
    priority: 5,
    wording: {
      possible:
        "As the arm came through, the angle between your upper arm and your torso measured about {value}. A forehand elbow stays close, but this looks pinned to the ribs. Pitchers keep the upper arm well off the body and change the arm slot by tilting the trunk instead.",
      insufficient: "Your elbow may have been pinned to your side, but this angle can't be seen clearly enough in this clip to say.",
    },
    caveat: "2D angles depend on camera angle. " + DISTANCE_CAVEAT,
    viewCaveats: { side: ARM_ANGLE_SIDE_CAVEAT },
    drillIds: ["forehand-towel-snaps", "forehand-elbow-lead"],
    why: "Towel snaps let you feel the elbow leading with a little space under it, without throwing.",
    followUpCheck: "Film 5 forehands from a front-oblique angle; compare the upper arm vs torso angle with this clip.",
    windowVariant: {
      anchorEvents: ["power-pocket"],
      requiredMeasurements: ["arm-torso-angle-pull-median"],
      requiredEvents: [],
      triggers: [t("arm-torso-angle-forehand", "arm-torso-angle-pull-median", "fault")],
      windowWords: "the arm coming through",
      wording: {
        possible:
          "As the arm came through, the angle between your upper arm and your torso was typically about {value}. A forehand elbow stays close, but this looks pinned to the ribs.",
        insufficient: "Your elbow may have been pinned to your side, but this angle can't be seen clearly enough in this clip to say.",
      },
      followUpCheck: "Film 5 forehands from a front-oblique angle; compare the typical upper arm vs torso angle with this clip.",
    },
  },
  {
    // Owner's model: keep the elbow and shoulder ahead of the body in the pull. Side view only.
    id: "elbow-trails-chest",
    title: "Elbow may be trailing behind the chest in the pull",
    claimType: "technique",
    requiredMeasurements: ["elbow-ahead-share-pull"],
    requiredEvents: [],
    styles: ["backhand"],
    views: ["side"],
    viewHint: "Whether the elbow leads the chest toward the target is checked from a side view.",
    // Below the watch band: the elbow ahead of the chest in under half of the late pull.
    triggers: [t("elbow-ahead-share", "elbow-ahead-share-pull", "fault")],
    priority: 6,
    wording: {
      possible:
        "Over the late part of the pull your throwing elbow was ahead of your chest (toward the target) in only {value} of frames. One possible reading is that the elbow trailed behind the body as it turned; keeping the elbow and shoulder leading helps the arm stay sped up through the pull.",
      insufficient: "Your elbow may have trailed behind your chest during the pull, but the arm wasn't seen clearly enough to say.",
    },
    caveat: "From the side only the position along the target line is seen. " + DISTANCE_CAVEAT,
    drillIds: ["elbow-ahead-pull-throughs", "pocket-pause-throws"],
    why: "Slow pulls with the elbow leading help you feel the elbow staying ahead of the chest as the body turns.",
    followUpCheck: "Film 5 throws from the side at 120 fps or more; compare the share of the pull with the elbow ahead of the chest.",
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
    // Below the watch band: torso start BEFORE pelvis start (negative interval).
    triggers: [t("hips-before-shoulders", "interval-pelvis-to-torso-start", "fault", "low")],
    priority: 6,
    wording: {
      possible: "The torso started rotating about {abs} before the pelvis in this clip. That may mean the shoulders are leading the hips.",
      insufficient: "The marked rotation order suggests the shoulders led, but the timing is too imprecise to interpret.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["hips-lead-rotations", "folded-arm-hip-turns", "hip-lead-step-turns", "forehand-hips-first-shadows"],
    why: "Slow rotations help you feel the hips start the turn before the shoulders.",
    followUpCheck: "Film 5 throws from behind at 120 fps or more; mark pelvis and torso rotation starts and compare the order.",
    // Both rotation-start events are only ever estimates unless marked, so the whole-turn delay
    // (which lines up the two turning curves) is preferred.
    windowVariant: {
      anchorEvents: ["pelvis-rotation-start", "torso-rotation-start"],
      requiredMeasurements: ["hip-shoulder-separation-lag"],
      requiredEvents: ["plant-foot-contact"],
      triggers: [t("hips-before-shoulders", "hip-shoulder-separation-lag", "fault", "low")],
      windowWords: "the whole hip and shoulder turn",
      wording: {
        possible: "Lining up the whole turn, your shoulders' turning seems to come about {abs} before your hips'. That may mean the shoulders are leading the hips.",
        insufficient: "The shoulders may have turned before the hips, but the turning curves are too uncertain in this clip to say.",
      },
      followUpCheck: "Film 5 throws from behind at 120 fps or more; compare the hips → shoulders turning delay.",
    },
  },
  {
    id: "arm-before-torso",
    title: "Arm may have accelerated before the torso turned",
    claimType: "technique",
    requiredMeasurements: ["interval-torso-to-arm"],
    requiredEvents: ["torso-rotation-start", "arm-acceleration"],
    styles: ["backhand"],
    views: ["rear", "front-oblique"],
    viewHint: ROTATION_HINT,
    // Below the watch band: arm acceleration BEFORE torso rotation start (negative interval).
    triggers: [t("torso-before-arm", "interval-torso-to-arm", "fault")],
    priority: 6,
    wording: {
      possible: "The upper arm started accelerating about {abs} before the torso began to turn. That may mean the arm is starting the throw.",
      insufficient: "The marked events suggest the arm moved first, but the timing is too imprecise to interpret.",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["hips-lead-rotations", "pocket-pause-throws", "half-turn-pause-swings", "chest-hug-turns"],
    why: "Practising the hips → shoulders → arm order at slow speed makes the sequence easier to feel.",
    followUpCheck: "Film 5 throws from behind in slow motion; mark torso and arm events and compare the order.",
  },
  {
    // Forehand twin of arm-before-torso. Forehand throwers report more elbow problems (survey,
    // docs/RESEARCH-THROWING-BIOMECHANICS.md [A5]), and an arm-led throw puts the work on the elbow.
    id: "arm-before-torso-forehand",
    title: "Arm may have started the forehand before the body turned",
    claimType: "technique",
    requiredMeasurements: ["interval-torso-to-arm"],
    requiredEvents: ["torso-rotation-start", "arm-acceleration"],
    styles: ["forehand"],
    views: ["rear", "front-oblique"],
    viewHint: ROTATION_HINT,
    triggers: [t("torso-before-arm", "interval-torso-to-arm", "fault")],
    priority: 6,
    wording: {
      possible:
        "The arm started accelerating about {abs} before the torso began to turn. That may mean the arm is starting the forehand instead of the hips and trunk. In a pitch the body turns first and the arm is whipped through after it.",
      insufficient: "The marked events suggest the arm moved first, but the timing is too imprecise to interpret.",
    },
    caveat:
      "Elbow care: forehand throwers report more elbow problems than backhand throwers, and an arm-led forehand asks the elbow to do the work. Ease off and rest if the inner elbow aches. " + DISTANCE_CAVEAT,
    drillIds: ["forehand-rocker-throws", "hips-lead-rotations", "chest-hug-turns", "forehand-disc-waits"],
    why: "Rocking the weight back and onto the front leg before the arm moves makes the body-first order easy to feel.",
    followUpCheck: "Film 5 forehands from behind in slow motion; mark torso and arm events and compare the order.",
  },
  {
    // Owner's model: hips fire at or just after plant, at about the same moment as full reach-back.
    id: "hips-fire-early",
    title: "Hips may have fired before the plant foot landed",
    claimType: "technique",
    requiredMeasurements: ["interval-plant-to-pelvis-start"],
    requiredEvents: ["plant-foot-contact", "pelvis-rotation-start"],
    styles: ["backhand", "forehand"],
    views: ["rear", "front-oblique", "side"],
    viewHint: ROTATION_HINT,
    // PROVISIONAL: below the watch band — hips fire more than 40 ms BEFORE plant. To be tuned from labelled throws.
    triggers: [t("plant-to-hips-fire", "interval-plant-to-pelvis-start", "fault", "low")],
    needsMarginBeyondUncertainty: true,
    priority: 6,
    wording: {
      possible:
        "Your hips seem to have started turning about {abs} before your plant foot landed. That can mean spinning or opening early, so the plant can't brace the throw. Aim for the hips to fire at or just after the plant.",
      insufficient:
        "Your hips may have started turning before the plant, but the timing isn't precise enough in this clip to say (filming in slow motion, 120 fps or more, helps).",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["plant-and-freeze", "hips-lead-rotations", "land-then-turn", "hip-lead-step-turns", "forehand-stride-turn"],
    why: "Planting first and only then letting the hips go teaches the plant to start the throw.",
    followUpCheck: "Film 5 throws in slow motion (120 fps or more); mark plant and hips fire and compare the timing.",
  },
  {
    id: "hips-fire-late",
    title: "Hips may have fired late (arm-led throw)",
    claimType: "technique",
    requiredMeasurements: ["interval-reach-back-to-pelvis-start"],
    optionalMeasurements: ["interval-pelvis-start-to-power-pocket"],
    requiredEvents: ["max-reach-back", "pelvis-rotation-start"],
    styles: ["backhand", "forehand"],
    views: ["rear", "front-oblique", "side"],
    viewHint: ROTATION_HINT,
    // PROVISIONAL: past the watch bands — hips fire more than 60 ms after full reach-back, or less
    // than 20 ms before the power pocket (i.e. around or after it). To be tuned from labelled throws.
    triggers: [
      t("reach-back-to-hips-fire", "interval-reach-back-to-pelvis-start", "fault", "high"),
      t("hips-fire-to-pocket", "interval-pelvis-start-to-power-pocket", "fault"),
    ],
    triggerMode: "any",
    needsMarginBeyondUncertainty: true,
    priority: 6,
    wording: {
      possible:
        "Your hips seem to have fired late: {value} after full reach-back (hips fire → power pocket: {value2}). When the hips turn this late the arm tends to lead the throw. Aim for the hips to fire at about the same moment as full reach-back, just after the plant.",
      insufficient:
        "Your hips may have fired late compared with your reach-back or power pocket, but the timing isn't precise enough in this clip to say (filming in slow motion, 120 fps or more, helps).",
    },
    caveat: DISTANCE_CAVEAT,
    drillIds: ["hips-lead-rotations", "pocket-pause-throws", "reach-and-hips-together", "step-reach-turn", "forehand-disc-waits", "forehand-stride-turn"],
    why: "Slow rotations help you feel the hips starting the turn before the arm pulls through.",
    followUpCheck: "Film 5 throws in slow motion (120 fps or more); mark full reach-back, hips fire and the power pocket and compare the timing.",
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
    // Below the watch band: final stride shorter than 0.3 body heights.
    triggers: [t("stride-length", "stride-length", "fault")],
    priority: 3,
    wording: {
      possible: "Your final stride measured about {value}. A short stride is one possible limit on how much you can use your legs.",
      insufficient: "Your final stride may have been short, but the foot tracking is too uncertain to say.",
    },
    caveat: "Standstill throws naturally have a short stride. " + DISTANCE_CAVEAT,
    drillIds: ["x-step-rhythm-walkthrough", "approach-speed-ramp", "long-step-freeze", "cross-step-plant-walks"],
    why: "Walking through the X-step builds a repeatable final stride.",
    followUpCheck: "Film 5 approach throws from the side; compare stride length and how consistent it is.",
  },
  {
    id: "finish-off-balance",
    title: "Finish may not have been balanced",
    claimType: "direct",
    requiredMeasurements: ["follow-through-sway"],
    requiredEvents: ["release"],
    styles: ["backhand", "forehand"],
    views: ["side", "rear"],
    viewHint: "Follow-through balance needs a side or rear view and about half a second of video after release.",
    // Past the watch band: the head sways more than 0.1 body heights while holding the finish.
    triggers: [t("follow-through-sway", "follow-through-sway", "fault")],
    priority: 4,
    wording: {
      supported: "While holding your finish after release, your head kept moving over about {value}.",
      possible: "While holding your finish after release, your head seems to have kept moving over about {value}; the tracking is not precise enough to be sure.",
      insufficient: "Your finish may not have been steady, but the measurement is too uncertain to say.",
    },
    caveat: "A deliberate step-through after release also reads as movement here. " + DISTANCE_CAVEAT,
    drillIds: ["finish-and-hold", "plant-and-freeze", "forehand-plant-and-turn"],
    why: "Holding the finish for a count shows straight away whether the throw stayed in balance.",
    followUpCheck: "Film 5 throws and keep filming for a second after release; compare how still your head is in the finish.",
  },
];
