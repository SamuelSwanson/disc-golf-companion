/** Plain-language text for the Live Coach: views, setup corrections, "can't see" reasons, units. */
import { roleName, type BlockReason, type Framing, type JointRole, type LiveUnit, type LiveView, type SetupIssue, type Tempo } from "../../../core/live";

export const VIEW_LABEL: Record<LiveView, string> = {
  side: "Side view",
  rear: "From behind",
  front: "From the front",
};

/** Generic placement for each view (the drill adds its own detail). */
export const VIEW_PLACEMENT: Record<LiveView, string> = {
  side: "Phone to the side of your throwing line, at right angles to it, 5–8 m away, about hip height.",
  rear: "Phone behind you on your target line, looking toward the target, 5–8 m back, hip height or a little higher.",
  front: "Phone in front of you and off to one side, out of the disc's path, 5–8 m away, about hip height.",
};

/** Said when it's time to move the phone to this view (MOVE_PHONE is shown). */
export const MOVE_PHONE_SAY: Record<LiveView, string> = {
  side: "Move the phone to your side.",
  rear: "Move the phone behind you.",
  front: "Move the phone in front.",
};

/** Shown when it's time to move the phone to this view. */
export const MOVE_PHONE: Record<LiveView, string> = {
  side: "Now move the phone to your side, at right angles to your throwing line.",
  rear: "Now move the phone behind you, looking down your target line.",
  front: "Now move the phone in front of you, off to one side and out of the disc's path.",
};

export const SAFETY_LINE =
  "Keep the phone out of the disc's line. These drills are dry reps; if you do throw, use a net or throw away from the phone.";

export type Facing = "toward" | "away" | "unclear";

/**
 * Setup corrections. `shift-image-*` are in RAW camera image terms; turning them into "your
 * left/right" needs to know which way the person faces (a person facing the camera has the raw
 * image's right on their LEFT). When that's unclear we point at the arrow on screen instead.
 */
export function setupText(issue: SetupIssue, facing: Facing, framing: Framing = "full-body", hiddenRole: JointRole | null = null): { say: string; show: string } {
  // The voice says what to do in a few words; the reason is on the screen (issue #53).
  const span = framing === "upper-body" ? "head and hips" : framing === "lower-body" ? "hips and feet" : "whole body";
  switch (issue) {
    case "no-person":
      return { say: "Step into the picture.", show: "Step into the picture" };
    case "too-close":
      return { say: "Move the phone back.", show: `Too close: move the phone back until your ${span} fit` };
    case "too-far":
      return { say: "Move the phone closer.", show: `Too far: move the phone closer, keeping your ${span} in the picture` };
    case "head-cut":
      return { say: "Tilt the phone up.", show: "Head cut off: tilt the phone up, or move it back" };
    case "hips-cut":
      return framing === "lower-body"
        ? { say: "Tilt the phone up.", show: "Hips cut off: tilt the phone up, or move it back" }
        : { say: "Tilt the phone down.", show: "Hips cut off: tilt the phone down, or move it back" };
    case "part-hidden": {
      const part = hiddenRole ? roleName(hiddenRole) : "arm";
      return { say: "Turn a little toward me.", show: `Can't see your ${part}: turn a little toward the phone` };
    }
    case "feet-cut":
      return { say: "Tilt the phone down.", show: "Feet cut off: tilt the phone down, or move it back" };
    case "shift-image-left":
    case "shift-image-right": {
      const toImageRight = issue === "shift-image-right";
      if (facing === "unclear") return { say: "Follow the arrow.", show: "Move to the middle: follow the arrow" };
      // Facing the camera: image-right is the person's left. Back to the camera: image-right is their right.
      const theirLeft = facing === "toward" ? toImageRight : !toImageRight;
      const side = theirLeft ? "left" : "right";
      return { say: `Step to your ${side}.`, show: `Step to your ${side}` };
    }
    case "low-visibility":
      return { say: "Find more light.", show: "Hard to see you: more light, or a plainer background, helps" };
    case "target-mismatch":
      return { say: "Check the target side.", show: "Target side looks swapped — check the setting" };
  }
}

export const REASON_TEXT: Record<BlockReason, string> = {
  "not-visible": "Can't see the body points it needs",
  turned: "Chest turned away from the camera",
  "arm-toward-camera": "Upper arm points at the camera",
  "no-target": "Target side not set",
  "no-scale": "Can't judge your size yet",
  "wrong-view": "Not visible from this view",
  "direction-unclear": "Can't tell the foot's direction",
  "fps-too-low": "Too few frames per second to time this",
  "no-plant": "No clear plant moment",
  "no-hip-turn": "No clear hip turn",
  "too-noisy": "Tracking too jittery to time this",
  "out-of-frame": "Out of the picture",
  "no-event": "Didn't see that moment",
  "too-short": "Too short to judge",
  tempo: "Not judged at this tempo",
};

export function formatValue(value: number | null, unit: LiveUnit): string {
  if (value === null || !Number.isFinite(value)) return "–";
  switch (unit) {
    case "deg":
      return `${Math.round(value)}°`;
    case "ms":
      return `${value > 0 ? "+" : ""}${Math.round(value)} ms`;
    case "bh":
      return value.toFixed(2);
    case "ratio":
      return value.toFixed(2);
    case "deg/s":
      return `${Math.round(value)}°/s`;
    case "bh/s":
      return value.toFixed(2) + "/s";
    case "count":
      return String(Math.round(value));
  }
}

export const STATUS_WORD = { pass: "Good", warn: "Close", fail: "Fix", unknown: "Can't see" } as const;

export const TEMPO_LABEL: Record<Tempo, string> = { slow: "Slow", medium: "Medium", game: "Game speed" };

/** The "Free reps" switch on coached-sequence drills. */
export const FREE_REPS_TEXT = {
  label: "Free reps",
  on: "On: the coach doesn't call the steps. Do whole reps at your own pace and get one tip after each rep.",
  off: "Off: the coach calls each step and waits for you to do it.",
} as const;

/** How a saved session was coached, in plain words. */
export function modeText(m: { freeReps: boolean; tempo: Tempo | null }): string {
  if (m.freeReps) return "Free reps";
  return m.tempo ? `Steps called · ${TEMPO_LABEL[m.tempo].toLowerCase()}` : "Counted reps";
}
export const TEMPO_HELP: Record<Tempo, string> = {
  slow: "Calls every step, with a pause after each one.",
  medium: "Calls every step, timed to land as you finish the last one.",
  game: "Calls only the first step; you do the rest at full speed and get feedback after.",
};
