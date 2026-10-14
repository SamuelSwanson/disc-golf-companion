/**
 * Swappable pose-detector interface. MediaPipe is the current implementation (in a Web
 * Worker, or on the main thread as a fallback); another model (e.g. RTMPose via ONNX
 * Runtime Web) can implement the same interface later.
 */
import type { Landmark } from "../core/pose/types";

/** "lite" is used only by the Live Coach (live camera), where speed matters more than precision. */
export type PoseModel = "lite" | "full" | "heavy";
export type PoseDelegate = "GPU" | "CPU";

export interface PoseDetectorConfig {
  model: PoseModel;
}

export interface PoseDetectorInfo {
  /** Where inference runs. */
  backend: "worker" | "main-thread";
  delegate: PoseDelegate;
}

export interface PoseDetector {
  /** Loads runtime + model. Rejects with PoseDetectorInitError on failure. */
  init(signal?: AbortSignal): Promise<PoseDetectorInfo>;
  /**
   * Detects one pose. Takes ownership of `bitmap` (it is transferred or closed).
   * `timestampMs` must be strictly increasing across calls (MediaPipe VIDEO mode).
   * Resolves to 33 landmarks, or null when no person is found.
   */
  detect(bitmap: ImageBitmap, timestampMs: number): Promise<Landmark[] | null>;
  close(): void;
}

/**
 * Site base path ("/" locally, "/<repo>/" on GitHub Pages). Always ends with "/".
 * Asset paths must include it so the app works when hosted under a sub-path.
 */
const BASE = import.meta.env.BASE_URL;

/** Self-hosted MediaPipe WASM runtime (copied by scripts/copy-mediapipe-wasm.mjs). */
export const MEDIAPIPE_WASM_BASE = `${BASE}mediapipe-wasm`;

export const MODEL_URLS: Record<PoseModel, string> = {
  lite: `${BASE}models/pose_landmarker_lite.task`,
  full: `${BASE}models/pose_landmarker_full.task`,
  // Too big for Cloudflare Pages' 25 MiB file limit; downloaded from Google's CDN (UI asks consent).
  heavy:
    "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task",
};

/** Resolves a model path to an absolute URL (needed inside workers, whose base URL is the worker script). */
export function resolveModelUrl(model: PoseModel, origin: string): string {
  return new URL(MODEL_URLS[model], origin).href;
}

/**
 * Initialises the first candidate that works (e.g. [worker, main-thread]). Abort errors are
 * re-thrown immediately; other init failures move on to the next candidate. Rejects with the
 * last error if all fail.
 */
export async function initFirstAvailable(
  candidates: ReadonlyArray<() => PoseDetector>,
  signal?: AbortSignal,
  onFallback?: (error: unknown, index: number) => void,
): Promise<{ detector: PoseDetector; info: PoseDetectorInfo }> {
  let lastError: unknown = new Error("No pose detector available");
  for (let i = 0; i < candidates.length; i++) {
    if (signal?.aborted) throw new DOMException("Pose estimation was cancelled.", "AbortError");
    let detector: PoseDetector | null = null;
    try {
      detector = candidates[i]!();
      const info = await detector.init(signal);
      return { detector, info };
    } catch (e) {
      detector?.close();
      if (typeof e === "object" && e !== null && (e as { name?: unknown }).name === "AbortError") throw e;
      lastError = e;
      onFallback?.(e, i);
    }
  }
  throw lastError;
}
