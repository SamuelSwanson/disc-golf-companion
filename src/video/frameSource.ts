/**
 * Browser-only helpers around an HTMLVideoElement: loading, metadata, decode checks, fps
 * sampling and frame-by-frame seeking. NOT unit-tested (needs a real media stack).
 *
 * Frame accuracy caveat: <video> seeking is not guaranteed frame-exact. We seek to the middle
 * of each frame and, where requestVideoFrameCallback exists, record the mediaTime of the frame
 * that was actually presented. WebCodecs + a demuxer would be needed for exact decoding.
 */
import { VideoDecodeError } from "./errors";

const LOAD_TIMEOUT_MS = 15_000;
const SEEK_TIMEOUT_MS = 10_000;
/** After 'seeked', how long to wait for requestVideoFrameCallback before falling back to currentTime. */
const RVFC_GRACE_MS = 250;
/** Largest frame dimension handed to the model (landmarks are normalised, so downscaling is harmless). */
const MAX_INFERENCE_DIMENSION = 1280;

interface RvfcMeta {
  mediaTime: number;
  presentedFrames: number;
}
type RvfcVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: RvfcMeta) => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

export function supportsRvfc(video: HTMLVideoElement): boolean {
  return typeof (video as RvfcVideo).requestVideoFrameCallback === "function";
}

function mediaErrorToDecodeError(video: HTMLVideoElement): VideoDecodeError {
  const err = video.error;
  // 3 = MEDIA_ERR_DECODE, 4 = MEDIA_ERR_SRC_NOT_SUPPORTED
  if (err?.code === 4 || err?.code === 3) {
    return new VideoDecodeError("unsupported-codec", err.message || `media error ${err.code}`);
  }
  return new VideoDecodeError("load-failed", err?.message || (err ? `media error ${err.code}` : undefined));
}

/** Resolves on `event`, rejects on the element's 'error' event or on timeout. */
function waitForEvent(video: HTMLVideoElement, event: string, timeoutMs: number, onTimeout: () => Error): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(event, ok);
      video.removeEventListener("error", fail);
    };
    const ok = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(mediaErrorToDecodeError(video));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(onTimeout());
    }, timeoutMs);
    video.addEventListener(event, ok);
    video.addEventListener("error", fail);
  });
}

export interface LoadedVideo {
  video: HTMLVideoElement;
  /** Removes the element and revokes the object URL. Safe to call twice. */
  dispose(): void;
}

/**
 * Loads `file` into a muted, inline <video> and waits until the first frame is decoded.
 * `attach`: add a visually hidden element to the document (rVFC and decoding are more reliable
 * for in-document elements in some browsers). Throws VideoDecodeError for unsupported codecs
 * and for files whose video track can't be decoded (audio plays, picture is 0×0).
 */
export async function loadVideo(file: Blob, opts: { attach?: boolean } = {}): Promise<LoadedVideo> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.setAttribute("playsinline", "");
  if (opts.attach) {
    Object.assign(video.style, {
      position: "fixed",
      left: "0",
      top: "0",
      width: "2px",
      height: "2px",
      opacity: "0",
      pointerEvents: "none",
      zIndex: "-1",
    });
    video.setAttribute("aria-hidden", "true");
    document.body.appendChild(video);
  }
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
    URL.revokeObjectURL(url);
  };
  try {
    const ready = waitForEvent(video, "loadeddata", LOAD_TIMEOUT_MS, () => new VideoDecodeError("timeout"));
    video.src = url;
    await ready;
    if (!video.videoWidth || !video.videoHeight) {
      // Typical for HEVC in Chrome/Edge on Windows without the HEVC extension.
      throw new VideoDecodeError("no-video-track", "the video track could not be decoded");
    }
    return { video, dispose };
  } catch (e) {
    dispose();
    throw e;
  }
}

/** Duration in ms; works around files that report Infinity until scanned (some WebM). */
export async function readDurationMs(video: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration * 1000;
  try {
    const changed = waitForEvent(video, "durationchange", 3000, () => new Error("duration timeout"));
    video.currentTime = 1e7;
    await changed;
  } catch {
    /* fall through */
  }
  const d = video.duration;
  video.currentTime = 0;
  return Number.isFinite(d) && d > 0 ? d * 1000 : 0;
}

/**
 * Plays the muted video briefly and records the mediaTime of each presented frame.
 * Returns [] if requestVideoFrameCallback is unsupported or playback is refused.
 * Plays at reduced speed so high-fps clips skip fewer frames on a 60 Hz display.
 */
export async function sampleMediaTimes(
  video: HTMLVideoElement,
  opts: { maxSamples?: number; maxWallMs?: number; playbackRate?: number } = {},
): Promise<number[]> {
  const v = video as RvfcVideo;
  const rvfc = v.requestVideoFrameCallback?.bind(v);
  if (!rvfc) return [];
  const maxSamples = opts.maxSamples ?? 40;
  const maxWallMs = opts.maxWallMs ?? 1500;
  const times: number[] = [];
  let handle = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, maxWallMs);
    const onFrame = (_now: number, meta: RvfcMeta) => {
      times.push(meta.mediaTime);
      if (times.length >= maxSamples) {
        resolve();
        return;
      }
      handle = rvfc(onFrame);
    };
    handle = rvfc(onFrame);
    video.addEventListener("ended", () => resolve(), { once: true });
  });
  try {
    video.playbackRate = opts.playbackRate ?? 0.5;
    await video.play();
    await done;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    v.cancelVideoFrameCallback?.(handle);
    video.pause();
    video.playbackRate = 1;
  }
  return times;
}

/**
 * Seeks to `seekTimeSec`, waits for the frame, and grabs it as an ImageBitmap.
 * timeMs is the presented frame's mediaTime when rVFC reports it, else currentTime.
 */
export async function seekAndGrab(
  video: HTMLVideoElement,
  seekTimeSec: number,
): Promise<{ bitmap: ImageBitmap; timeMs: number }> {
  const v = video as RvfcVideo;
  let presentedSec: number | null = null;
  let handle: number | null = null;
  let markPresented: () => void = () => {};
  const presented = new Promise<void>((r) => {
    markPresented = r;
  });
  if (v.requestVideoFrameCallback) {
    const register = v.requestVideoFrameCallback.bind(v);
    const onFrame = (_now: number, meta: RvfcMeta) => {
      // A callback while the seek is still in progress is for the PREVIOUS picture (composited
      // late); recording its time would label this frame's pose with the wrong timestamp, which
      // the player's time-based lookup would then trust. Wait for the next one.
      if (video.seeking) {
        handle = register(onFrame);
        return;
      }
      presentedSec = meta.mediaTime;
      handle = null;
      markPresented();
    };
    handle = register(onFrame);
  }
  const seeked = waitForEvent(video, "seeked", SEEK_TIMEOUT_MS, () => new VideoDecodeError("timeout", "seeking timed out"));
  const maxTime = Number.isFinite(video.duration) ? Math.max(0, video.duration - 1e-3) : seekTimeSec;
  video.currentTime = Math.min(seekTimeSec, maxTime);
  await seeked;
  if (handle !== null) {
    // If the seek lands on the frame already shown, rVFC never fires; don't wait forever.
    let grace: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([presented, new Promise<void>((r) => (grace = setTimeout(r, RVFC_GRACE_MS)))]);
    clearTimeout(grace);
    if (handle !== null) v.cancelVideoFrameCallback?.(handle);
  }
  const timeMs = (presentedSec ?? video.currentTime) * 1000;
  return { bitmap: await grabBitmap(video), timeMs };
}

async function grabBitmap(video: HTMLVideoElement): Promise<ImageBitmap> {
  const w = video.videoWidth;
  const h = video.videoHeight;
  const scale = Math.min(1, MAX_INFERENCE_DIMENSION / Math.max(w, h));
  if (scale < 1) {
    try {
      return await createImageBitmap(video, {
        resizeWidth: Math.round(w * scale),
        resizeHeight: Math.round(h * scale),
        resizeQuality: "high",
      });
    } catch {
      /* Some browsers reject resize options; fall back to full size. */
    }
  }
  return createImageBitmap(video);
}
