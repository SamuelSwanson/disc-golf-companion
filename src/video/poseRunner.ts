// CONTRACT (owned by the pose-pipeline agent): signatures must stay as-is.
//
// Inference backend choice: a module Web Worker (src/workers/pose.worker.ts) is tried first.
// tasks-vision 1.1.0 works in module workers when given the ES-module WASM glue
// (FilesetResolver.forVisionTasks(base, /* useModule */ true)): its importScripts() call throws
// TypeError in a module worker and the library falls back to import(). The GPU delegate works
// there via OffscreenCanvas/WebGL2. If the worker can't start or the model fails to load in it,
// we fall back to MediaPipe on the main thread (yielding between frames). Each backend tries
// GPU, then CPU. Seeking/grabbing always happens on the main thread (needs <video>); the
// ImageBitmaps are transferred to the worker, not copied.
import { initFirstAvailable, type PoseDetector, type PoseDetectorInfo } from "./detector";
import { abortError, throwIfAborted, VideoDecodeError } from "./errors";
import { computeFingerprint } from "./fingerprint";
import { estimateFpsFromMediaTimes } from "./fps";
import { loadVideo, readDurationMs, sampleMediaTimes, seekAndGrab } from "./frameSource";
import { frameCountFor, frameToSeekTime } from "./frameTime";
import { MainThreadPoseDetector } from "./mainThreadDetector";
import { processFrames } from "./pipeline";
import type { PoseRunOptions, PoseRunResult, VideoMetadata } from "./types";
import { WorkerPoseDetector } from "./workerDetector";

/** Reads duration, resolution, a best-effort fps estimate and a fingerprint. Never uploads. */
export async function readVideoMetadata(file: File): Promise<VideoMetadata> {
  const loaded = await loadVideo(file);
  try {
    const { video } = loaded;
    const durationMs = await readDurationMs(video);
    if (durationMs <= 0) throw new VideoDecodeError("load-failed", "the video has no readable duration");
    const width = video.videoWidth;
    const height = video.videoHeight;
    let estimatedFps: number | null = null;
    try {
      estimatedFps = estimateFpsFromMediaTimes(await sampleMediaTimes(video));
    } catch {
      estimatedFps = null;
    }
    const fingerprint = await computeFingerprint(file, durationMs);
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      mimeType: file.type,
      durationMs,
      width,
      height,
      estimatedFps,
      fingerprint,
    };
  } finally {
    loaded.dispose();
  }
}

let lastInfo: PoseDetectorInfo | null = null;
/** Backend/delegate used by the most recent run (diagnostics only; not part of the contract). */
export function getLastPoseDetectorInfo(): PoseDetectorInfo | null {
  return lastInfo;
}

/** Runs pose estimation on every sampled frame in a Web Worker (main-thread fallback). */
export async function runPoseEstimation(file: File, opts: PoseRunOptions): Promise<PoseRunResult> {
  const { fps, model, onProgress, signal } = opts;
  const started = performance.now();
  throwIfAborted(signal);
  if (!Number.isFinite(fps) || fps <= 0) throw new RangeError(`fps must be > 0 (got ${fps})`);

  const loaded = await loadVideo(file, { attach: true });
  let detector: PoseDetector | null = null;
  try {
    throwIfAborted(signal);
    const durationMs = await readDurationMs(loaded.video);
    const frameCount = frameCountFor(durationMs, fps);

    const chosen = await initFirstAvailable(
      [() => new WorkerPoseDetector({ model }), () => new MainThreadPoseDetector({ model })],
      signal,
      (e) => console.warn("[pose] worker backend unavailable, falling back to main thread:", e),
    );
    detector = chosen.detector;
    lastInfo = chosen.info;

    const { frames, detectionRate } = await processFrames({
      frameCount,
      fps,
      detector,
      onProgress,
      signal,
      grabFrame: (i) => seekAndGrab(loaded.video, frameToSeekTime(i, fps)),
    });
    return { frames, detectionRate, modelUsed: model, processingMs: performance.now() - started };
  } catch (e) {
    if (signal?.aborted) throw abortError();
    throw e;
  } finally {
    detector?.close();
    loaded.dispose();
  }
}
