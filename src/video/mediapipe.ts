/**
 * Thin wrapper over @mediapipe/tasks-vision PoseLandmarker, shared by the worker and the
 * main-thread fallback. Browser-only (not unit-tested except for the pure conversion).
 */
import type { Landmark } from "../core/pose/types";
import type { PoseDelegate } from "./detector";

/** Minimal structural types so the pure conversion can be tested without MediaPipe. */
export interface MpNormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
  presence?: number;
}
export interface MpPoseResult {
  landmarks: MpNormalizedLandmark[][];
}

/** Converts a MediaPipe result into our contract: first pose's 33 landmarks, or null. */
export function toLandmarks(result: MpPoseResult): Landmark[] | null {
  const pose = result.landmarks[0];
  if (!pose || pose.length === 0) return null;
  return pose.map((p) => ({
    x: p.x,
    y: p.y,
    z: p.z,
    visibility: clamp01(p.visibility ?? 0),
    presence: clamp01(p.presence ?? 0),
  }));
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

export interface LoadedLandmarker {
  delegate: PoseDelegate;
  detect(image: ImageBitmap, timestampMs: number): Landmark[] | null;
  close(): void;
}

/**
 * Loads PoseLandmarker in VIDEO mode, numPoses=1. Tries the GPU (WebGL2) delegate first and
 * falls back to CPU if GPU init fails.
 *
 * `useModuleWasm`: true inside a module Web Worker. tasks-vision 1.1.0 loads its WASM glue
 * with importScripts(); in a module worker that throws TypeError and the library falls back
 * to `import(url)`, which only works with the ES-module build of the glue
 * (vision_wasm_module_internal.js, which sets globalThis.ModuleFactory). On the main thread
 * the library injects a classic <script>, so the non-module build must be used.
 */
export async function loadPoseLandmarker(opts: {
  wasmBase: string;
  modelAssetPath: string;
  useModuleWasm: boolean;
  preferGpu?: boolean;
}): Promise<LoadedLandmarker> {
  const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(opts.wasmBase, opts.useModuleWasm);
  const delegates: PoseDelegate[] = opts.preferGpu === false ? ["CPU"] : ["GPU", "CPU"];
  let lastError: unknown;
  for (const delegate of delegates) {
    try {
      const lm = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: opts.modelAssetPath, delegate },
        runningMode: "VIDEO",
        numPoses: 1,
        outputSegmentationMasks: false,
      });
      return {
        delegate,
        detect(image, timestampMs) {
          return toLandmarks(lm.detectForVideo(image, timestampMs));
        },
        close() {
          lm.close();
        },
      };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
