// CONTRACT (owned by the events/measurements agent): signature must stay as-is.
import type { PoseFrame, ThrowSetup } from "../pose/types";
import { THROW_EVENT_TYPES, type DetectedEvent, type ThrowEventType } from "./types";
import { buildContext, indexOfFrame, type DetectOptions } from "./context";
import { notDetected } from "./common";
import { detectPlantFoot } from "./plantFoot";
import { detectArmAcceleration, detectElbowExtension } from "./armEvents";
import { detectRotationEvents } from "./rotationEvents";
import { detectMaxReachBack } from "./reachBack";

export type { DetectOptions } from "./context";
export { suggestReleaseWindow, type ReleaseWindowHint } from "./release";
export { PLANT_PARAMS } from "./plantFoot";
export { REACH_BACK_PARAMS, reachBackWindow } from "./reachBack";

const NOT_IMPLEMENTED_VERSION = "none-v1";

const NOT_IMPLEMENTED: Partial<Record<ThrowEventType, string>> = {
  "approach-start":
    "Not detected automatically: the start of the run-up has no reliable visual signature yet. Mark it manually if needed.",
  "brace-established":
    "Not detected automatically: 'brace' (the plant leg firming up) can't yet be told apart from simple standing in 2D. Mark it manually if needed.",
  release:
    "Release is never detected automatically — the fastest hand movement is not the moment the disc leaves the hand. Please step through the frames and mark release manually.",
  "follow-through":
    "Not detected automatically: follow-through has no clear end point in 2D tracking. Mark it manually if needed.",
};

/**
 * Automatic event detection. Returns one DetectedEvent per event type it attempted,
 * using status "not-detected" when evidence is insufficient. Never fabricates timestamps.
 *
 * This entry point has no aspect-ratio input, so motion is measured as if the video were
 * square (aspect = 1). For landscape/portrait video, sideways speeds are mis-scaled; the
 * affected events say so and plant-foot confidence is capped at "moderate". Prefer
 * `detectEventsWithOptions(frames, setup, fps, { aspect: width / height })`.
 */
export function detectEvents(frames: PoseFrame[], setup: ThrowSetup, fps: number): DetectedEvent[] {
  return detectEventsWithOptions(frames, setup, fps, {});
}

/** Same as detectEvents, with the video aspect ratio and any manually marked anchor events. */
export function detectEventsWithOptions(frames: PoseFrame[], setup: ThrowSetup, fps: number, opts: DetectOptions): DetectedEvent[] {
  const result = new Map<ThrowEventType, DetectedEvent>();
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : NaN;

  for (const [type, note] of Object.entries(NOT_IMPLEMENTED) as [ThrowEventType, string][]) {
    result.set(type, notDetected(type, safeFps, note, NOT_IMPLEMENTED_VERSION));
  }

  if (Number.isNaN(safeFps) || frames.length === 0) {
    const why = Number.isNaN(safeFps) ? "Not detected: the video frame rate is unknown." : "Not detected: no pose frames were analysed.";
    for (const t of THROW_EVENT_TYPES) if (!result.has(t)) result.set(t, notDetected(t, safeFps, why, NOT_IMPLEMENTED_VERSION));
    return THROW_EVENT_TYPES.map((t) => result.get(t) as DetectedEvent);
  }

  const ctx = buildContext(frames, setup, safeFps, opts);
  const plant = detectPlantFoot(ctx);
  result.set("plant-foot-contact", plant.event);

  const manualPlant = ctx.manualEvents.find((e) => e.type === "plant-foot-contact" && e.status === "manual" && e.frame !== null);
  const anchor = manualPlant ? indexOfFrame(ctx.frames, manualPlant.frame as number) : plant.index;

  const armAccel = detectArmAcceleration(ctx, anchor);
  result.set("arm-acceleration", armAccel);
  result.set("elbow-extension", detectElbowExtension(ctx, anchor));
  // Full reach-back: searched around the plant anchor, ending at the arm acceleration in use
  // (a hand-marked one wins) or a hand-marked release. A hand-marked full reach-back itself is
  // kept by the caller (user-owned events are never overwritten); the estimate returned here is
  // what "Reset to automatic" goes back to.
  const manualArm = ctx.manualEvents.find((e) => e.type === "arm-acceleration" && e.status === "manual" && e.frame !== null);
  result.set("max-reach-back", detectMaxReachBack(ctx, anchor, manualArm ?? armAccel));
  for (const e of detectRotationEvents(ctx, anchor)) result.set(e.type, e);

  return THROW_EVENT_TYPES.map((t) => result.get(t) ?? notDetected(t, safeFps, "Not detected.", NOT_IMPLEMENTED_VERSION));
}
