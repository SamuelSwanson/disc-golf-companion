import { MIN_RELIABLE_VISIBILITY, type PoseFrame } from "../../../core/pose/types";

/** Pose frame with `frameIndex === index`. Fast path when frames are dense and ordered. */
export function frameAt(frames: readonly PoseFrame[], index: number): PoseFrame | undefined {
  const direct = frames[index];
  if (direct && direct.frameIndex === index) return direct;
  return frames.find((f) => f.frameIndex === index);
}

/** Total frames covered by pose data (max frameIndex + 1). */
export function poseFrameCount(frames: readonly PoseFrame[]): number {
  let max = -1;
  for (const f of frames) if (f.frameIndex > max) max = f.frameIndex;
  return max + 1;
}

/** Body landmarks that matter for throwing analysis (shoulders to feet; face ignored). */
const KEY_LANDMARKS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];

export type FrameQuality = "good" | "partial" | "missing" | "none";

/** good: ≥ 75 % of key landmarks reliably visible; partial: some; missing: no person; none: not analysed. */
export function frameQuality(frame: PoseFrame | undefined): FrameQuality {
  if (!frame) return "none";
  if (!frame.landmarks) return "missing";
  let ok = 0;
  for (const i of KEY_LANDMARKS) if ((frame.landmarks[i]?.visibility ?? 0) >= MIN_RELIABLE_VISIBILITY) ok++;
  const frac = ok / KEY_LANDMARKS.length;
  if (frac >= 0.75) return "good";
  if (frac > 0) return "partial";
  return "missing";
}

export interface QualityRun {
  start: number;
  /** Exclusive. */
  end: number;
  level: FrameQuality;
}

/** Run-length encode per-frame quality for the timeline strip. */
export function qualityRuns(frames: readonly PoseFrame[], frameCount: number): QualityRun[] {
  const byIndex = new Map<number, PoseFrame>();
  for (const f of frames) byIndex.set(f.frameIndex, f);
  const runs: QualityRun[] = [];
  for (let i = 0; i < frameCount; i++) {
    const level = frameQuality(byIndex.get(i));
    const last = runs[runs.length - 1];
    if (last && last.level === level) last.end = i + 1;
    else runs.push({ start: i, end: i + 1, level });
  }
  return runs;
}
