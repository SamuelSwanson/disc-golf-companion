/**
 * IDEAL POSITIONS — the single typed source of truth for what "on target" means, phase by phase.
 * The plain-language version is docs/MEASUREMENTS.md §6 ("What the app aims for"); keep the two in
 * step (a test checks that every key below is mentioned there).
 *
 * Each range has three bands for one measured value:
 *  - TARGET: where the owner's coaching model (or, failing that, general reasoning) says you want to be.
 *  - WATCH:  just outside the target — worth a look, not a finding on its own.
 *  - FAULT:  everything outside the watch band.
 * Coaching rules (src/content/rules) take their thresholds from here with `idealTrigger`, choosing
 * per trigger whether it fires on leaving the TARGET band or only on reaching the FAULT band. No rule
 * may hard-code a number that has an entry here (a test checks this).
 *
 * HONESTY: every number carries a `source`:
 *  - "owner": the owner's own definition (e.g. shoulder collapse = below ~90° in the power pocket).
 *  - "biomechanics": general biomechanics REASONING (direction of the effect, not a measured norm).
 *  - "provisional": a hand-picked starting value, to tune from labelled pro / own throws
 *    (Labels & Accuracy page, `npm run benchmark`). Most numbers are provisional.
 * No number here comes from a published study of disc golfers; none should be read as a pro statistic.
 * All values are 2D (flat picture) readings, so they depend on the camera view — see `views`.
 *
 * PROPOSED ranges (`proposed: true`, issue #61): researched starting values the owner has NOT yet
 * approved (docs/RESEARCH-THROWING-BIOMECHANICS.md §10). They are shown on the "Your angles" card,
 * marked as proposed, but the session score skips them (score.ts scoreThrow) and no coaching rule
 * uses them (a test checks both). Approving one = deleting its `proposed` flag.
 */
import type { CameraView, ThrowStyle } from "../pose/types";
import type { MeasurementId } from "./catalog";
import type { MeasurementUnit } from "./types";

/** Throw phases, in throw order (the same moments the review pauses on). */
export const IDEAL_PHASES = ["plant", "hips-fire", "reach-back", "power-pocket", "release", "follow-through", "clip"] as const;
export type IdealPhase = (typeof IDEAL_PHASES)[number];

export const IDEAL_PHASE_LABELS: Record<IdealPhase, string> = {
  plant: "Plant",
  "hips-fire": "Hips fire",
  "reach-back": "Full reach-back",
  "power-pocket": "Power pocket (the pull)",
  release: "Release",
  "follow-through": "Follow-through",
  clip: "Whole clip (filming quality)",
};

/** Inclusive band; a missing end is open (−∞ / +∞). */
export interface Band {
  min?: number;
  max?: number;
}

export type SourceKind = "owner" | "biomechanics" | "provisional";

/** How well a camera view shows this value. Views not listed can't measure it. */
export interface ViewNote {
  visibility: "best" | "usable" | "rough";
  caveat: string;
}

export interface IdealRange {
  key: string;
  phase: IdealPhase;
  /** Plain-language name. */
  label: string;
  /** Catalog measurements judged by this range (single-frame and window versions share a range). */
  measurementIds: readonly MeasurementId[];
  unit: MeasurementUnit;
  styles: readonly ThrowStyle[];
  target: Band;
  /** Contains the target band. Outside it = fault. */
  watch: Band;
  /** What the target looks like, in words. */
  meaning: string;
  /** What the fault side(s) look like, in words. */
  faultMeaning: string;
  source: { target: SourceKind; edges: SourceKind; note: string };
  /** How it is measured (method ids are documented in docs/MEASUREMENTS.md). */
  howMeasured: string;
  views: Partial<Record<CameraView, ViewNote>>;
  /** Typical size of a meaningful difference (used by rules to rank how far past a limit a value is). */
  scale: number;
  /**
   * A researched proposal the owner hasn't approved yet: shown (marked "proposed") on the Your angles
   * card, but never counted in a score and never used by a coaching rule. See the header.
   */
  proposed?: true;
}

const SIDE_ARM =
  "From the side this angle opens toward/away from the camera, so only part of it is seen — a rough hint at best.";
const REAR_ARM = "Best view: the chest line and upper arm are both in the picture. A camera a little above shoulder height helps.";
const FRONT_ARM = "Usable, but the body turns toward the camera during the pull, which changes the picture angle.";
const SIDE_SQUARE = "Needs the camera at right angles to the throwing line, about hip height.";
const TIMING = "Timing comes from event marks; precision is set by the frame rate (120 fps or more recommended).";
const TURN_VIEWS = {
  rear: { visibility: "best", caveat: "Read from the hip/shoulder line's width and the pose model's depth guess; a camera straight behind on the target line works best." },
  "front-oblique": { visibility: "usable", caveat: "Works if the camera is close to the target line; off the line every angle shifts by the same amount." },
  side: { visibility: "rough", caveat: "From the side the turn comes mostly from the pose model's depth guess and the far hip/shoulder is partly hidden — a rough hint." },
} as const satisfies Partial<Record<CameraView, ViewNote>>;
const PROPOSED_61 = "Proposed 2026-11-05 (issue #61), not yet approved by the owner. See docs/RESEARCH-THROWING-BIOMECHANICS.md §10.";

const range = (r: IdealRange) => r;

export const IDEAL_RANGES = {
  // ---------------------------------------------------------------- PLANT
  "stride-length": range({
    key: "stride-length",
    phase: "plant",
    label: "Final stride length",
    measurementIds: ["stride-length"],
    unit: "bodyHeights",
    styles: ["backhand"],
    target: { min: 0.4 },
    watch: { min: 0.3 },
    meaning: "A full final stride: the feet at least about 0.4 body heights apart along the ground at plant.",
    faultMeaning: "A very short final stride (under 0.3 body heights), which limits how much the legs can drive.",
    source: { target: "provisional", edges: "provisional", note: "Hand-picked; standstill throws are naturally short. Tune from labelled throws." },
    howMeasured: "stride-length-v1: ankle-to-ankle distance at plant ÷ body-height proxy.",
    views: { side: { visibility: "best", caveat: SIDE_SQUARE } },
    scale: 0.1,
  }),
  "plant-foot-angle": range({
    key: "plant-foot-angle",
    phase: "plant",
    label: "Plant-foot direction to the target line",
    measurementIds: ["plant-foot-angle-at-plant"],
    unit: "deg",
    styles: ["backhand"],
    target: { min: 80, max: 115 },
    watch: { min: 70, max: 130 },
    meaning: "Foot about perpendicular to the target line (90°) or the toe turned slightly away from the target (closed, up to about 115°).",
    faultMeaning: "Toe turned toward the target (open, under 70°) — a weaker brace. Very closed (over 130°) is unusual; no rule checks it yet.",
    source: {
      target: "owner",
      edges: "provisional",
      note: "Owner: perpendicular or slightly closed; open is weaker. The 70° / 130° edges are hand-picked; the side-view proxy is rough.",
    },
    howMeasured: "plant-foot-angle-v1: heel → toe direction, median over plant → 0.1 s after (brace).",
    views: {
      rear: { visibility: "best", caveat: "Toe toward/away from the target is judged from depth (higher/lower in the picture), only roughly." },
      "front-oblique": { visibility: "usable", caveat: "Works if the camera is close to the target line." },
      side: { visibility: "rough", caveat: "Judged only from how long the foot looks — a rough proxy." },
    },
    scale: 10,
  }),
  "plant-foot-angle-forehand": range({
    key: "plant-foot-angle-forehand",
    phase: "plant",
    label: "Plant-foot direction to the target line (forehand)",
    measurementIds: ["plant-foot-angle-at-plant"],
    unit: "deg",
    styles: ["forehand"],
    target: { min: 0, max: 35 },
    watch: { min: 0, max: 50 },
    meaning: "The plant foot points roughly at the target (within about 35° of the target line), as a pitcher's front foot does.",
    faultMeaning: "The plant foot is turned well across the target line (more than about 50°), which blocks the hips from turning through. Reference only; no rule checks it yet.",
    source: { target: "biomechanics", edges: "provisional", note: `Pitchers land with the front foot pointing near the target, slightly closed (about 17° ± 9°). Borrowed from pitching; not measured on disc golfers. See docs/RESEARCH-THROWING-BIOMECHANICS.md.` },
    howMeasured: "plant-foot-angle-v1: heel → toe direction, median over plant → 0.1 s after (brace). 0° = pointing at the target.",
    views: {
      rear: { visibility: "best", caveat: "Toe toward/away from the target is judged from depth (higher/lower in the picture), only roughly." },
      "front-oblique": { visibility: "usable", caveat: "Works if the camera is close to the target line." },
      side: { visibility: "rough", caveat: "Judged only from how long the foot looks — a rough proxy." },
    },
    scale: 10,
  }),
  "plant-knee-at-plant": range({
    key: "plant-knee-at-plant",
    phase: "plant",
    label: "Plant-knee angle at plant",
    measurementIds: ["plant-knee-angle-at-plant"],
    unit: "deg",
    styles: ["backhand", "forehand"],
    target: { min: 130, max: 175 },
    watch: { min: 120, max: 180 },
    meaning: "The plant leg lands with an athletic bend (about 130–175°, 180° = straight) — not locked, not deeply squatted.",
    faultMeaning: "Landing on a locked-straight or very deeply bent plant leg. Reference only; no rule checks it yet.",
    source: { target: "biomechanics", edges: "provisional", note: `Pitchers land with about 43–49° of knee bend (131–137° here); boxers about 143°. Borrowed from other sports, not measured on disc golfers. See docs/RESEARCH-THROWING-BIOMECHANICS.md.` },
    howMeasured: "knee-angle-2d-v1: hip–knee–ankle angle, median of plant ±1 frame.",
    views: { side: { visibility: "best", caveat: SIDE_SQUARE + " Loose trousers hide the knee." } },
    scale: 10,
  }),
  "torso-lean-at-plant": range({
    key: "torso-lean-at-plant",
    phase: "plant",
    label: "Torso lean at plant",
    measurementIds: ["torso-lean-at-plant"],
    unit: "deg",
    styles: ["backhand", "forehand"],
    target: { min: -20, max: 5 },
    watch: { min: -30, max: 15 },
    meaning: "Upright or leaning slightly back (away from the target) as the plant lands, weight still behind.",
    faultMeaning: "Already leaning well toward the target at plant (over 15°), or leaning far back (over 30°). Reference only; no rule checks it yet.",
    source: { target: "biomechanics", edges: "provisional", note: "Weight behind the plant lets the body move forward onto it; the numbers are hand-picked." },
    howMeasured: "torso-lean-2d-v1: hip midpoint → shoulder midpoint from vertical, + = toward the target.",
    views: { side: { visibility: "best", caveat: SIDE_SQUARE + " A tilted camera adds error." } },
    scale: 10,
  }),
  "plant-foot-slide": range({
    key: "plant-foot-slide",
    phase: "plant",
    label: "Plant foot staying put",
    measurementIds: ["plant-foot-drift", "plant-foot-slide-early"],
    unit: "bodyHeights",
    styles: ["backhand", "forehand"],
    target: { max: 0.03 },
    watch: { max: 0.05 },
    meaning: "The plant foot stays where it landed (moves under about 0.03 body heights, ~5 cm for a 1.8 m player).",
    faultMeaning: "The plant foot slides more than about 0.05 body heights (~9 cm) after landing.",
    source: { target: "biomechanics", edges: "provisional", note: "A planted foot is the base the hips turn against; the distances are hand-picked." },
    howMeasured: "plant-foot-drift-v1 (plant → release) and plant-foot-window-v1 (the 150 ms after plant).",
    views: {
      side: { visibility: "best", caveat: "Movement toward/away from the camera isn't seen." },
      rear: { visibility: "usable", caveat: "Movement along the target line is squashed by depth." },
    },
    scale: 0.05,
  }),
  "plant-foot-turn": range({
    key: "plant-foot-turn",
    phase: "plant",
    label: "Plant foot not spinning open",
    measurementIds: ["plant-foot-rotation-after-plant", "plant-foot-turn-early"],
    unit: "deg",
    styles: ["backhand"],
    target: { min: -15, max: 15 },
    watch: { min: -30, max: 30 },
    meaning: "The plant foot keeps its direction while the throw happens (turns less than about 15°).",
    faultMeaning: "The toe spins more than about 30° toward the target before the disc is gone.",
    source: { target: "biomechanics", edges: "provisional", note: "A foot that spins open gives the hips less to turn against; the angles are hand-picked." },
    howMeasured: "plant-foot-angle-v1 (angle at plant − angle at release) and plant-foot-window-v1 (first vs last part of the 150 ms after plant).",
    views: {
      rear: { visibility: "best", caveat: "A heel lifting off the ground can look like a turn." },
      "front-oblique": { visibility: "usable", caveat: "Only the 150 ms window is measured from this view." },
    },
    scale: 15,
  }),
  "plant-knee-give": range({
    key: "plant-knee-give",
    phase: "plant",
    label: "Plant knee bracing (not folding)",
    measurementIds: ["plant-knee-flex-change", "plant-knee-give-early"],
    unit: "deg",
    styles: ["backhand", "forehand"],
    target: { min: 0 },
    watch: { min: -15 },
    meaning: "After landing the plant knee holds its bend or straightens (a firm brace).",
    faultMeaning: "The plant knee keeps folding — more than about 15° of extra bend.",
    source: { target: "biomechanics", edges: "provisional", note: `Faster pitchers straighten the front knee about 17–20° between landing and release, slower ones about 5–7°; in a small disc golf study a harder front-leg brace went with a faster disc. The fault edge is hand-picked. See docs/RESEARCH-THROWING-BIOMECHANICS.md.` },
    howMeasured: "knee-angle-2d-v1 (release − plant) and plant-knee-window-v1 (lowest in the 150 ms after plant − at plant).",
    views: { side: { visibility: "best", caveat: SIDE_SQUARE } },
    scale: 10,
  }),
  "hip-shoulder-separation-at-plant": range({
    key: "hip-shoulder-separation-at-plant",
    phase: "plant",
    label: "Hips turned ahead of the shoulders at plant (separation)",
    measurementIds: ["hip-shoulder-separation-at-plant"],
    unit: "deg",
    styles: ["backhand"],
    target: { min: 15, max: 45 },
    watch: { min: 5, max: 60 },
    meaning: "As the plant foot lands the hips have started to open while the shoulders stay coiled: the hips about 15–45° more open than the shoulders.",
    faultMeaning: "Hips and shoulders turned together (under ~5°: no stretch to unwind), or the shoulders already ahead of the hips (negative). Over ~60° is more likely a tracking error than a real body.",
    source: {
      target: "biomechanics",
      edges: "provisional",
      note: `Batters have about 25° ± 11° of hip–shoulder separation at front-foot contact, one-handed tennis backhands about 27–31° at the end of the backswing, golfers about 40° at the top. Analogues only; no disc golf measurement. ${PROPOSED_61}`,
    },
    howMeasured: "body-turn-at-moment-v1: hip turn − shoulder turn (body-turn-v1 curves), median of plant ±1 frame.",
    views: TURN_VIEWS,
    scale: 10,
    proposed: true,
  }),
  "hip-shoulder-separation-at-plant-forehand": range({
    key: "hip-shoulder-separation-at-plant-forehand",
    phase: "plant",
    label: "Hips turned ahead of the shoulders at plant (forehand)",
    measurementIds: ["hip-shoulder-separation-at-plant"],
    unit: "deg",
    styles: ["forehand"],
    target: { min: 25, max: 55 },
    watch: { min: 10, max: 65 },
    meaning: "As the plant foot lands the hips are already opening toward the target and the shoulders stay back: the hips about 25–55° more open, as in a pitch.",
    faultMeaning: "Little separation (under ~10°: the shoulders open with the hips), or the shoulders ahead of the hips (negative). Over ~65° is more likely a tracking error.",
    source: {
      target: "biomechanics",
      edges: "provisional",
      note: `Pitchers have 31° ± 7° to 50° ± 12° of hip–shoulder separation at front-foot contact (three studies). Borrowed from pitching; not measured on disc golfers. ${PROPOSED_61}`,
    },
    howMeasured: "body-turn-at-moment-v1: hip turn − shoulder turn (body-turn-v1 curves), median of plant ±1 frame.",
    views: TURN_VIEWS,
    scale: 10,
    proposed: true,
  }),
  "plant-to-brace": range({
    key: "plant-to-brace",
    phase: "plant",
    label: "Plant → brace",
    measurementIds: ["interval-plant-to-brace"],
    unit: "ms",
    styles: ["backhand", "forehand"],
    target: { max: 100 },
    watch: { max: 150 },
    meaning: "The plant leg firms up quickly — a stable brace within about 100 ms of landing.",
    faultMeaning: "More than about 150 ms from landing to a stable brace.",
    source: { target: "provisional", edges: "provisional", note: "Hand-picked; brace is only ever marked by hand." },
    howMeasured: "interval-v1 between the plant and brace marks.",
    views: { side: { visibility: "best", caveat: TIMING }, rear: { visibility: "usable", caveat: TIMING }, "front-oblique": { visibility: "usable", caveat: TIMING }, other: { visibility: "usable", caveat: TIMING } },
    scale: 50,
  }),

  // ---------------------------------------------------------------- HIPS FIRE
  "plant-to-hips-fire": range({
    key: "plant-to-hips-fire",
    phase: "hips-fire",
    label: "Plant → hips fire",
    measurementIds: ["interval-plant-to-pelvis-start"],
    unit: "ms",
    styles: ["backhand", "forehand"],
    target: { min: -40, max: 40 },
    watch: { min: -80, max: 80 },
    meaning: "Hips fire around the plant: starting to turn as the foot lands, from just before it to ~40 ms after.",
    faultMeaning: "Hips fire well before plant (more than ~80 ms: spinning / opening early), or long after it (over ~80 ms; no rule yet — the late check uses reach-back).",
    source: { target: "owner", edges: "provisional", note: `Owner: hips fire at the plant (approved the research-based numbers on 2026-10-25). In pitchers the pelvis is already turning as the front foot lands and peaks soon after, so a slightly early start is normal; coaching keeps the hips closed until the foot starts to plant. See docs/RESEARCH-THROWING-BIOMECHANICS.md.` },
    howMeasured: "interval-v1 (signed): hips fire − plant.",
    views: { rear: { visibility: "best", caveat: TIMING }, "front-oblique": { visibility: "usable", caveat: TIMING }, side: { visibility: "rough", caveat: "From the side hips fire is only a rough estimate — mark it by hand. " + TIMING } },
    scale: 30,
  }),
  "reach-back-to-hips-fire": range({
    key: "reach-back-to-hips-fire",
    phase: "hips-fire",
    label: "Full reach-back → hips fire",
    measurementIds: ["interval-reach-back-to-pelvis-start"],
    unit: "ms",
    styles: ["backhand", "forehand"],
    target: { min: -50, max: 30 },
    watch: { min: -100, max: 60 },
    meaning: "Hips fire at about the same moment as full reach-back (within a few frames either way).",
    faultMeaning: "Hips fire well after full reach-back (over ~60 ms: arm-led throw). Hips far ahead of the reach-back (over ~100 ms) has no rule yet.",
    source: { target: "owner", edges: "provisional", note: "Owner: hips fire ≈ full reach-back. The ms edges are hand-picked." },
    howMeasured: "interval-v1 (signed): hips fire − full reach-back.",
    views: { rear: { visibility: "usable", caveat: "Full reach-back isn't estimated from behind — mark it. " + TIMING }, "front-oblique": { visibility: "usable", caveat: TIMING }, side: { visibility: "usable", caveat: "Hips fire is a rough estimate from the side — mark it. " + TIMING } },
    scale: 30,
  }),
  "hips-fire-to-pocket": range({
    key: "hips-fire-to-pocket",
    phase: "hips-fire",
    label: "Hips fire → power pocket",
    measurementIds: ["interval-pelvis-start-to-power-pocket"],
    unit: "ms",
    styles: ["backhand", "forehand"],
    target: { min: 50 },
    watch: { min: 20 },
    meaning: "The hips have clearly started before the arm reaches the power pocket (at least ~50 ms earlier).",
    faultMeaning: "Hips fire less than ~20 ms before the pocket, or after it — the arm is leading.",
    source: { target: "owner", edges: "provisional", note: "Owner's sequence: hips fire, then the pull to the pocket. The ms values are hand-picked." },
    howMeasured: "interval-v1: power pocket − hips fire.",
    views: { side: { visibility: "usable", caveat: TIMING }, rear: { visibility: "usable", caveat: TIMING }, "front-oblique": { visibility: "usable", caveat: TIMING } },
    scale: 30,
  }),
  "hips-before-shoulders": range({
    key: "hips-before-shoulders",
    phase: "hips-fire",
    label: "Hips turn before the shoulders",
    measurementIds: ["interval-pelvis-to-torso-start", "hip-shoulder-separation-lag"],
    unit: "ms",
    styles: ["backhand"],
    target: { min: 20, max: 100 },
    watch: { min: 0, max: 180 },
    meaning: "The shoulders start turning a little after the hips (roughly 20–100 ms later) and stay slightly behind them into the pull, as in a one-handed tennis backhand.",
    faultMeaning: "The shoulders turn first (negative). A long delay (over ~180 ms, a stalled trunk) has no rule yet.",
    source: {
      target: "biomechanics",
      edges: "provisional",
      note: `Backhand ≈ one-handed tennis backhand: hips peak at about 8% and shoulders at about 50% of the forward swing, and the shoulders are still about 9° behind the hips at contact, so the gap runs longer than a pitcher's. The ms values are an estimate scaled from those shares (no disc golf timing data). Below 120 fps this band is only a few frames wide. See docs/RESEARCH-THROWING-BIOMECHANICS.md.`,
    },
    howMeasured: "interval-v1 (torso start − hips fire) and rotation-lag-window-v1 (delay that best lines up the hip and shoulder turning curves).",
    views: { rear: { visibility: "best", caveat: "Rotation is read from how wide the hip/shoulder lines look; it depends on camera placement." }, "front-oblique": { visibility: "usable", caveat: "Rotation is read from line widths; camera placement matters." }, side: { visibility: "rough", caveat: "Torso rotation isn't estimated from the side — mark it." } },
    scale: 30,
  }),
  "hips-before-shoulders-forehand": range({
    key: "hips-before-shoulders-forehand",
    phase: "hips-fire",
    label: "Hips turn before the shoulders (forehand)",
    measurementIds: ["interval-pelvis-to-torso-start", "hip-shoulder-separation-lag"],
    unit: "ms",
    styles: ["forehand"],
    target: { min: 15, max: 60 },
    watch: { min: 0, max: 120 },
    meaning: "The shoulders start turning just after the hips (roughly 15–60 ms later) and then rotate fully through, as in a pitch.",
    faultMeaning: "The shoulders turn first (negative). A long delay (over ~120 ms) has no rule yet.",
    source: {
      target: "biomechanics",
      edges: "provisional",
      note: `Forehand ≈ pitching: peak pelvis speed comes about 24 ms before peak trunk speed (about 36–60 ms in another study); start-to-start gaps run a little longer. Not measured on disc golfers. Below 120 fps this band is only a frame or two wide. See docs/RESEARCH-THROWING-BIOMECHANICS.md.`,
    },
    howMeasured: "interval-v1 (torso start − hips fire) and rotation-lag-window-v1 (delay that best lines up the hip and shoulder turning curves).",
    views: { rear: { visibility: "best", caveat: "Rotation is read from how wide the hip/shoulder lines look; it depends on camera placement." }, "front-oblique": { visibility: "usable", caveat: "Rotation is read from line widths; camera placement matters." }, side: { visibility: "rough", caveat: "Torso rotation isn't estimated from the side — mark it." } },
    scale: 30,
  }),
  "torso-before-arm": range({
    key: "torso-before-arm",
    phase: "power-pocket",
    label: "Torso turns before the arm accelerates",
    measurementIds: ["interval-torso-to-arm"],
    unit: "ms",
    styles: ["backhand", "forehand"],
    target: { min: 10 },
    watch: { min: 0 },
    meaning: "The upper arm starts accelerating after the torso has begun to turn.",
    faultMeaning: "The arm accelerates before the torso turns (negative) — an arm-led throw.",
    source: { target: "biomechanics", edges: "provisional", note: "Proximal-to-distal sequencing; the 10 ms margin is hand-picked." },
    howMeasured: "interval-v1: arm acceleration − torso rotation start.",
    views: { rear: { visibility: "best", caveat: TIMING }, "front-oblique": { visibility: "usable", caveat: TIMING }, side: { visibility: "rough", caveat: "Torso rotation isn't estimated from the side — mark it." } },
    scale: 30,
  }),

  // ---------------------------------------------------------------- FULL REACH-BACK
  "plant-to-reach-back": range({
    key: "plant-to-reach-back",
    phase: "reach-back",
    label: "Plant → full reach-back",
    measurementIds: ["interval-plant-to-reach-back"],
    unit: "ms",
    styles: ["backhand", "forehand"],
    target: { min: -30, max: 60 },
    watch: { min: -40, max: 120 },
    meaning: "Full reach-back comes at the plant (from a frame or so before to ~60 ms after).",
    faultMeaning: "Full reach-back well before plant (the arm turned around before the plant could start the throw) or long after it. Reference only; no rule yet.",
    source: { target: "owner", edges: "provisional", note: `Owner: plant → full extension briefly → spring forward. Coaching says the reach-back peak should coincide with the plant, and the pitching arm is fully cocked as the foot lands. See docs/RESEARCH-THROWING-BIOMECHANICS.md.` },
    howMeasured: "interval-v1 (signed): full reach-back − plant.",
    views: { side: { visibility: "best", caveat: TIMING }, rear: { visibility: "usable", caveat: "Full reach-back isn't estimated from behind — mark it." }, "front-oblique": { visibility: "usable", caveat: TIMING }, other: { visibility: "usable", caveat: TIMING } },
    scale: 30,
  }),
  "reach-back-distance": range({
    key: "reach-back-distance",
    phase: "reach-back",
    label: "Reach-back depth",
    measurementIds: ["reach-back-wrist-distance"],
    unit: "bodyHeights",
    styles: ["backhand"],
    target: { min: 0.25 },
    watch: { min: 0.15 },
    meaning: "At full reach-back the throwing wrist is well behind the hips (at least ~0.25 body heights).",
    faultMeaning: "A short reach (wrist under ~0.15 body heights behind the hips).",
    source: { target: "provisional", edges: "provisional", note: "Hand-picked; many players throw well with a shorter reach." },
    howMeasured: "reach-back-v1: wrist behind the hip midpoint along the target direction ÷ body-height proxy.",
    views: { side: { visibility: "best", caveat: SIDE_SQUARE + " The wrist can hide behind the body." } },
    scale: 0.1,
  }),
  "reach-back-hold": range({
    key: "reach-back-hold",
    phase: "reach-back",
    label: "Reach-back is a split second",
    measurementIds: ["reach-back-hold-time"],
    unit: "ms",
    styles: ["backhand"],
    target: { max: 80 },
    watch: { max: 120 },
    meaning: "Full extension only briefly — the hand stays near full reach-back for under ~80 ms, then springs forward.",
    faultMeaning: "The hand stays back for more than ~120 ms — the arm may be dragging.",
    source: { target: "owner", edges: "provisional", note: "Owner: reach-back is a split second; a long hold drags the arm. The ms values are hand-picked (at 30 fps 120 ms is only 4 frames)." },
    howMeasured: "reach-back-hold-v1: frames within 95% of the full reach-back distance (anchored on the local peak).",
    views: { side: { visibility: "best", caveat: "Needs 120 fps or more to time reliably." } },
    scale: 40,
  }),

  "elbow-at-reach-back": range({
    key: "elbow-at-reach-back",
    phase: "reach-back",
    label: "Arm long at full reach-back (backhand)",
    measurementIds: ["elbow-angle-at-reach-back"],
    unit: "deg",
    styles: ["backhand"],
    target: { min: 140 },
    watch: { min: 120 },
    meaning: "At full reach-back the throwing arm is long and nearly straight (about 140° or more as the camera sees it), reaching straight back away from the body.",
    faultMeaning: "A clearly bent arm at the back (under ~120°) — the disc is pulled in close or reached across the body, which shortens the pull.",
    source: {
      target: "provisional",
      edges: "provisional",
      note: `Disc golf coaching asks for a long, straight-line reach-back away from the body; some coaches prefer a relaxed arm, so the bar is set below straight. No measured value found in any sport. ${PROPOSED_61}`,
    },
    howMeasured: "elbow-angle-2d-v1: shoulder–elbow–wrist at full reach-back (or the most-coiled moment near plant), median of ±1 frame.",
    views: {
      side: { visibility: "best", caveat: SIDE_SQUARE + " The wrist can hide behind the body." },
      rear: { visibility: "rough", caveat: "From behind the arm reaches back toward the camera, so it looks shorter and more bent than it is." },
      "front-oblique": { visibility: "rough", caveat: "From the front the arm reaches away from the camera, so the angle is distorted." },
    },
    scale: 15,
    proposed: true,
  }),
  "elbow-at-reach-back-forehand": range({
    key: "elbow-at-reach-back-forehand",
    phase: "reach-back",
    label: "Elbow bend at full reach-back (forehand)",
    measurementIds: ["elbow-angle-at-reach-back"],
    unit: "deg",
    styles: ["forehand"],
    target: { min: 70, max: 130 },
    watch: { min: 50, max: 150 },
    meaning: "At full reach-back the forehand arm is bent, about 70–130°, with the elbow ready to lead — like a pitcher's arm (about 90°) as the front foot lands.",
    faultMeaning: "A straight, stiff arm at the back (over ~150°: the arm swings round as one lever) or a tightly folded one (under ~50°).",
    source: {
      target: "biomechanics",
      edges: "provisional",
      note: `Pitchers have about 90° of elbow bend at front-foot contact; forehand coaching says to lead with the elbow. Borrowed from pitching; the band is widened for the flat picture. ${PROPOSED_61}`,
    },
    howMeasured: "elbow-angle-2d-v1: shoulder–elbow–wrist at full reach-back (or the most-coiled moment near plant), median of ±1 frame.",
    views: {
      side: { visibility: "best", caveat: SIDE_SQUARE },
      rear: { visibility: "rough", caveat: "Forearm pointing at/away from the camera distorts it." },
      "front-oblique": { visibility: "rough", caveat: "Forearm pointing at/away from the camera distorts it." },
    },
    scale: 15,
    proposed: true,
  }),
  "shoulder-turn-at-reach-back": range({
    key: "shoulder-turn-at-reach-back",
    phase: "reach-back",
    label: "Shoulders coiled at full reach-back (backhand)",
    measurementIds: ["shoulder-turn-at-reach-back"],
    unit: "deg",
    styles: ["backhand"],
    target: { min: -45, max: 0 },
    watch: { min: -60, max: 15 },
    meaning: "At full reach-back the shoulders are at least side-on to the target and usually turned a little further (up to about 45° past side-on, back partly to the target).",
    faultMeaning: "Shoulders already opening toward the target at the back (over ~15° open: an arm-only reach), or turned very far past side-on (over ~60°, more likely a tracking error).",
    source: {
      target: "biomechanics",
      edges: "provisional",
      note: `One-handed tennis backhands turn the shoulders about 27–40° past side-on at the end of the backswing; coaching asks to turn the shoulders and look back. Analogue only. ${PROPOSED_61}`,
    },
    howMeasured: "body-turn-at-moment-v1: shoulder-line turn (body-turn-v1) at full reach-back, or the most-coiled moment near plant; 0° = side-on, − = past side-on.",
    views: TURN_VIEWS,
    scale: 15,
    proposed: true,
  }),
  "shoulder-turn-at-reach-back-forehand": range({
    key: "shoulder-turn-at-reach-back-forehand",
    phase: "reach-back",
    label: "Shoulders closed at full reach-back (forehand)",
    measurementIds: ["shoulder-turn-at-reach-back"],
    unit: "deg",
    styles: ["forehand"],
    target: { min: -30, max: 15 },
    watch: { min: -45, max: 30 },
    meaning: "At full reach-back the shoulders are still about side-on (from 30° past side-on to 15° open), like a pitcher's trunk as the front foot lands.",
    faultMeaning: "Shoulders already well open toward the target at the back (over ~30°), so the arm has to do the work; or coiled very far back (over ~45° past side-on).",
    source: {
      target: "biomechanics",
      edges: "provisional",
      note: `Pitchers' trunks are still about side-on at front-foot contact (pelvis about 18–37° open with 31–50° of separation). Borrowed from pitching. ${PROPOSED_61}`,
    },
    howMeasured: "body-turn-at-moment-v1: shoulder-line turn (body-turn-v1) at full reach-back, or the most-coiled moment near plant; 0° = side-on, − = past side-on.",
    views: TURN_VIEWS,
    scale: 15,
    proposed: true,
  }),
  "hip-turn-at-reach-back": range({
    key: "hip-turn-at-reach-back",
    phase: "reach-back",
    label: "Hips about side-on at full reach-back (backhand)",
    measurementIds: ["hip-turn-at-reach-back"],
    unit: "deg",
    styles: ["backhand"],
    target: { min: -20, max: 30 },
    watch: { min: -35, max: 45 },
    meaning: "At full reach-back the hips are about side-on to the target (from 20° past side-on to 30° open) — they are just about to fire.",
    faultMeaning: "Hips already well open (over ~45°: opened early, little left to unwind), or turned far away from the target (over ~35° past side-on).",
    source: {
      target: "biomechanics",
      edges: "provisional",
      note: `One-handed tennis backhands keep the hips about side-on (88–90° to the baseline) at the end of the backswing; two-handed ones about 20–30° open. Owner: hips fire at about the same moment as full reach-back. ${PROPOSED_61}`,
    },
    howMeasured: "body-turn-at-moment-v1: hip-line turn (body-turn-v1) at full reach-back, or the most-coiled moment near plant; 0° = side-on, − = past side-on.",
    views: TURN_VIEWS,
    scale: 15,
    proposed: true,
  }),
  "hip-turn-at-reach-back-forehand": range({
    key: "hip-turn-at-reach-back-forehand",
    phase: "reach-back",
    label: "Hips starting to open at full reach-back (forehand)",
    measurementIds: ["hip-turn-at-reach-back"],
    unit: "deg",
    styles: ["forehand"],
    target: { min: 10, max: 45 },
    watch: { min: -10, max: 60 },
    meaning: "At full reach-back the hips have started to open toward the target (about 10–45° open), ahead of the shoulders, as a pitcher's pelvis does when the front foot lands.",
    faultMeaning: "Hips still closed (over ~10° past side-on) or already nearly square (over ~60° open) at the back.",
    source: {
      target: "biomechanics",
      edges: "provisional",
      note: `Professional pitchers' pelvis is about 18–37° open at front-foot contact (53–72° from facing home plate); the more open group threw slightly faster. Borrowed from pitching. ${PROPOSED_61}`,
    },
    howMeasured: "body-turn-at-moment-v1: hip-line turn (body-turn-v1) at full reach-back, or the most-coiled moment near plant; 0° = side-on, − = past side-on.",
    views: TURN_VIEWS,
    scale: 15,
    proposed: true,
  }),

  // ---------------------------------------------------------------- POWER POCKET
  "shoulder-arm-angle": range({
    key: "shoulder-arm-angle",
    phase: "power-pocket",
    label: "Upper arm vs chest line (shoulder collapse)",
    measurementIds: ["shoulder-arm-angle-power-pocket", "min-shoulder-arm-angle-pull", "shoulder-arm-angle-pull-median"],
    unit: "deg",
    styles: ["backhand"],
    target: { min: 90 },
    watch: { min: 80 },
    meaning: "In the power pocket the upper arm makes about 90° or more with the chest line — the elbow level with or ahead of it.",
    faultMeaning: "Below ~90° the shoulder has collapsed (owner's definition); below ~80° clearly so.",
    source: { target: "owner", edges: "provisional", note: "Owner: shoulder collapse = below ~90° in the power pocket. The 80° fault edge (used for the noisier 'smallest in the pull') is hand-picked." },
    howMeasured: "shoulder-arm-angle-2d-v1 (lead shoulder – throwing shoulder – elbow) at the pocket, smallest over the pull, and the late-pull median (pull-window-v1).",
    views: { rear: { visibility: "best", caveat: REAR_ARM }, "front-oblique": { visibility: "usable", caveat: FRONT_ARM }, side: { visibility: "rough", caveat: SIDE_ARM } },
    scale: 10,
  }),
  "shoulder-arm-in-range": range({
    key: "shoulder-arm-in-range",
    phase: "power-pocket",
    label: "Elbow kept ahead of the chest line through the pull",
    measurementIds: ["shoulder-arm-angle-pull-in-range"],
    unit: "ratio",
    styles: ["backhand"],
    target: { min: 0.8 },
    watch: { min: 0.5 },
    meaning: "For most of the late pull (at least ~80% of frames) the upper arm stays at or past 90° to the chest line.",
    faultMeaning: "The arm sits behind the chest line for more than half of the late pull.",
    source: { target: "owner", edges: "provisional", note: "Owner: keep the elbow and shoulder ahead of the body through the pull. The shares are hand-picked." },
    howMeasured: "pull-window-v1: share of usable late-pull frames with the shoulder–arm angle ≥ the shoulder-arm-angle target.",
    views: { rear: { visibility: "best", caveat: REAR_ARM }, "front-oblique": { visibility: "usable", caveat: FRONT_ARM }, side: { visibility: "rough", caveat: SIDE_ARM } },
    scale: 0.2,
  }),
  "arm-torso-angle": range({
    key: "arm-torso-angle",
    phase: "power-pocket",
    label: "Upper arm vs torso (elbow up and away)",
    measurementIds: ["arm-torso-angle-power-pocket", "arm-torso-angle-pull-median"],
    unit: "deg",
    styles: ["backhand"],
    target: { min: 80, max: 115 },
    watch: { min: 70 },
    meaning: "The upper arm is about 90° from the torso — the elbow up and away from the body (80–115° allows for the 2D picture).",
    faultMeaning: "Under ~70° the elbow is hugging the ribs. Over ~115° (elbow lifted above the shoulder, or a camera artefact) is only 'worth a look'.",
    source: { target: "owner", edges: "provisional", note: `Owner: upper arm ~90° from the torso. Pitchers hold about 90–94° (70–95° across studies), with the lowest elbow load near 100°. The 70° edge is hand-picked. See docs/RESEARCH-THROWING-BIOMECHANICS.md.` },
    howMeasured: "arm-torso-angle-2d-v1 (throwing hip – throwing shoulder – elbow) at the pocket and the late-pull median (pull-window-v1).",
    views: { rear: { visibility: "best", caveat: "This angle is in the body's front plane, which a rear camera sees face-on." }, "front-oblique": { visibility: "usable", caveat: FRONT_ARM }, side: { visibility: "rough", caveat: "Only fully visible when the chest happens to face the camera." } },
    scale: 10,
  }),
  "arm-torso-angle-forehand": range({
    key: "arm-torso-angle-forehand",
    phase: "power-pocket",
    label: "Upper arm vs torso (forehand)",
    measurementIds: ["arm-torso-angle-power-pocket", "arm-torso-angle-pull-median"],
    unit: "deg",
    styles: ["forehand"],
    target: { min: 70 },
    watch: { min: 60 },
    meaning: "The elbow stays off the ribs (upper arm at least about 70° from the torso). Forehand coaches teach a tucked elbow, so lower values than the backhand's are fine; the arm slot should come from tilting the trunk, not dropping the elbow.",
    faultMeaning: "Under ~60° the elbow is pinned to the ribs. Reference only; no rule checks it yet.",
    source: { target: "biomechanics", edges: "provisional", note: `Pitchers hold the upper arm about 90° from the trunk and change arm slot by tilting the trunk. The forehand allowance is hand-picked. See docs/RESEARCH-THROWING-BIOMECHANICS.md.` },
    howMeasured: "arm-torso-angle-2d-v1 (throwing hip – throwing shoulder – elbow) at the pocket and the late-pull median (pull-window-v1).",
    views: { rear: { visibility: "usable", caveat: "This angle is in the body's front plane; from behind the forehand arm can be hidden by the body." }, "front-oblique": { visibility: "best", caveat: FRONT_ARM }, side: { visibility: "rough", caveat: "Only fully visible when the chest happens to face the camera." } },
    scale: 10,
  }),
  "arm-torso-pull-min": range({
    key: "arm-torso-pull-min",
    phase: "power-pocket",
    label: "Smallest upper arm vs torso angle in the pull",
    measurementIds: ["min-arm-torso-angle-pull"],
    unit: "deg",
    styles: ["backhand"],
    target: { min: 70 },
    watch: { min: 60 },
    meaning: "Even at its lowest during the pull the elbow stays clear of the body (about 70° or more).",
    faultMeaning: "The elbow drops in against the body (under ~60°) at some point of the pull.",
    source: { target: "owner", edges: "provisional", note: "Follows the owner's ~90° with extra allowance, because a minimum over many frames picks up noise. Hand-picked." },
    howMeasured: "arm-torso-angle-2d-v1: smallest 3-frame median from the power pocket to release.",
    views: { rear: { visibility: "best", caveat: "Seen face-on from behind." }, "front-oblique": { visibility: "usable", caveat: FRONT_ARM }, side: { visibility: "rough", caveat: SIDE_ARM } },
    scale: 10,
  }),
  "elbow-ahead-share": range({
    key: "elbow-ahead-share",
    phase: "power-pocket",
    label: "Elbow leading the chest toward the target",
    measurementIds: ["elbow-ahead-share-pull"],
    unit: "ratio",
    styles: ["backhand"],
    target: { min: 0.8 },
    watch: { min: 0.5 },
    meaning: "Through the late pull the throwing elbow is ahead of the chest toward the target in most frames (at least ~80%).",
    faultMeaning: "The elbow trails behind the chest for more than half of the late pull.",
    source: { target: "owner", edges: "provisional", note: "Owner: elbow and shoulder kept ahead of the body in the pull. Shares hand-picked." },
    howMeasured: "pull-window-v1: share of late-pull frames where the elbow is ahead of the shoulder midpoint along the target direction.",
    views: { side: { visibility: "best", caveat: "Only the along-the-target position is seen; needs the target image-left or image-right." } },
    scale: 0.2,
  }),

  // ---------------------------------------------------------------- RELEASE
  "elbow-at-release": range({
    key: "elbow-at-release",
    phase: "release",
    label: "Arm extended at release (backhand)",
    measurementIds: ["elbow-angle-at-release"],
    unit: "deg",
    styles: ["backhand"],
    target: { min: 155 },
    watch: { min: 140 },
    meaning: "The throwing arm is nearly straight at release (about 155° or more as the camera sees it).",
    faultMeaning: "Clearly bent at release (under ~140°) — the arm may not have extended yet.",
    source: { target: "biomechanics", edges: "provisional", note: "The elbow extends through release in a backhand; the numbers are hand-picked and depend on camera angle." },
    howMeasured: "elbow-angle-2d-v1: shoulder–elbow–wrist, median of release ±1 frame.",
    views: { side: { visibility: "best", caveat: "The wrist is often blurred at release." }, rear: { visibility: "usable", caveat: "Forearm pointing at/away from the camera distorts it." }, "front-oblique": { visibility: "usable", caveat: "Forearm pointing at/away from the camera distorts it." } },
    scale: 15,
  }),
  "elbow-at-release-forehand": range({
    key: "elbow-at-release-forehand",
    phase: "release",
    label: "Forearm through at release (forehand)",
    measurementIds: ["elbow-angle-at-release"],
    unit: "deg",
    styles: ["forehand"],
    target: { min: 125 },
    watch: { min: 110 },
    meaning: "The forearm has whipped through by release (about 125° or more; forehands release with a more bent arm).",
    faultMeaning: "Very bent at release (under ~110°).",
    source: { target: "biomechanics", edges: "provisional", note: "Hand-picked; camera angle matters a lot." },
    howMeasured: "elbow-angle-2d-v1 at release.",
    views: { side: { visibility: "usable", caveat: "The wrist is often blurred at release." }, rear: { visibility: "usable", caveat: "Projection error." }, "front-oblique": { visibility: "best", caveat: "Best for forehands." } },
    scale: 15,
  }),
  "torso-lean-at-release": range({
    key: "torso-lean-at-release",
    phase: "release",
    label: "Torso lean at release",
    measurementIds: ["torso-lean-at-release"],
    unit: "deg",
    styles: ["backhand", "forehand"],
    target: { max: 25 },
    watch: { max: 35 },
    meaning: "A controlled lean at release (up to about 25° toward the target).",
    faultMeaning: "Leaning more than ~35° toward the target at release.",
    source: { target: "provisional", edges: "provisional", note: "Hand-picked." },
    howMeasured: "torso-lean-2d-v1 at release.",
    views: { side: { visibility: "best", caveat: SIDE_SQUARE } },
    scale: 10,
  }),
  "head-drift": range({
    key: "head-drift",
    phase: "release",
    label: "Head steady (plant → release)",
    measurementIds: ["head-drift"],
    unit: "bodyHeights",
    styles: ["backhand", "forehand"],
    target: { min: -0.05, max: 0.08 },
    watch: { min: -0.12, max: 0.12 },
    meaning: "The head stays roughly over the plant from plant to release (a little forward movement is normal).",
    faultMeaning: "The head travels more than ~0.12 body heights toward the target (or back) between plant and release.",
    source: { target: "biomechanics", edges: "provisional", note: "A steady head goes with a braced plant; distances hand-picked." },
    howMeasured: "head-drift-v1: nose position at release − at plant, along the target direction.",
    views: { side: { visibility: "best", caveat: "The nose point can jump when the head turns away." } },
    scale: 0.06,
  }),
  "head-sway": range({
    key: "head-sway",
    phase: "release",
    label: "Head movement range across the throw",
    measurementIds: ["head-sway-throw"],
    unit: "bodyHeights",
    styles: ["backhand", "forehand"],
    target: { max: 0.1 },
    watch: { max: 0.15 },
    meaning: "Over the whole throw (plant → release) the head moves within a small range (under ~0.1 body heights).",
    faultMeaning: "The head moves over a range of more than ~0.15 body heights during the throw.",
    source: { target: "biomechanics", edges: "provisional", note: "Range is always at least the plant→release drift, so the edges sit a little above head-drift's. Hand-picked." },
    howMeasured: "head-window-v1: range of the 3-frame-median nose position (horizontal) over plant → release.",
    views: { side: { visibility: "best", caveat: "Measures movement toward/away from the target." }, rear: { visibility: "usable", caveat: "Measures sideways movement instead." } },
    scale: 0.06,
  }),

  // ---------------------------------------------------------------- FOLLOW-THROUGH
  "follow-through-sway": range({
    key: "follow-through-sway",
    phase: "follow-through",
    label: "Balanced finish",
    measurementIds: ["follow-through-sway"],
    unit: "bodyHeights",
    styles: ["backhand", "forehand"],
    target: { max: 0.05 },
    watch: { max: 0.1 },
    meaning: "After release you can hold the finish: the head settles and sways less than ~0.05 body heights.",
    faultMeaning: "The head keeps swaying (over ~0.1 body heights) while you try to hold the finish — balance is lost.",
    source: { target: "biomechanics", edges: "provisional", note: "A finish you can hold suggests the throw stayed in balance. Hand-picked; a deliberate step-through reads as sway." },
    howMeasured: "follow-through-window-v1: range of the 3-frame-median nose position over the hold after release.",
    views: { side: { visibility: "best", caveat: "Stepping through on purpose will read as sway." }, rear: { visibility: "usable", caveat: "Measures sideways sway." } },
    scale: 0.05,
  }),
  "plant-knee-at-finish": range({
    key: "plant-knee-at-finish",
    phase: "follow-through",
    label: "Front leg posted at the finish",
    measurementIds: ["plant-knee-angle-at-finish"],
    unit: "deg",
    styles: ["backhand", "forehand"],
    target: { min: 145 },
    watch: { min: 130 },
    meaning: "At the finish the plant leg has straightened and posted (about 145° or more, 180° = straight) — the body turned over a firm front leg.",
    faultMeaning: "The front knee is still deeply bent at the finish (under ~130°): the brace gave way.",
    source: {
      target: "biomechanics",
      edges: "provisional",
      note: `Pitchers' lead knee straightens to about 140–160° by just after release (faster pitchers straighten it more); in a small disc golf study a faster front-knee extension went with a faster disc. Analogue plus a weak direct link. ${PROPOSED_61}`,
    },
    howMeasured: "knee-angle-2d-v1: plant hip–knee–ankle at the finish (marked follow-through, else 0.25 s after release, else 0.25 s after the arm's fastest moment), median of ±1 frame.",
    views: { side: { visibility: "best", caveat: SIDE_SQUARE + " Loose trousers hide the knee." } },
    scale: 10,
    proposed: true,
  }),
  "hips-over-plant-foot-at-finish": range({
    key: "hips-over-plant-foot-at-finish",
    phase: "follow-through",
    label: "Hips over the front foot at the finish",
    measurementIds: ["hips-over-plant-foot-at-finish"],
    unit: "deg",
    styles: ["backhand", "forehand"],
    target: { min: -10, max: 20 },
    watch: { min: -20, max: 30 },
    meaning: "At the finish the hips sit over the plant foot (the line from the plant ankle to the hips is within about 10° back to 20° forward of vertical): balanced on the front leg.",
    faultMeaning: "The hips are still well behind the front foot (over ~20° back: hanging back) or have fallen well past it (over ~30° forward: falling through).",
    source: {
      target: "provisional",
      edges: "provisional",
      note: `Coaching: finish balanced, rotating on the plant foot. The degrees are hand-picked; no study measured a finish position. ${PROPOSED_61}`,
    },
    howMeasured: "hips-over-foot-2d-v1: plant ankle → hip midpoint from vertical at the finish, + = toward the target, median of ±1 frame.",
    views: { side: { visibility: "best", caveat: SIDE_SQUARE + " A tilted camera adds error." } },
    scale: 10,
    proposed: true,
  }),

  // ---------------------------------------------------------------- CLIP QUALITY
  "pose-detection": range({
    key: "pose-detection",
    phase: "clip",
    label: "Person tracked through the clip",
    measurementIds: ["pose-detection-rate"],
    unit: "ratio",
    styles: ["backhand", "forehand"],
    target: { min: 0.9 },
    watch: { min: 0.8 },
    meaning: "A person is found in at least 90% of frames.",
    faultMeaning: "Under 80% — many measurements become unreliable.",
    source: { target: "provisional", edges: "provisional", note: "Hand-picked." },
    howMeasured: "pose-detection-rate-v1.",
    views: { side: { visibility: "best", caveat: "" }, rear: { visibility: "best", caveat: "" }, "front-oblique": { visibility: "best", caveat: "" }, other: { visibility: "best", caveat: "" } },
    scale: 0.2,
  }),
} as const satisfies Record<string, IdealRange>;

export type IdealKey = keyof typeof IDEAL_RANGES;

/**
 * Catalog measurements with NO ideal range, and why. Every catalog id is either judged by a range
 * above or listed here (a test checks this).
 */
export const NO_IDEAL_RANGE: Partial<Record<MeasurementId, string>> = {
  "max-elbow-extension": "Depends heavily on camera angle and blur; used for context, not judged.",
  "plant-knee-angle-at-release": "Judged through the change since plant (plant-knee-give), not on its own.",
  "shoulder-width-ratio-at-plant": "A camera-dependent rotation proxy with no fixed target — compare your own clips.",
  "interval-plant-to-release": "Total throw time depends on run-up and style; compare your own clips.",
  "interval-arm-to-release": "No defensible target yet; compare your own clips.",
  "interval-elbow-to-release": "No defensible target yet; compare your own clips.",
};

export type IdealVerdict = "target" | "watch" | "fault";

export function inBand(b: Band, v: number): boolean {
  return (b.min === undefined || v >= b.min) && (b.max === undefined || v <= b.max);
}

/** Where a value sits: inside the target band, inside the watch band, or outside it (fault). */
export function classifyIdeal(r: IdealRange, v: number): IdealVerdict {
  if (inBand(r.target, v)) return "target";
  if (inBand(r.watch, v)) return "watch";
  return "fault";
}

/** The range that judges a measurement for this throwing style (undefined when none does). */
export function idealFor(id: MeasurementId | string, style?: ThrowStyle): IdealRange | undefined {
  for (const r of Object.values(IDEAL_RANGES) as IdealRange[]) {
    if (!(r.measurementIds as readonly string[]).includes(id)) continue;
    if (style && !r.styles.includes(style)) continue;
    return r;
  }
  return undefined;
}

/**
 * The range that judges the same measurement for another throwing style: `r` itself when it covers
 * the style, otherwise its style-specific sibling (e.g. "hips-before-shoulders" → the forehand one).
 * Undefined when no range covers that style.
 */
export function rangeForStyle(r: IdealRange, style: ThrowStyle): IdealRange | undefined {
  return r.styles.includes(style) ? r : idealFor(r.measurementIds[0]!, style);
}

/** Phase a measurement belongs to, from the table (any style). */
export function idealPhaseOf(id: MeasurementId | string): IdealPhase | undefined {
  return idealFor(id)?.phase;
}

/** Number with its unit, plain text (e.g. "90°", "0.05 body heights", "80%"). */
export function formatIdealNumber(v: number, unit: MeasurementUnit): string {
  switch (unit) {
    case "deg":
      return `${v}°`;
    case "ms":
      return `${v} ms`;
    case "ratio":
      return `${Math.round(v * 100)}%`;
    case "bodyHeights":
      return `${v} body heights`;
    default:
      return String(v);
  }
}

function bandWords(b: Band, unit: MeasurementUnit): string {
  const f = (v: number) => formatIdealNumber(v, unit);
  if (b.min !== undefined && b.max !== undefined) return `${f(b.min)} to ${f(b.max)}`;
  if (b.min !== undefined) return `${f(b.min)} or more`;
  if (b.max !== undefined) return `${f(b.max)} or less`;
  return "any value";
}

/** "target 90° or more" — for evidence lines and review cards. */
export function describeTarget(r: IdealRange): string {
  return `target ${bandWords(r.target, r.unit)}`;
}

/** One line covering all three bands, e.g. "target 80° to 115°; watch 70° to 130°; outside that = fault". */
export function describeBands(r: IdealRange): string {
  return `target ${bandWords(r.target, r.unit)}; watch ${bandWords(r.watch, r.unit)}; outside that = fault`;
}

/** Plain words for where a value sits (no "good"/"bad" verdicts). */
export const VERDICT_WORDS: Record<IdealVerdict, string> = {
  target: "within the app's target range",
  watch: "just outside the target range (worth a look)",
  fault: "outside the app's watch range",
};
