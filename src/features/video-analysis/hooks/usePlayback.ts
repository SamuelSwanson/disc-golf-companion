import { useCallback, useEffect, useRef, useState } from "react";
import { clampFrame, frameToSeekTime, presentedTimeToFrame, timeToFrame } from "../lib/frameMath";

export const PLAYBACK_RATES = [0.1, 0.25, 0.5, 1] as const;

/**
 * How the time of the picture on screen was learned:
 * - "rvfc": requestVideoFrameCallback's metadata.mediaTime — the presented frame's own timestamp.
 * - "seeked": a seek completed but no new frame callback arrived (same picture, or no rVFC);
 *   time is video.currentTime (the seek target).
 * - "clock": video.currentTime polled during playback (browsers without rVFC); approximate.
 */
export type PresentationSource = "rvfc" | "seeked" | "clock";

export interface Presentation {
  /** Media time of the picture on screen (rvfc) or currentTime (seeked/clock), ms. */
  mediaTimeMs: number;
  source: PresentationSource;
  playing: boolean;
  /** Frame the user last asked for (seek/step), or the current frame during playback. */
  targetFrame: number;
}

/**
 * Called for every picture the <video> presents (and after seeks). Draws the overlay for it and
 * returns the pose frame index drawn, or null when no pose matches that picture.
 */
export type PresentHandler = (p: Presentation) => number | null;

export interface PlaybackController {
  /**
   * Current frame. With a video this follows the picture actually on screen (the pose frame
   * drawn for it); in skeleton-only replay it is the replay index.
   */
  frame: number;
  frameCount: number;
  fps: number;
  playing: boolean;
  rate: number;
  hasVideo: boolean;
  /** Callback ref for the <video> element. */
  bindVideo: (el: HTMLVideoElement | null) => void;
  /** The bound <video> element (for event handlers, e.g. thumbnails). */
  getVideoElement: () => HTMLVideoElement | null;
  seek: (frame: number) => void;
  step: (delta: number) => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  setRate: (rate: number) => void;
  /** Call from the <video> element's pause/ended events. */
  notifyStopped: () => void;
  /** Call when the <video> has loaded metadata: re-applies the current frame and rate. */
  notifyVideoReady: () => void;
  /**
   * The Player registers its overlay painter here so it redraws exactly when a new picture is
   * presented (optional so lightweight test doubles needn't implement it).
   */
  setPresentHandler?: (h: PresentHandler | null) => void;
}

/** After 'seeked', how long to wait for a frame callback before using currentTime. */
const SEEKED_RVFC_GRACE_MS = 120;

interface RvfcMeta {
  mediaTime: number;
}
type RvfcVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: RvfcMeta) => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

function hasRvfc(v: HTMLVideoElement): boolean {
  return typeof (v as RvfcVideo).requestVideoFrameCallback === "function";
}

/**
 * Frame-based playback for either a real <video> (hasVideo) or a skeleton-only replay driven by
 * requestAnimationFrame. The frame index is the single source of truth for every panel.
 *
 * With a video, the frame is derived from the PRESENTED picture (requestVideoFrameCallback),
 * not from currentTime: currentTime runs ahead of/behind the picture during playback and
 * changes before the new picture appears after a seek.
 */
export function usePlayback({ fps, frameCount, hasVideo }: { fps: number; frameCount: number; hasVideo: boolean }): PlaybackController {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  /** Seek target / playback position used for stepping. */
  const frameRef = useRef(0);
  /** Set by seek(); while set, paused presentations don't move frameRef (avoids step stalls). */
  const userTargetRef = useRef<number | null>(null);
  const [frameState, setFrameState] = useState(0);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  const [rate, setRateState] = useState(1);
  const presentHandlerRef = useRef<PresentHandler | null>(null);
  const lastPresentationRef = useRef<Presentation | null>(null);
  const fc = Math.max(1, frameCount);
  const frame = clampFrame(frameState, fc);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  const setFrame = useCallback((f: number) => {
    frameRef.current = f;
    setFrameState(f);
  }, []);

  const seekVideo = useCallback(
    (f: number) => {
      const v = videoRef.current;
      if (!hasVideo || !v) return;
      try {
        // Same formula the pose runner used, so frame f shows the same decoded picture.
        v.currentTime = frameToSeekTime(f, fps);
      } catch {
        /* not seekable yet; notifyVideoReady re-applies */
      }
    },
    [fps, hasVideo],
  );

  const seek = useCallback(
    (f: number) => {
      const c = clampFrame(f, fc);
      userTargetRef.current = c;
      setFrame(c);
      seekVideo(c);
    },
    [fc, seekVideo, setFrame],
  );

  const pause = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    try {
      videoRef.current?.pause();
    } catch {
      /* ignore */
    }
  }, []);

  const step = useCallback(
    (delta: number) => {
      pause();
      seek(clampFrame(frameRef.current, fc) + delta);
    },
    [fc, pause, seek],
  );

  const play = useCallback(() => {
    if (clampFrame(frameRef.current, fc) >= fc - 1) seek(0);
    userTargetRef.current = null;
    playingRef.current = true;
    setPlaying(true);
  }, [fc, seek]);

  const toggle = useCallback(() => {
    if (playing) pause();
    else play();
  }, [pause, play, playing]);

  const setRate = useCallback((r: number) => setRateState(r), []);
  const notifyStopped = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
  }, []);
  const bindVideo = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    setVideoEl(el);
  }, []);
  const getVideoElement = useCallback(() => videoRef.current, []);

  /** A picture was presented: let the Player draw it, then follow it with the frame index. */
  const present = useCallback(
    (mediaTimeMs: number, source: PresentationSource) => {
      if (!Number.isFinite(mediaTimeMs)) return;
      const isPlaying = playingRef.current;
      const p: Presentation = { mediaTimeMs, source, playing: isPlaying, targetFrame: clampFrame(frameRef.current, fc) };
      lastPresentationRef.current = p;
      const drawn = presentHandlerRef.current?.(p) ?? null;
      let f: number;
      if (drawn != null) f = drawn;
      else if (!isPlaying) f = p.targetFrame; // paused, no pose for it: keep the user's frame
      else f = source === "rvfc" ? presentedTimeToFrame(mediaTimeMs, fps) : timeToFrame(mediaTimeMs, fps);
      f = clampFrame(f, fc);
      if (isPlaying || userTargetRef.current === null) frameRef.current = f;
      setFrameState(f);
    },
    [fc, fps],
  );

  const setPresentHandler = useCallback((h: PresentHandler | null) => {
    presentHandlerRef.current = h;
    const last = lastPresentationRef.current;
    if (h && last) h(last);
  }, []);

  const notifyVideoReady = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = rate;
    seekVideo(clampFrame(frameRef.current, fc));
  }, [fc, rate, seekVideo]);

  // Keep the element's rate in sync.
  useEffect(() => {
    const v = videoRef.current;
    if (hasVideo && v) v.playbackRate = rate;
  }, [rate, hasVideo]);

  // Presented-frame tracking: rVFC fires once per picture actually shown (playing or after a
  // seek); 'seeked' covers seeks that don't present a new picture and browsers without rVFC.
  useEffect(() => {
    const v = videoEl;
    if (!hasVideo || !v) return;
    let cancelled = false;
    let handle: number | null = null;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    let presentedSinceSeek = false;
    const rvfc = hasRvfc(v);

    const onFrame = (_now: number, meta: RvfcMeta) => {
      if (cancelled) return;
      presentedSinceSeek = true;
      present(meta.mediaTime * 1000, "rvfc");
      handle = (v as RvfcVideo).requestVideoFrameCallback!(onFrame);
    };
    if (rvfc) handle = (v as RvfcVideo).requestVideoFrameCallback!(onFrame);

    const onSeeking = () => {
      presentedSinceSeek = false;
      clearTimeout(graceTimer);
    };
    const onSeeked = () => {
      clearTimeout(graceTimer);
      if (!rvfc) {
        present(v.currentTime * 1000, "seeked");
        return;
      }
      // The new picture's frame callback usually arrives around now; if it doesn't (seek landed
      // on the picture already shown), fall back to currentTime.
      graceTimer = setTimeout(() => {
        if (!cancelled && !presentedSinceSeek && !v.seeking) present(v.currentTime * 1000, "seeked");
      }, SEEKED_RVFC_GRACE_MS);
    };
    v.addEventListener("seeking", onSeeking);
    v.addEventListener("seeked", onSeeked);
    // Already showing a picture (element bound late): sync once.
    if (v.readyState >= 2 && !v.seeking) present(v.currentTime * 1000, "seeked");

    return () => {
      cancelled = true;
      clearTimeout(graceTimer);
      if (handle !== null) (v as RvfcVideo).cancelVideoFrameCallback?.(handle);
      v.removeEventListener("seeking", onSeeking);
      v.removeEventListener("seeked", onSeeked);
    };
  }, [videoEl, hasVideo, present]);

  // Real video playback: the browser plays. Frames are tracked by the rVFC effect above; without
  // rVFC we poll currentTime each animation frame.
  useEffect(() => {
    if (!playing || !hasVideo) return;
    const v = videoRef.current;
    if (!v) return;
    let cancelled = false;
    let raf = 0;
    try {
      const p = v.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          if (!cancelled) {
            playingRef.current = false;
            setPlaying(false);
          }
        });
      }
    } catch {
      queueMicrotask(() => {
        playingRef.current = false;
        setPlaying(false);
      });
    }
    if (!hasRvfc(v)) {
      const tick = () => {
        if (cancelled) return;
        if (!v.paused && !v.seeking) present(v.currentTime * 1000, "clock");
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      try {
        v.pause();
      } catch {
        /* ignore */
      }
    };
  }, [playing, hasVideo, present]);

  // Skeleton-only playback: advance frames by wall-clock time × rate (frame indices, no video).
  useEffect(() => {
    if (!playing || hasVideo) return;
    let raf = 0;
    const startFrame = clampFrame(frameRef.current, fc);
    let t0: number | null = null;
    const tick = (now: number) => {
      if (t0 == null) t0 = now;
      const f = startFrame + Math.floor(((now - t0) / 1000) * fps * rate);
      if (f >= fc - 1) {
        setFrame(fc - 1);
        playingRef.current = false;
        setPlaying(false);
        return;
      }
      setFrame(f);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, hasVideo, fps, fc, rate, setFrame]);

  return {
    frame,
    frameCount: fc,
    fps,
    playing,
    rate,
    hasVideo,
    bindVideo,
    getVideoElement,
    seek,
    step,
    play,
    pause,
    toggle,
    setRate,
    notifyStopped,
    notifyVideoReady,
    setPresentHandler,
  };
}
