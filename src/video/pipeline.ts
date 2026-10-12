/**
 * Frame-processing loop, independent of the browser: frame grabbing and pose detection are
 * injected, so progress/abort/timestamp logic is unit-tested with fakes.
 */
import type { PoseFrame } from "../core/pose/types";
import type { PoseDetector } from "./detector";
import { throwIfAborted } from "./errors";
import type { PoseRunProgress } from "./types";

export interface GrabbedFrame {
  bitmap: ImageBitmap;
  /** Actually presented media time, ms. */
  timeMs: number;
}

export interface ProcessFramesOptions {
  frameCount: number;
  fps: number;
  grabFrame: (frameIndex: number) => Promise<GrabbedFrame>;
  detector: PoseDetector;
  onProgress?: (p: PoseRunProgress) => void;
  signal?: AbortSignal;
}

export interface ProcessFramesResult {
  frames: PoseFrame[];
  detectionRate: number;
}

/**
 * Detector timestamps: MediaPipe VIDEO mode requires strictly increasing timestamps. We use the
 * nominal frame-centre time ((i + 0.5) / fps) and force it above the previous one, independent
 * of the (possibly repeated or jittery) presented time recorded in PoseFrame.timeMs.
 */
export function nextDetectorTimestamp(frameIndex: number, fps: number, previous: number | null): number {
  const nominal = ((frameIndex + 0.5) * 1000) / fps;
  return previous === null ? nominal : Math.max(nominal, previous + 1);
}

export function detectionRateOf(frames: readonly PoseFrame[]): number {
  if (frames.length === 0) return 0;
  return frames.filter((f) => f.landmarks !== null).length / frames.length;
}

export async function processFrames(opts: ProcessFramesOptions): Promise<ProcessFramesResult> {
  const { frameCount, fps, grabFrame, detector, onProgress, signal } = opts;
  const frames: PoseFrame[] = [];
  let lastTs: number | null = null;
  onProgress?.({ framesDone: 0, framesTotal: frameCount });
  for (let i = 0; i < frameCount; i++) {
    throwIfAborted(signal);
    const { bitmap, timeMs } = await grabFrame(i);
    if (signal?.aborted) {
      bitmap.close();
      throwIfAborted(signal);
    }
    const ts = nextDetectorTimestamp(i, fps, lastTs);
    lastTs = ts;
    const landmarks = await detector.detect(bitmap, ts);
    frames.push({ frameIndex: i, timeMs, landmarks });
    onProgress?.({ framesDone: i + 1, framesTotal: frameCount });
  }
  throwIfAborted(signal);
  return { frames, detectionRate: detectionRateOf(frames) };
}
