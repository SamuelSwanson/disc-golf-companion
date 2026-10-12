/// <reference lib="webworker" />
/**
 * Runs MediaPipe PoseLandmarker off the main thread. Module worker (vite worker.format "es");
 * loads the ES-module WASM glue (see video/mediapipe.ts for why). Browser-only.
 */
import { loadPoseLandmarker, type LoadedLandmarker } from "../video/mediapipe";
import type { FromWorker, ToWorker } from "./protocol";

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let landmarker: LoadedLandmarker | null = null;

function post(msg: FromWorker): void {
  ctx.postMessage(msg);
}

ctx.onmessage = async (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  try {
    switch (msg.type) {
      case "init": {
        landmarker?.close();
        landmarker = await loadPoseLandmarker({
          wasmBase: msg.wasmBase,
          modelAssetPath: msg.modelAssetPath,
          useModuleWasm: true,
          preferGpu: msg.preferGpu,
        });
        post({ type: "ready", id: msg.id, delegate: landmarker.delegate });
        break;
      }
      case "detect": {
        try {
          if (!landmarker) throw new Error("Pose detector not initialised");
          post({ type: "result", id: msg.id, landmarks: landmarker.detect(msg.bitmap, msg.timestampMs) });
        } finally {
          msg.bitmap.close();
        }
        break;
      }
      case "close": {
        landmarker?.close();
        landmarker = null;
        post({ type: "closed", id: msg.id });
        break;
      }
    }
  } catch (e) {
    post({ type: "error", id: msg.id, message: e instanceof Error ? e.message : String(e) });
  }
};
