import { useEffect, useMemo, useRef, useState } from "react";
import type { PoseFrame, ThrowSetup } from "../../../core/pose/types";
import type { PlaybackController } from "../hooks/usePlayback";
import { buildSkeleton, contentRect, highlightFor, OVERLAY_COLORS, paintSkeleton } from "../lib/overlay";
import { frameAt } from "../lib/poseFrames";
import { PlayerControls } from "./PlayerControls";
import s from "./va.module.css";

const DECODE_HELP =
  "This browser couldn't play the video. iPhone HEVC (H.265) clips often fail in Chrome/Edge on Windows — re-export as H.264 / MP4 or set the camera to \"Most Compatible\".";

export interface VideoElementInfo {
  durationMs: number;
  width: number;
  height: number;
}

/**
 * The core player: a <video> (or, without a video, a dark stage for skeleton-only replay) with a
 * canvas overlay drawing the pose for the current frame, plus frame-accurate controls.
 */
export function Player({
  controller,
  videoUrl,
  frames,
  setup,
  mediaWidth,
  mediaHeight,
  label,
  compact = false,
  onVideoInfo,
  onVideoError,
}: {
  controller: PlaybackController;
  videoUrl: string | null;
  frames: PoseFrame[];
  setup: ThrowSetup;
  mediaWidth: number;
  mediaHeight: number;
  label: string;
  compact?: boolean;
  onVideoInfo?: (info: VideoElementInfo) => void;
  onVideoError?: (message: string) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoElRef = useRef<HTMLVideoElement>(null);
  const { bindVideo } = controller;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [showOverlay, setShowOverlay] = useState(true);
  const [showUnreliable, setShowUnreliable] = useState(true);
  const highlight = useMemo(() => highlightFor(setup), [setup]);
  const poseFrame = frameAt(frames, controller.frame);
  const landmarks = poseFrame?.landmarks ?? null;
  const skeletonOnly = !videoUrl;
  const mw = mediaWidth > 0 ? mediaWidth : 16;
  const mh = mediaHeight > 0 ? mediaHeight : 9;

  // Hand the <video> element to the playback controller.
  useEffect(() => {
    bindVideo(videoElRef.current);
    return () => bindVideo(null);
  }, [bindVideo, videoUrl]);

  // Track the displayed stage size so the overlay is scaled to it.
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setBox({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Draw the skeleton for the current frame.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || box.w <= 0 || box.h <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(box.w * dpr);
    const h = Math.round(box.h * dpr);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      return;
    }
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    if (!showOverlay) return;
    const rect = contentRect(box.w, box.h, mw, mh);
    paintSkeleton(ctx, buildSkeleton(landmarks, rect, { showUnreliable, highlight }), dpr, compact ? 2 : 3);
  }, [box, landmarks, showOverlay, showUnreliable, highlight, mw, mh, compact]);

  let note: string | null = null;
  if (showOverlay) {
    if (frames.length === 0) note = skeletonOnly ? "No pose data saved for this analysis" : null;
    else if (!poseFrame) note = "Frame not analysed";
    else if (!landmarks) note = "No person detected in this frame";
  }

  return (
    <div className={s.stack}>
      <div
        ref={stageRef}
        className={[s.stage, skeletonOnly && s.stageSkeleton].filter(Boolean).join(" ")}
        style={{ aspectRatio: `${mw} / ${mh}` }}
      >
        {videoUrl && (
          <video
            ref={videoElRef}
            className={s.video}
            src={videoUrl}
            muted
            playsInline
            preload="auto"
            aria-label={label}
            onLoadedMetadata={(e) => {
              controller.notifyVideoReady();
              const v = e.currentTarget;
              onVideoInfo?.({ durationMs: Number.isFinite(v.duration) ? v.duration * 1000 : 0, width: v.videoWidth, height: v.videoHeight });
            }}
            onPause={controller.notifyStopped}
            onEnded={controller.notifyStopped}
            onError={() => onVideoError?.(DECODE_HELP)}
          />
        )}
        <canvas ref={canvasRef} className={s.canvas} aria-hidden />
        <button
          type="button"
          className={s.stageButton}
          aria-label={controller.playing ? `Pause ${label}` : `Play ${label}`}
          onClick={controller.toggle}
        />
        {skeletonOnly && <span className={s.stageBadge}>Skeleton replay — no video attached</span>}
        {note && <span className={s.stageNote}>{note}</span>}
      </div>

      <PlayerControls controller={controller} compact={compact} />

      <div className={s.toggles}>
        <label>
          <input type="checkbox" checked={showOverlay} onChange={(e) => setShowOverlay(e.target.checked)} />
          Skeleton overlay
        </label>
        <label>
          <input type="checkbox" checked={showUnreliable} disabled={!showOverlay} onChange={(e) => setShowUnreliable(e.target.checked)} />
          Show low-confidence landmarks (dashed)
        </label>
      </div>
      {!compact && (
        <div className={s.legend} aria-label="Overlay legend">
          <span>
            <span className={s.swatch} style={{ background: OVERLAY_COLORS.arm }} aria-hidden />
            Throwing arm (thick)
          </span>
          <span>
            <span className={s.swatch} style={{ background: OVERLAY_COLORS.plant }} aria-hidden />
            Plant leg (thick)
          </span>
          <span>
            <span className={s.swatch} style={{ background: "#94a3b8" }} aria-hidden />
            Rest of body
          </span>
          <span>
            <span className={`${s.swatch} ${s.swatchDashed}`} aria-hidden />
            Dashed/faded = landmark not reliably seen
          </span>
        </div>
      )}
    </div>
  );
}
