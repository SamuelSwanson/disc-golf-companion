import { useCallback, useEffect, useRef, useState } from "react";
import { runPoseEstimation } from "../../../video/poseRunner";
import type { PoseRunResult } from "../../../video/types";
import { friendlyPoseError, type FriendlyError } from "../lib/friendlyError";

export type PoseRunStatus =
  | { state: "idle" }
  | { state: "running"; framesDone: number; framesTotal: number }
  | { state: "done"; detectionRate: number; processingMs: number; modelUsed: "full" | "heavy" }
  | { state: "error"; error: FriendlyError };

/** Runs pose estimation with progress + cancellation. Never throws. */
export function usePoseRun() {
  const [status, setStatus] = useState<PoseRunStatus>({ state: "idle" });
  const ctrlRef = useRef<AbortController | null>(null);

  useEffect(() => () => ctrlRef.current?.abort(), []);

  const start = useCallback(async (file: File, opts: { fps: number; model: "full" | "heavy" }): Promise<PoseRunResult | null> => {
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    setStatus({ state: "running", framesDone: 0, framesTotal: 0 });
    try {
      const res = await runPoseEstimation(file, {
        fps: opts.fps,
        model: opts.model,
        signal: ctrl.signal,
        onProgress: (p) => {
          if (!ctrl.signal.aborted) setStatus({ state: "running", framesDone: p.framesDone, framesTotal: p.framesTotal });
        },
      });
      if (ctrl.signal.aborted) throw new DOMException("Pose estimation was cancelled.", "AbortError");
      setStatus({ state: "done", detectionRate: res.detectionRate, processingMs: res.processingMs, modelUsed: res.modelUsed });
      return res;
    } catch (e) {
      setStatus({ state: "error", error: friendlyPoseError(e) });
      return null;
    } finally {
      if (ctrlRef.current === ctrl) ctrlRef.current = null;
    }
  }, []);

  const cancel = useCallback(() => ctrlRef.current?.abort(), []);
  const reset = useCallback(() => {
    ctrlRef.current?.abort();
    setStatus({ state: "idle" });
  }, []);

  return { status, start, cancel, reset };
}
