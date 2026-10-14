import type { CameraView } from "../pose/types";

/** Measurement-quality labels shown to users. Separate from coaching confidence. */
export type Quality = "high" | "moderate" | "low" | "insufficient";

export type MeasurementKind = "measured-2d" | "estimate" | "manual" | "imported";

export type MeasurementUnit = "deg" | "ms" | "ratio" | "px" | "bodyHeights" | "normalized";

export interface Measurement {
  /** Stable id, e.g. "elbow-angle-at-release". Rules refer to measurements by this id. */
  id: string;
  label: string;
  value: number | null;
  unit: MeasurementUnit;
  kind: MeasurementKind;
  quality: Quality;
  /** Plain-language reasons for the quality rating. */
  qualityReasons: string[];
  /** Key into docs/MEASUREMENTS.md describing how it is calculated. */
  methodId: string;
  view: CameraView;
  /** Frame (or range) the value was taken from, for "jump to frame" in the UI. */
  frameRange: [number, number] | null;
  /**
   * ± uncertainty of the value in its own unit, when known (timing intervals: the combined
   * uncertainty of both events in ms, from the capture frame rate and how each event was found).
   */
  uncertaintyMs?: number;
}
