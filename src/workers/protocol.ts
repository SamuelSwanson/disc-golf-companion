/** Message protocol between the main thread and pose.worker.ts. */
import type { Landmark } from "../core/pose/types";
import type { PoseDelegate } from "../video/detector";

export type ToWorker =
  | { type: "init"; id: number; wasmBase: string; modelAssetPath: string; preferGpu: boolean }
  | { type: "detect"; id: number; bitmap: ImageBitmap; timestampMs: number }
  | { type: "close"; id: number };

export type FromWorker =
  | { type: "ready"; id: number; delegate: PoseDelegate }
  | { type: "result"; id: number; landmarks: Landmark[] | null }
  | { type: "closed"; id: number }
  | { type: "error"; id: number; message: string };
