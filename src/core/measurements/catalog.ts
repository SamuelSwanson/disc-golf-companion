import type { CameraView } from "../pose/types";
import type { Measurement, MeasurementUnit } from "./types";

/**
 * Catalog of measurement IDs. Measurement calculators PRODUCE these ids; coaching rules and
 * drills REFER to them. Add new entries here rather than inventing ids elsewhere.
 * `views` = camera views where the measurement is meaningful. Each methodId must be
 * documented in docs/MEASUREMENTS.md.
 * `span: true` = the value describes a SPAN of frames (its frameRange start → end), not a single
 * frame; the timeline and tempo bar draw it as a shaded, labelled span (see isSpanMeasurement).
 * `shortLabel` = the few words shown on that span.
 */
export const MEASUREMENT_CATALOG = {
  // Posture / joint (2D, image plane)
  "elbow-angle-at-release": { label: "Throwing-arm elbow angle at release", unit: "deg", views: ["side", "rear", "front-oblique"] },
  "max-elbow-extension": { label: "Max throwing-arm elbow extension (plant → release)", unit: "deg", views: ["side", "rear", "front-oblique"] },
  "torso-lean-at-plant": { label: "Torso lean from vertical at plant", unit: "deg", views: ["side"] },
  "torso-lean-at-release": { label: "Torso lean from vertical at release", unit: "deg", views: ["side"] },
  "plant-knee-angle-at-plant": { label: "Plant-leg knee angle at plant", unit: "deg", views: ["side"] },
  "plant-knee-angle-at-release": { label: "Plant-leg knee angle at release", unit: "deg", views: ["side"] },
  "plant-knee-flex-change": { label: "Plant-knee angle change, plant → release (− = more bend)", unit: "deg", views: ["side"] },
  "stride-length": { label: "Final stride length (ankle to ankle at plant)", unit: "bodyHeights", views: ["side"] },
  "plant-foot-drift": { label: "Plant-foot movement after contact (plant → release)", unit: "bodyHeights", views: ["side", "rear"], span: true, shortLabel: "Plant → release" },
  // Plant-foot orientation (estimates). 90° = foot perpendicular to the target line; > 90° = toe
  // turned away from the target ("closed"); < 90° = toe turned toward the target ("open").
  "plant-foot-angle-at-plant": { label: "Plant-foot angle to the target line during the brace (90° = perpendicular)", unit: "deg", views: ["rear", "front-oblique", "side"] },
  "plant-foot-rotation-after-plant": { label: "Plant-foot turn toward the target, plant → release (+ = toe turned toward the target)", unit: "deg", views: ["rear", "front-oblique"] },
  "head-drift": { label: "Head movement toward target, plant → release", unit: "bodyHeights", views: ["side"] },
  "reach-back-wrist-distance": { label: "Max reach-back: wrist distance behind hips", unit: "bodyHeights", views: ["side"] },
  "reach-back-hold-time": { label: "Time the throwing hand stays near full reach-back", unit: "ms", views: ["side"], span: true, shortLabel: "Reach-back hold" },
  // Upper-arm angles in the power pocket (2D projections of 3D angles — estimates; best from the rear)
  "shoulder-arm-angle-power-pocket": { label: "Upper arm vs shoulder line in the power pocket (shoulder collapse)", unit: "deg", views: ["rear", "front-oblique", "side"] },
  "min-shoulder-arm-angle-pull": { label: "Smallest upper arm vs shoulder line angle during the pull", unit: "deg", views: ["rear", "front-oblique", "side"] },
  "arm-torso-angle-power-pocket": { label: "Upper arm vs torso in the power pocket (elbow up and away)", unit: "deg", views: ["rear", "front-oblique", "side"] },
  "min-arm-torso-angle-pull": { label: "Smallest upper arm vs torso angle during the pull", unit: "deg", views: ["rear", "front-oblique", "side"] },
  // WINDOW (multi-frame) measurements — statistics over a span of frames anchored on events, so an
  // event that is a frame or two off barely changes them (docs/MEASUREMENTS.md §5, windows.ts).
  "shoulder-arm-angle-pull-median": { label: "Upper arm vs shoulder line, typical value over the late pull (median)", unit: "deg", views: ["rear", "front-oblique", "side"], span: true, shortLabel: "Late pull" },
  "shoulder-arm-angle-pull-in-range": { label: "Share of the late pull with the upper arm at or past the target angle to the shoulder line", unit: "ratio", views: ["rear", "front-oblique", "side"], span: true, shortLabel: "Late pull" },
  "arm-torso-angle-pull-median": { label: "Upper arm vs torso, typical value over the late pull (median)", unit: "deg", views: ["rear", "front-oblique", "side"], span: true, shortLabel: "Late pull" },
  "elbow-ahead-share-pull": { label: "Share of the late pull with the throwing elbow ahead of the chest (toward the target)", unit: "ratio", views: ["side"], span: true, shortLabel: "Elbow ahead?" },
  "plant-foot-slide-early": { label: "Plant-foot slide in the 150 ms after landing", unit: "bodyHeights", views: ["side", "rear"], span: true, shortLabel: "Brace (foot)" },
  "plant-foot-turn-early": { label: "Plant-foot turn toward the target in the 150 ms after landing (+ = toe turned toward the target)", unit: "deg", views: ["rear", "front-oblique"], span: true, shortLabel: "Brace (foot turn)" },
  "plant-knee-give-early": { label: "Extra plant-knee bend in the 150 ms after landing (− = the knee bent more)", unit: "deg", views: ["side"], span: true, shortLabel: "Brace (knee)" },
  "head-sway-throw": { label: "Head movement range across the throw (plant → release)", unit: "bodyHeights", views: ["side", "rear"], span: true, shortLabel: "Head range" },
  "follow-through-sway": { label: "Head sway while holding the finish after release", unit: "bodyHeights", views: ["side", "rear"], span: true, shortLabel: "Finish hold" },
  "hip-shoulder-separation-lag": { label: "Hips → shoulders turning delay, from the whole turn (+ = shoulders follow the hips)", unit: "ms", views: ["rear", "front-oblique"], span: true, shortLabel: "Hips → shoulders" },
  // Angles at the key positions (issue #61). Turns: 0° = the line side-on (along the target line),
  // 90° = square to the target, − = coiled past side-on (body-turn-v1).
  "elbow-angle-at-reach-back": { label: "Throwing-arm elbow angle at full reach-back", unit: "deg", views: ["side", "rear", "front-oblique"] },
  "shoulder-turn-at-reach-back": { label: "Shoulder turn toward the target at full reach-back (0° = side-on, − = coiled past it)", unit: "deg", views: ["rear", "front-oblique", "side"] },
  "hip-turn-at-reach-back": { label: "Hip turn toward the target at full reach-back (0° = side-on, − = coiled past it)", unit: "deg", views: ["rear", "front-oblique", "side"] },
  "hip-shoulder-separation-at-plant": { label: "Hips turned ahead of the shoulders at plant (+ = hips more open)", unit: "deg", views: ["rear", "front-oblique", "side"] },
  "plant-knee-angle-at-finish": { label: "Plant-leg knee angle at the finish", unit: "deg", views: ["side"] },
  "hips-over-plant-foot-at-finish": { label: "Hips over the plant foot at the finish (plant ankle → hips from vertical, + = toward the target)", unit: "deg", views: ["side"] },
  // Rotation proxies (estimates — rear/front views only)
  "shoulder-width-ratio-at-plant": { label: "Apparent shoulder width ÷ hip width at plant (rotation proxy)", unit: "ratio", views: ["rear", "front-oblique"] },
  // Timing intervals
  "interval-plant-to-release": { label: "Plant-foot contact → release", unit: "ms", views: ["side", "rear", "front-oblique", "other"] },
  "interval-plant-to-brace": { label: "Plant-foot contact → brace", unit: "ms", views: ["side", "rear", "front-oblique", "other"] },
  "interval-plant-to-reach-back": { label: "Plant-foot contact → full reach-back (+ = full reach-back after plant)", unit: "ms", views: ["side", "rear", "front-oblique", "other"] },
  // Hips fire = pelvis rotation start. Owner's model: at or just after plant, together with full reach-back.
  "interval-plant-to-pelvis-start": { label: "Plant-foot contact → hips fire (− = hips fired before plant)", unit: "ms", views: ["rear", "front-oblique", "side"] },
  "interval-reach-back-to-pelvis-start": { label: "Full reach-back → hips fire (+ = hips fired after reach-back)", unit: "ms", views: ["side", "rear", "front-oblique"] },
  "interval-pelvis-start-to-power-pocket": { label: "Hips fire → power pocket", unit: "ms", views: ["side", "rear", "front-oblique"] },
  "interval-pelvis-to-torso-start": { label: "Hips fire (pelvis rotation start) → torso rotation start", unit: "ms", views: ["rear", "front-oblique", "side"] },
  "interval-torso-to-arm": { label: "Torso rotation start → upper-arm acceleration", unit: "ms", views: ["rear", "front-oblique", "side"] },
  "interval-arm-to-release": { label: "Upper-arm acceleration → release", unit: "ms", views: ["side", "rear", "front-oblique", "other"] },
  "interval-elbow-to-release": { label: "Elbow extension → release", unit: "ms", views: ["side", "rear", "front-oblique", "other"] },
  // Data quality
  "pose-detection-rate": { label: "Frames with a detected person", unit: "ratio", views: ["side", "rear", "front-oblique", "other"] },
} as const satisfies Record<string, CatalogEntry>;

export interface CatalogEntry {
  label: string;
  unit: MeasurementUnit;
  views: readonly CameraView[];
  /** The value describes a span of frames (frameRange start → end), drawn as a shaded span. */
  span?: boolean;
  /** Short text for the drawn span. */
  shortLabel?: string;
}

export type MeasurementId = keyof typeof MEASUREMENT_CATALOG;

/** Catalog entry for any id (undefined for ids not in the catalog). */
export function catalogEntry(id: string): CatalogEntry | undefined {
  return (MEASUREMENT_CATALOG as Record<string, CatalogEntry>)[id];
}

/**
 * True when a measurement should be drawn as a SPAN of frames: its catalog entry says `span: true`,
 * it has a usable value and its frameRange covers more than one frame. Generic: any future
 * multi-frame check marked `span: true` in the catalog is drawn automatically.
 */
export function isSpanMeasurement(m: Pick<Measurement, "id" | "value" | "quality" | "frameRange">): boolean {
  if (!catalogEntry(m.id)?.span) return false;
  if (m.value === null || !Number.isFinite(m.value) || m.quality === "insufficient") return false;
  return !!m.frameRange && Number.isFinite(m.frameRange[0]) && Number.isFinite(m.frameRange[1]) && m.frameRange[0] !== m.frameRange[1];
}
