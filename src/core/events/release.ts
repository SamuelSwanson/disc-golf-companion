/**
 * Release is NEVER auto-detected: the frame where the disc leaves the hand can't be seen from
 * body landmarks, and peak wrist speed is not the release frame. The user marks it.
 *
 * `suggestReleaseWindow` only returns a HINT — a frame range around the throwing-wrist speed
 * peak where the user may want to start looking. It is not an event and must not be stored or
 * used as one.
 */
import type { PoseFrame, ThrowSetup } from "../pose/types";
import { buildContext, type DetectOptions } from "./context";

export interface ReleaseWindowHint {
  kind: "hint";
  /** First and last PoseFrame.frameIndex of the suggested range (inclusive). */
  startFrame: number;
  endFrame: number;
  note: string;
}

export const RELEASE_HINT_PARAMS = { beforePeakMs: 40, afterPeakMs: 80 } as const;

export function suggestReleaseWindow(frames: PoseFrame[], setup: ThrowSetup, fps: number, opts: DetectOptions = {}): ReleaseWindowHint | null {
  if (!frames.length || !Number.isFinite(fps) || fps <= 0) return null;
  const ctx = buildContext(frames, setup, fps, opts);
  if (ctx.wristPeak === null) return null;
  const n = ctx.frames.length;
  const a = Math.max(0, ctx.wristPeak - Math.ceil((RELEASE_HINT_PARAMS.beforePeakMs * fps) / 1000));
  const b = Math.min(n - 1, ctx.wristPeak + Math.ceil((RELEASE_HINT_PARAMS.afterPeakMs * fps) / 1000));
  return {
    kind: "hint",
    startFrame: (ctx.frames[a] as PoseFrame).frameIndex,
    endFrame: (ctx.frames[b] as PoseFrame).frameIndex,
    note: "Hint only: release is usually near the fastest throwing-hand movement. Step through these frames and mark the frame the disc leaves the hand.",
  };
}
