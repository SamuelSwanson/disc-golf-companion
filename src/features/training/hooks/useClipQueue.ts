import { useCallback, useEffect, useRef, useState } from "react";
import type { PoseFrame } from "../../../core/pose/types";
import { getSettings } from "../../../data/repositories/settings";
import { runPoseEstimation } from "../../../video/poseRunner";
import type { VideoMetadata } from "../../../video/types";
import { newId, safeCreateObjectURL, safeRevokeObjectURL } from "../../video-analysis/lib/browser";
import { friendlyPoseError } from "../../video-analysis/lib/friendlyError";
import { suggestFps } from "../../video-analysis/lib/frameMath";
import { loadMetadata } from "../../video-analysis/lib/videoProbe";

export type ClipStatus = "waiting" | "reading" | "analysing" | "ready" | "error" | "done" | "skipped";

export interface QueueClip {
  id: string;
  file: File;
  name: string;
  url: string | null;
  status: ClipStatus;
  metadata: VideoMetadata | null;
  /** Frame rate the file plays at (pose is sampled at it). Guessed from the file; can be changed. */
  playbackFps: number | null;
  /** True when the file's frame rate couldn't be read and 30 was assumed. */
  fpsAssumed: boolean;
  frames: PoseFrame[];
  modelUsed: "full" | "heavy" | null;
  progress: { done: number; total: number } | null;
  error: string | null;
  /** Throws saved from this clip so far (a long clip can hold several). */
  throwsSaved: number;
}

/** How many clips ahead of the one being labelled are analysed in the background. */
export const LOOKAHEAD = 2;

/** Index of the clip being labelled: the first one not finished or skipped (−1 when none). */
export function currentIndex(clips: readonly Pick<QueueClip, "status">[]): number {
  return clips.findIndex((c) => c.status !== "done" && c.status !== "skipped");
}

/** Next clip to analyse: the first waiting clip from the current one up to LOOKAHEAD ahead. Pure. */
export function nextToProcess(clips: readonly Pick<QueueClip, "status">[]): number {
  const cur = currentIndex(clips);
  if (cur < 0) return -1;
  for (let i = cur; i < clips.length && i <= cur + LOOKAHEAD; i++) if (clips[i]!.status === "waiting") return i;
  return -1;
}

/**
 * A queue of video files processed one after another: read the file's details, then run pose on it
 * in the background (one clip at a time, up to LOOKAHEAD clips ahead of the one being labelled).
 * Nothing is saved here; videos only ever live in memory as object URLs.
 */
export function useClipQueue() {
  const [clips, setClips] = useState<QueueClip[]>([]);
  const busy = useRef<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const model = useRef<"full" | "heavy">("full");

  useEffect(() => {
    getSettings()
      .then((s) => (model.current = s.poseModel === "heavy" && s.heavyModelConsent ? "heavy" : "full"))
      .catch(() => undefined);
  }, []);

  const patch = useCallback((id: string, p: Partial<QueueClip>) => setClips((cs) => cs.map((c) => (c.id === id ? { ...c, ...p } : c))), []);

  // Background worker: one clip at a time.
  useEffect(() => {
    if (busy.current) return;
    const i = nextToProcess(clips);
    if (i < 0) return;
    const clip = clips[i]!;
    busy.current = clip.id;
    const ctrl = new AbortController();
    abort.current = ctrl;
    void (async () => {
      try {
        let metadata = clip.metadata;
        let fps = clip.playbackFps;
        let fpsAssumed = clip.fpsAssumed;
        if (!metadata) {
          patch(clip.id, { status: "reading" });
          const res = await loadMetadata(clip.file, clip.url);
          metadata = res.metadata;
          if (res.metadata.durationMs <= 0) throw new Error(res.warning ?? "The video couldn't be read.");
        }
        if (fps == null) {
          fps = suggestFps(metadata.estimatedFps);
          fpsAssumed = fps == null;
          fps ??= 30;
        }
        patch(clip.id, { status: "analysing", metadata, playbackFps: fps, fpsAssumed, progress: { done: 0, total: 0 } });
        const res = await runPoseEstimation(clip.file, {
          fps,
          model: model.current,
          signal: ctrl.signal,
          onProgress: (p) => !ctrl.signal.aborted && patch(clip.id, { progress: { done: p.framesDone, total: p.framesTotal } }),
        });
        if (!ctrl.signal.aborted) patch(clip.id, { status: "ready", frames: res.frames, modelUsed: res.modelUsed, progress: null });
      } catch (e) {
        if (!ctrl.signal.aborted) patch(clip.id, { status: "error", error: `${friendlyPoseError(e).title} ${friendlyPoseError(e).message}`, progress: null });
      } finally {
        if (abort.current === ctrl) busy.current = null;
        // Wake the worker for the next clip.
        setClips((cs) => [...cs]);
      }
    })();
  }, [clips, patch]);

  // Stop work and free memory when the page closes.
  useEffect(
    () => () => {
      abort.current?.abort();
    },
    [],
  );
  const clipsRef = useRef(clips);
  useEffect(() => {
    clipsRef.current = clips;
  }, [clips]);
  useEffect(() => () => clipsRef.current.forEach((c) => safeRevokeObjectURL(c.url)), []);

  const add = useCallback((files: readonly File[]) => {
    const fresh: QueueClip[] = files.map((file) => ({
      id: newId(), file, name: file.name, url: safeCreateObjectURL(file), status: "waiting", metadata: null, playbackFps: null,
      fpsAssumed: false, frames: [], modelUsed: null, progress: null, error: null, throwsSaved: 0,
    }));
    setClips((cs) => [...cs, ...fresh]);
  }, []);

  /** Finish a clip (done or skipped): it leaves the labelling screen and its video is released. */
  const finish = useCallback((id: string, status: "done" | "skipped") => {
    setClips((cs) =>
      cs.map((c) => {
        if (c.id !== id) return c;
        if (busy.current === id) abort.current?.abort();
        safeRevokeObjectURL(c.url);
        return { ...c, status, url: null, frames: [] };
      }),
    );
  }, []);

  /** The file plays at a different rate than guessed: analyse it again at the new rate. */
  const setPlaybackFps = useCallback((id: string, fps: number) => {
    if (busy.current === id) {
      abort.current?.abort();
      busy.current = null;
    }
    setClips((cs) => cs.map((c) => (c.id === id ? { ...c, playbackFps: fps, fpsAssumed: false, frames: [], status: "waiting", error: null } : c)));
  }, []);

  const retry = useCallback((id: string) => patch(id, { status: "waiting", error: null }), [patch]);
  const countSaved = useCallback((id: string) => setClips((cs) => cs.map((c) => (c.id === id ? { ...c, throwsSaved: c.throwsSaved + 1 } : c))), []);
  const clearFinished = useCallback(() => setClips((cs) => cs.filter((c) => c.status !== "done" && c.status !== "skipped")), []);

  return { clips, add, finish, setPlaybackFps, retry, countSaved, clearFinished };
}
