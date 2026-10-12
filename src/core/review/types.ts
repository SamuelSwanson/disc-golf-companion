/**
 * CONTRACT for the guided review ("pause on key moments") and on-video flags.
 * Producer: src/core/review/build.ts. Consumers: review UI, phase strip, player overlay.
 */
import type { CoachingResult } from "../coaching/types";
import type { DetectedEvent, EventStatus, ThrowEventType } from "../events/types";
import type { Measurement } from "../measurements/types";
import type { PoseFrame, ThrowSetup } from "../pose/types";

/**
 * Phases shown in the phase strip, in throw order. Owner's model: the reach-back starts, the plant
 * foot lands and initiates the throw, FULL reach-back comes just after plant, then the pull through
 * (power pocket), release and follow-through. The strip re-sorts by actual frame when known.
 */
export const THROW_PHASES = ["plant", "reach-back", "power-pocket", "release", "follow-through"] as const;
export type ThrowPhase = (typeof THROW_PHASES)[number];

export const THROW_PHASE_LABELS: Record<ThrowPhase, string> = {
  plant: "Plant",
  "reach-back": "Full reach-back",
  "power-pocket": "Power pocket",
  release: "Release",
  "follow-through": "Follow-through",
};

/**
 * The ONE place that says which event the user edits for each moment ("Set to current frame",
 * "Reset to automatic", "Clear"). Power pocket falls back to elbow-extension for display when
 * arm-acceleration is missing, but edits always go to arm-acceleration. Follow-through uses the
 * marked follow-through event when there is one, else an approximation shortly after release.
 */
export const MOMENT_EVENT: Record<ThrowPhase, ThrowEventType> = {
  plant: "plant-foot-contact",
  "reach-back": "max-reach-back",
  "power-pocket": "arm-acceleration",
  release: "release",
  "follow-through": "follow-through",
};

/**
 * Deliberately NOT "good/bad": thresholds are unvalidated heuristics.
 * - worth-a-look: a rule fired on this phase
 * - nothing-flagged: measured, no rule fired
 * - unclear: couldn't measure reliably (occlusion, view, low fps)
 * - not-marked: the anchoring event isn't marked/detected yet
 */
export type MomentFlag = "worth-a-look" | "nothing-flagged" | "unclear" | "not-marked";

export const MOMENT_FLAG_LABELS: Record<MomentFlag, string> = {
  "worth-a-look": "Worth a look",
  "nothing-flagged": "Nothing flagged",
  unclear: "Couldn't see clearly",
  "not-marked": "Not marked yet",
};

/**
 * Drawing instructions for the skeleton overlay. Landmark indices are MediaPipe (LM).
 * `frames` (optional, inclusive): draw the annotation exactly while the video is within these
 * frames (e.g. the throwing arm only while it is near full reach-back) instead of around the
 * moment's frame.
 */
export type OverlayAnnotation =
  | { kind: "highlight"; landmarks: number[]; tone: MomentFlag; frames?: [number, number] }
  | { kind: "angle-arc"; a: number; b: number; c: number; label: string; tone: MomentFlag }
  | { kind: "marker"; landmark: number; text: string; tone: MomentFlag }
  /** A solid line between two landmarks (e.g. heel → toe of the plant foot). */
  | { kind: "segment"; from: number; to: number; label?: string; tone: MomentFlag }
  /**
   * A dashed reference line through a landmark at an angle in the picture (0° = horizontal, + =
   * clockwise on screen), e.g. "perpendicular to the target line" in a rear view.
   */
  | { kind: "guide-line"; through: number; angleDeg: number; label: string; tone: MomentFlag };

export interface ReviewMoment {
  id: string;
  phase: ThrowPhase;
  title: string;
  /** Frame to pause on; null when the phase can't be located. */
  frame: number | null;
  eventType: ThrowEventType | null;
  eventStatus: EventStatus | null;
  flag: MomentFlag;
  /** One plain-language sentence for the card header. */
  headline: string;
  /** Short bullet points (measured values in plain words, caveats). */
  details: string[];
  observationIds: string[];
  drillIds: string[];
  measurementIds: string[];
  annotations: OverlayAnnotation[];
  /** Text to read aloud (headline + key detail, no symbols/units abbreviations). */
  narration: string;
}

export interface ReviewInput {
  setup: ThrowSetup;
  fps: number;
  frames: PoseFrame[];
  events: DetectedEvent[];
  measurements: Measurement[];
  coaching: CoachingResult | null;
}
