export const THROW_EVENT_TYPES = [
  "approach-start",
  "plant-foot-contact",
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
