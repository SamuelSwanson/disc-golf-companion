/**
 * Measures one buffered test throw with the Video Analysis pipeline, in two steps:
 * 1. poseThrow: pose on every buffered frame (full model, in its own worker). Slow; done once.
 * 2. measureThrow: events → measurements → coaching → score for a given setup. Cheap, so it is
 *    re-run when the thrower's hand / style / target side turns out different.
 */
import type { CoachingResult } from "../../../core/coaching/types";
import type { DetectedEvent } from "../../../core/events/types";
import type { Measurement } from "../../../core/measurements/types";
import type { PoseFrame, ThrowSetup } from "../../../core/pose/types";
import { scoreThrow, type ThrowScore } from "../../../core/session";
import { whipScore, type WhipResult } from "../../../core/whip";
import { deriveResults, safeDetect } from "../../video-analysis/lib/analysisState";
import type { PoseDetector } from "../../../video/detector";
import { estimateFpsFromMediaTimes, median } from "../../../video/fps";
import type { BufferedFrame } from "../../../video/frameRing";
import { detectionRateOf, processFrames } from "../../../video/pipeline";

export interface PosedThrow {
  frames: PoseFrame[];
  /** Camera frame rate of the buffered frames. */
  fps: number;
  detectionRate: number;
}

export interface MeasuredThrow {
  setup: ThrowSetup;
  events: DetectedEvent[];
  measurements: Measurement[];
  coaching: CoachingResult | null;
  score: ThrowScore;
  /** How whip-like the throw was: an estimate from one camera (issue #65). */
  whip: WhipResult;
  errors: string[];
}

/** Media times are usable when every frame has one and they only go up (a looped clip jumps back to 0). */
function mediaTimesUsable(frames: readonly BufferedFrame[]): boolean {
  return frames.every((f, i) => f.mediaTimeS !== null && (i === 0 || f.mediaTimeS > frames[i - 1]!.mediaTimeS!));
}

/** Frame rate from camera media times, else from the frame clock. */
export function bufferedFps(frames: readonly BufferedFrame[]): number | null {
  const fromMedia = mediaTimesUsable(frames) ? estimateFpsFromMediaTimes(frames.map((f) => f.mediaTimeS!)) : null;
  if (fromMedia) return fromMedia;
  const gaps: number[] = [];
  for (let i = 1; i < frames.length; i++) gaps.push(frames[i]!.t - frames[i - 1]!.t);
  const g = median(gaps);
  return Number.isFinite(g) && g > 0 ? 1000 / g : null;
}

/**
 * The analysis detector runs in VIDEO mode, which needs ever-increasing timestamps across every
 * throw it sees. processFrames restarts at 0 for each clip, so each clip gets its own offset.
 */
function withOffset(d: PoseDetector, offsetMs: number): PoseDetector {
  return { init: (s) => d.init(s), detect: (b, ts) => d.detect(b, ts + offsetMs), close: () => undefined };
}

export async function poseThrow(buffered: BufferedFrame[], detector: PoseDetector, timestampOffsetMs: number): Promise<PosedThrow> {
  const fps = bufferedFps(buffered) ?? 30;
  const media = mediaTimesUsable(buffered);
  const start = buffered[0]?.mediaTimeS ?? 0;
  const t0 = buffered[0]?.t ?? 0;
  const timeOf = (f: BufferedFrame) => (media ? (f.mediaTimeS! - start) * 1000 : f.t - t0);
  let frames: PoseFrame[];
  try {
    ({ frames } = await processFrames({
      frameCount: buffered.length,
      fps,
      detector: withOffset(detector, timestampOffsetMs),
      grabFrame: async (i) => ({ bitmap: buffered[i]!.bitmap, timeMs: timeOf(buffered[i]!) }),
    }));
  } finally {
    // The detector took the frames it reached; free the rest (closing a handed-over bitmap is a no-op).
    for (const f of buffered) f.bitmap.close();
  }
  return { frames, fps, detectionRate: detectionRateOf(frames) };
}

export function measureThrow(posed: PosedThrow, setup: ThrowSetup, aspect: number): MeasuredThrow {
  const det = safeDetect(posed.frames, setup, posed.fps, aspect);
  const d = deriveResults(posed.frames, setup, posed.fps, det.events, aspect);
  return {
    setup,
    events: det.events,
    measurements: d.measurements,
    coaching: d.coaching,
    score: scoreThrow(d.measurements, setup),
    whip: whipScore(posed.frames, setup, posed.fps, aspect),
    errors: [...(det.error ? [det.error] : []), ...d.errors],
  };
}
