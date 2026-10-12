import { useCallback, useEffect, useRef, useState } from "react";
import { clampFrame, frameToSeekTime, timeToFrame } from "../lib/frameMath";

export const PLAYBACK_RATES = [0.1, 0.25, 0.5, 1] as const;

export interface PlaybackController {
  /** Current frame (derived from the video's currentTime and the confirmed fps). */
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
}

/**
 * Frame-based playback for either a real <video> (hasVideo) or a skeleton-only replay driven by
 * requestAnimationFrame. The frame index is the single source of truth for every panel.
 */
export function usePlayback({ fps, frameCount, hasVideo }: { fps: number; frameCount: number; hasVideo: boolean }): PlaybackController {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const frameRef = useRef(0);
  const [frameState, setFrameState] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRateState] = useState(1);
  const fc = Math.max(1, frameCount);
  const frame = clampFrame(frameState, fc);

  const setFrame = useCallback((f: number) => {
    frameRef.current = f;
    setFrameState(f);
  }, []);

  const seekVideo = useCallback(
    (f: number) => {
      const v = videoRef.current;
      if (!hasVideo || !v) return;
      try {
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
      setFrame(c);
      seekVideo(c);
    },
    [fc, seekVideo, setFrame],
  );

  const pause = useCallback(() => {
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
    setPlaying(true);
  }, [fc, seek]);

  const toggle = useCallback(() => {
    if (playing) pause();
    else play();
  }, [pause, play, playing]);

  const setRate = useCallback((r: number) => setRateState(r), []);
  const notifyStopped = useCallback(() => setPlaying(false), []);
  const bindVideo = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
  }, []);
  const getVideoElement = useCallback(() => videoRef.current, []);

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

  // Real video playback: the browser plays; we read currentTime each animation frame.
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
          if (!cancelled) setPlaying(false);
        });
      }
    } catch {
      queueMicrotask(() => setPlaying(false));
    }
    const tick = () => {
      if (cancelled) return;
      setFrame(clampFrame(timeToFrame(v.currentTime * 1000, fps), fc));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      try {
        v.pause();
      } catch {
        /* ignore */
      }
    };
  }, [playing, hasVideo, fps, fc, setFrame]);

  // Skeleton-only playback: advance frames by wall-clock time × rate.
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
        setPlaying(false);
        return;
      }
      setFrame(f);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, hasVideo, fps, fc, rate, setFrame]);

  return { frame, frameCount: fc, fps, playing, rate, hasVideo, bindVideo, getVideoElement, seek, step, play, pause, toggle, setRate, notifyStopped, notifyVideoReady };
}
