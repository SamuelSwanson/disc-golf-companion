import type { CameraView } from "../pose/types";
import type { MeasurementUnit } from "./types";

/**
 * Catalog of measurement IDs. Measurement calculators PRODUCE these ids; coaching rules and
 * drills REFER to them. Add new entries here rather than inventing ids elsewhere.
 * `views` = camera views where the measurement is meaningful. Each methodId must be
 * documented in docs/MEASUREMENTS.md.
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
  "plant-foot-drift": { label: "Plant-foot movement after contact (plant → release)", unit: "bodyHeights", views: ["side", "rear"] },
  "head-drift": { label: "Head movement toward target, plant → release", unit: "bodyHeights", views: ["side"] },
  "reach-back-wrist-distance": { label: "Max reach-back: wrist distance behind hips", unit: "bodyHeights", views: ["side"] },
  // Rotation proxies (estimates — rear/front views only)
  "shoulder-width-ratio-at-plant": { label: "Apparent shoulder width ÷ hip width at plant (rotation proxy)", unit: "ratio", views: ["rear", "front-oblique"] },
  // Timing intervals
  "interval-plant-to-release": { label: "Plant-foot contact → release", unit: "ms", views: ["side", "rear", "front-oblique", "other"] },
  "interval-plant-to-brace": { label: "Plant-foot contact → brace", unit: "ms", views: ["side", "rear", "front-oblique", "other"] },
  "interval-plant-to-pelvis-start": { label: "Plant-foot contact → pelvis rotation start", unit: "ms", views: ["rear", "front-oblique", "side"] },
  "interval-pelvis-to-torso-start": { label: "Pelvis rotation start → torso rotation start", unit: "ms", views: ["rear", "front-oblique", "side"] },
  "interval-torso-to-arm": { label: "Torso rotation start → upper-arm acceleration", unit: "ms", views: ["rear", "front-oblique", "side"] },
  "interval-arm-to-release": { label: "Upper-arm acceleration → release", unit: "ms", views: ["side", "rear", "front-oblique", "other"] },
  "interval-elbow-to-release": { label: "Elbow extension → release", unit: "ms", views: ["side", "rear", "front-oblique", "other"] },
  // Data quality
  "pose-detection-rate": { label: "Frames with a detected person", unit: "ratio", views: ["side", "rear", "front-oblique", "other"] },
} as const satisfies Record<string, { label: string; unit: MeasurementUnit; views: readonly CameraView[] }>;

export type MeasurementId = keyof typeof MEASUREMENT_CATALOG;
