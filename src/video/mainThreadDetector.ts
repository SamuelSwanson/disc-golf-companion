/**
 * Fallback PoseDetector running MediaPipe on the main thread (used only when the worker can't
 * start). Yields to the event loop after each frame so the UI can repaint progress and stay
 * responsive-ish. Browser-only.
 */
import type { Landmark } from "../core/pose/types";
import { MEDIAPIPE_WASM_BASE, resolveModelUrl, type PoseDetector, type PoseDetectorConfig, type PoseDetectorInfo } from "./detector";
import { PoseDetectorInitError, throwIfAborted } from "./errors";
import { loadPoseLandmarker, type LoadedLandmarker } from "./mediapipe";

export class MainThreadPoseDetector implements PoseDetector {
  private lm: LoadedLandmarker | null = null;
  constructor(private readonly config: PoseDetectorConfig) {}

  async init(signal?: AbortSignal): Promise<PoseDetectorInfo> {
    try {
      this.lm = await loadPoseLandmarker({
        wasmBase: MEDIAPIPE_WASM_BASE,
        modelAssetPath: resolveModelUrl(this.config.model, location.origin),
        useModuleWasm: false,
      });
    } catch (e) {
      throw new PoseDetectorInitError(
        `Could not load the pose model: ${e instanceof Error ? e.message : String(e)}`,
        { cause: e },
      );
    }
    if (signal?.aborted) {
      this.close();
      throwIfAborted(signal);
    }
    return { backend: "main-thread", delegate: this.lm.delegate };
  }

  async detect(bitmap: ImageBitmap, timestampMs: number): Promise<Landmark[] | null> {
    try {
      if (!this.lm) throw new Error("Pose detector not initialised");
      return this.lm.detect(bitmap, timestampMs);
    } finally {
      bitmap.close();
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }

  close(): void {
    this.lm?.close();
    this.lm = null;
  }
}
