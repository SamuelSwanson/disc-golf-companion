import { MANUAL_DETECTOR_VERSION, THROW_EVENT_TYPES, type DetectedEvent, type ThrowEventType } from "../../../core/events/types";
import type { PoseFrame } from "../../../core/pose/types";
import { frameToMs, halfFrameMs } from "./frameMath";
import { frameAt } from "./poseFrames";

export const MANUAL_DETECTOR = MANUAL_DETECTOR_VERSION;

/** Placeholder for an event that has no value yet. */
export function emptyEvent(type: ThrowEventType, note = "Not marked yet."): DetectedEvent {
  return { type, status: "not-detected", frame: null, timeMs: null, uncertaintyMs: 0, confidence: "low", note, detectorVersion: "none" };
}

/** True when the user owns this event (marked or cleared by hand), so auto-detection must not overwrite it. */
export function isUserOwned(e: DetectedEvent | undefined): boolean {
  return !!e && (e.status === "manual" || e.detectorVersion === MANUAL_DETECTOR);
}

/** One event per THROW_EVENT_TYPES entry, in canonical order. Unknown types are dropped. */
export function completeEvents(events: readonly DetectedEvent[]): DetectedEvent[] {
  const byType = new Map<ThrowEventType, DetectedEvent>();
  for (const e of events) {
    if ((THROW_EVENT_TYPES as readonly string[]).includes(e.type) && !byType.has(e.type)) byType.set(e.type, e);
  }
  return THROW_EVENT_TYPES.map((t) => byType.get(t) ?? emptyEvent(t));
}

/** Presentation time for a frame: the pose frame's recorded time if available, else frame/fps. */
export function eventTimeMs(frame: number, fps: number, frames: readonly PoseFrame[]): number {
  return frameAt(frames, frame)?.timeMs ?? frameToMs(frame, fps);
}

export function manualEvent(type: ThrowEventType, frame: number, fps: number, frames: readonly PoseFrame[]): DetectedEvent {
  return {
    type,
    status: "manual",
    frame,
    timeMs: eventTimeMs(frame, fps, frames),
    uncertaintyMs: halfFrameMs(fps),
    confidence: "high",
    note: "Marked by you.",
    detectorVersion: MANUAL_DETECTOR,
  };
}

export function clearedEvent(type: ThrowEventType): DetectedEvent {
  return { ...emptyEvent(type, "Cleared by you."), detectorVersion: MANUAL_DETECTOR };
}

/** Auto results for every type the user hasn't taken over. */
export function mergeAutoWithUser(auto: readonly DetectedEvent[], current: readonly DetectedEvent[]): DetectedEvent[] {
  const autoFull = completeEvents(auto);
  const cur = completeEvents(current);
  return autoFull.map((a, i) => (isUserOwned(cur[i]) ? cur[i]! : a));
}

/**
 * Re-express events after the confirmed fps changes. A frame marked at the old rate was shown
 * at seek time (frame + 0.5) / oldFps, so it maps to the frame containing that moment.
 */
export function retimeEvents(
  events: readonly DetectedEvent[],
  oldFps: number | null,
  newFps: number,
  frames: readonly PoseFrame[],
): DetectedEvent[] {
  return events.map((e) => {
    if (e.frame == null) return e;
    const frame = oldFps ? Math.floor(((e.frame + 0.5) * newFps) / oldFps) : e.frame;
    const timeMs = eventTimeMs(frame, newFps, frames);
    const uncertaintyMs = e.status === "manual" ? halfFrameMs(newFps) : Math.max(e.uncertaintyMs, halfFrameMs(newFps));
    return { ...e, frame, timeMs, uncertaintyMs };
  });
}

export const PROMINENT_EVENTS: readonly ThrowEventType[] = ["plant-foot-contact", "release"];

export const EVENT_GUIDANCE: Partial<Record<ThrowEventType, string>> = {
  "plant-foot-contact":
    "Step frame by frame and mark the first frame where the front (plant) foot is clearly on the ground and has stopped sliding forward.",
  release: "Step frame by frame and mark the first frame the disc has clearly left the hand.",
  "approach-start": "The first frame of the run-up or first step toward the target.",
  "brace-established": "The plant leg stops flexing and the front side is firm.",
  "max-reach-back": "Just after the plant foot lands: the frame where the throwing hand is furthest back, before the pull through.",
  "arm-acceleration": "The start of the pull: the throwing arm begins to speed up toward the target (the power pocket).",
  "elbow-extension": "The throwing elbow reaches its straightest point before release.",
  "follow-through": "The throwing arm has finished decelerating after release.",
};

export const STATUS_TEXT: Record<DetectedEvent["status"], string> = {
  auto: "Auto",
  manual: "Manual",
  estimated: "Estimated",
  "not-detected": "Not detected",
};

export const STATUS_COLOR: Record<DetectedEvent["status"], string> = {
  auto: "var(--ev-auto)",
  manual: "var(--ev-manual)",
  estimated: "var(--ev-estimated)",
  "not-detected": "var(--q-insufficient)",
};

/** Short glyph used alongside colour so status is never colour-only. */
export const STATUS_GLYPH: Record<DetectedEvent["status"], string> = {
  auto: "A",
  manual: "M",
  estimated: "E",
  "not-detected": "–",
};
