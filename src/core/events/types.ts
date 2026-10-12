/**
 * Throw events in throw order. The owner's model of the sequence: the reach-back STARTS, the plant
 * foot lands (the plant initiates the throw), FULL reach-back usually comes just after plant (a very
 * small window), then the body pulls through (power pocket), release, follow-through.
 */
export const THROW_EVENT_TYPES = [
  "approach-start",
  "plant-foot-contact",
  "max-reach-back",
  "brace-established",
  "pelvis-rotation-start",
  "pelvis-rotation-peak",
  "torso-rotation-start",
  "arm-acceleration",
  "elbow-extension",
  "release",
  "follow-through",
] as const;

export type ThrowEventType = (typeof THROW_EVENT_TYPES)[number];

export const THROW_EVENT_LABELS: Record<ThrowEventType, string> = {
  "approach-start": "Approach start",
  "plant-foot-contact": "Plant-foot contact",
  "max-reach-back": "Full reach-back",
  "brace-established": "Brace established",
  "pelvis-rotation-start": "Pelvis rotation start",
  "pelvis-rotation-peak": "Peak pelvis rotation",
  "torso-rotation-start": "Torso rotation start",
  "arm-acceleration": "Upper-arm acceleration",
  "elbow-extension": "Elbow extension",
  release: "Release",
  "follow-through": "Follow-through",
};

export type EventStatus = "auto" | "manual" | "estimated" | "not-detected";
export type EventConfidence = "high" | "moderate" | "low";

export interface DetectedEvent {
  type: ThrowEventType;
  status: EventStatus;
  frame: number | null;
  timeMs: number | null;
  /** ± milliseconds. Never smaller than half a frame interval. */
  uncertaintyMs: number;
  confidence: EventConfidence;
  /** Plain-language explanation of how it was found (or why not). */
  note: string;
  /** e.g. "plant-foot-v1" or "manual". */
  detectorVersion: string;
}

/** detectorVersion of events the user owns: marked by hand, or cleared by hand. */
export const MANUAL_DETECTOR_VERSION = "manual";

/**
 * True when the user explicitly CLEARED this event (status "not-detected", but owned by the user).
 * Distinct from an event that was simply never found: a cleared event must not be re-estimated.
 */
export function isUserCleared(e: DetectedEvent | undefined): boolean {
  return !!e && e.status === "not-detected" && e.detectorVersion === MANUAL_DETECTOR_VERSION;
}
