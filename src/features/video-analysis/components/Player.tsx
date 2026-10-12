import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { PoseFrame, ThrowSetup } from "../../../core/pose/types";
import type { PlaybackController, Presentation } from "../hooks/usePlayback";
import type { OverlayAnnotation } from "../../../core/review/types";
import { buildAnnotations, buildSkeleton, highlightFor, OVERLAY_COLORS, overlayLayout, paintAnnotations, paintSkeleton, TONE_COLORS } from "../lib/overlay";
import { buildPoseTimeline, frameAt, resolvePresentedPose, type PoseMatch } from "../lib/poseFrames";
import { PlayerControls } from "./PlayerControls";
import s from "./va.module.css";

const DECODE_HELP =
  "This browser couldn't play the video. iPhone HEVC (H.265) clips often fail in Chrome/Edge on Windows — re-export as H.264 / MP4 or set the camera to \"Most Compatible\".";

/** Opacity of a pose whose timestamp only roughly matches the picture. */
const APPROX_OPACITY = 0.4;

const SYNC_STYLE: CSSProperties = {
  position: "absolute",
  right: 8,
  top: 8,
  maxWidth: "calc(100% - 16px)",
  background: "rgb(0 0 0 / 0.72)",
  color: "#fff",
  font: "12px/1.35 var(--font-mono, ui-monospace, monospace)",
  padding: "4px 8px",
  borderRadius: 6,
  pointerEvents: "none",
  whiteSpace: "pre",
  overflow: "hidden",
};

export interface VideoElementInfo {
  durationMs: number;
  width: number;
  height: number;
}

const NOT_MATCHED: PoseMatch = { status: "none", frame: undefined, candidate: undefined, deltaMs: null };

function fmtMs(ms: number | null | undefined, digits = 1): string {
  return ms == null || !Number.isFinite(ms) ? "—" : `${ms.toFixed(digits)} ms`;
}

/**
 * The core player: a <video> (or, without a video, a dark stage for skeleton-only replay) with a
 * canvas overlay drawing the pose for the current frame, plus frame-accurate controls.
 *
 * Sync: with a video, the overlay is redrawn when a picture is actually presented
 * (requestVideoFrameCallback via the controller) and the pose is chosen by its recorded
 * timestamp, not by an index computed from currentTime. After a seek the old pose stays up
 * until the new picture is on screen. Canvas size and picture placement are recomputed from
 * the live canvas box and the video's intrinsic size on every draw.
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
  annotations,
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
  /** Review flags to draw on the skeleton at this frame (from annotationsAtFrame). */
  annotations?: OverlayAnnotation[];
}) {
  const videoElRef = useRef<HTMLVideoElement>(null);
  const { bindVideo, setPresentHandler, fps } = controller;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoNoteRef = useRef<HTMLSpanElement>(null);
  const syncRef = useRef<HTMLDivElement>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [showUnreliable, setShowUnreliable] = useState(true);
  const [syncCheck, setSyncCheck] = useState(false);
  const highlight = useMemo(() => highlightFor(setup), [setup]);
  const timeline = useMemo(() => buildPoseTimeline(frames), [frames]);
  const skeletonOnly = !videoUrl;
  const replayFrame = skeletonOnly ? controller.frame : -1;
  const mw = mediaWidth > 0 ? mediaWidth : 16;
  const mh = mediaHeight > 0 ? mediaHeight : 9;
  /** Last picture reported by the controller (video mode). */
  const presentationRef = useRef<Presentation | null>(null);

  // Hand the <video> element to the playback controller.
  useEffect(() => {
    bindVideo(videoElRef.current);
    return () => bindVideo(null);
  }, [bindVideo, videoUrl]);

  /** Draw the overlay for the picture on screen; returns the pose frame index drawn (or null). */
  const paint = useCallback((): number | null => {
    const p = presentationRef.current;
    let match: PoseMatch;
    if (skeletonOnly) {
      const f = frameAt(frames, replayFrame);
      match = f ? { status: "matched", frame: f, candidate: f, deltaMs: 0 } : NOT_MATCHED;
    } else {
      match = p ? resolvePresentedPose(timeline, frames, p, fps) : NOT_MATCHED;
    }
    const pose = match.status === "none" ? undefined : match.frame;
    const landmarks = pose?.landmarks ?? null;

    // Video-mode status note (skeleton mode renders its note declaratively).
    const noteEl = videoNoteRef.current;
    if (noteEl) {
      let text = "";
      if (showOverlay && !skeletonOnly && frames.length > 0 && p) {
        if (match.status === "none") text = "No pose for this exact video frame";
        else if (!landmarks) text = "No person detected in this frame";
        else if (match.status === "approx") text = "Pose timing uncertain (faded)";
      }
      noteEl.textContent = text;
      noteEl.hidden = text === "";
    }

    const syncEl = syncRef.current;
    if (syncEl) {
      if (skeletonOnly) {
        syncEl.textContent = `skeleton replay (no video)\nframe ${replayFrame} · pose ${pose ? `#${pose.frameIndex} ${fmtMs(pose.timeMs)}` : "—"}`;
      } else {
        const video = p ? `${fmtMs(p.mediaTimeMs)} (${p.source})` : "—";
        const cand = match.candidate;
        syncEl.textContent =
          `video  ${video}\n` +
          `pose   ${cand ? `#${cand.frameIndex} ${fmtMs(cand.timeMs)}` : "—"}\n` +
          `Δ      ${fmtMs(match.deltaMs, 2)} · ${match.status}` +
          (fps > 0 ? ` (frame = ${fmtMs(1000 / fps)})` : "");
      }
    }

    const drawn = pose ? pose.frameIndex : null;
    const canvas = canvasRef.current;
    if (!canvas) return drawn;
    const box = canvas.getBoundingClientRect();
    const v = videoElRef.current;
    const mediaW = v && v.videoWidth > 0 ? v.videoWidth : mw;
    const mediaH = v && v.videoHeight > 0 ? v.videoHeight : mh;
    const layout = overlayLayout(box.width, box.height, mediaW, mediaH, window.devicePixelRatio || 1);
    if (layout.pixelWidth <= 0 || layout.pixelHeight <= 0) return drawn;
    if (canvas.width !== layout.pixelWidth) canvas.width = layout.pixelWidth;
    if (canvas.height !== layout.pixelHeight) canvas.height = layout.pixelHeight;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      return drawn;
    }
    if (!ctx) return drawn;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!showOverlay || !landmarks) return drawn;
    const exact = match.status === "matched";
    const rect = layout.rect;
    const notes = exact && annotations && annotations.length > 0 ? buildAnnotations(landmarks, rect, annotations) : null;
    if (notes) paintAnnotations(ctx, notes, layout.scale, "under");
    paintSkeleton(ctx, buildSkeleton(landmarks, rect, { showUnreliable, highlight }), layout.scale, compact ? 2 : 3, exact ? 1 : APPROX_OPACITY);
    if (notes) paintAnnotations(ctx, notes, layout.scale, "over");
    return drawn;
  }, [skeletonOnly, frames, replayFrame, timeline, fps, showOverlay, showUnreliable, highlight, annotations, compact, mw, mh]);

  const paintRef = useRef(paint);

  // Repaint whenever anything the drawing depends on changes (toggles, pose data, annotations,
  // replay frame, sync-check visibility).
  useEffect(() => {
    paintRef.current = paint;
    paint();
  }, [paint, syncCheck]);

  // Redraw exactly when the video presents a picture.
  useEffect(() => {
    if (skeletonOnly || !setPresentHandler) return;
    setPresentHandler((p) => {
      presentationRef.current = p;
      return paintRef.current();
    });
    return () => setPresentHandler(null);
  }, [setPresentHandler, skeletonOnly]);

  // Keep the canvas mapping fresh on resize / orientation change / video size change / DPR change.
  useEffect(() => {
    const repaint = () => paintRef.current();
    const canvas = canvasRef.current;
    const video = videoElRef.current;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(repaint);
      if (canvas) ro.observe(canvas);
      if (video) ro.observe(video);
    }
    window.addEventListener("resize", repaint);
    window.addEventListener("orientationchange", repaint);
    video?.addEventListener("resize", repaint);
    let mq: MediaQueryList | null = null;
    const onDpr = () => {
      mq?.removeEventListener("change", onDpr);
      watchDpr();
      repaint();
    };
    const watchDpr = () => {
      if (typeof window.matchMedia !== "function") return;
      mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      mq.addEventListener?.("change", onDpr);
    };
    watchDpr();
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", repaint);
      window.removeEventListener("orientationchange", repaint);
      video?.removeEventListener("resize", repaint);
      mq?.removeEventListener?.("change", onDpr);
    };
  }, [videoUrl]);

  let note: string | null = null;
  if (showOverlay && skeletonOnly) {
    const poseFrame = frameAt(frames, controller.frame);
    if (frames.length === 0) note = "No pose data saved for this analysis";
    else if (!poseFrame) note = "Frame not analysed";
    else if (!poseFrame.landmarks) note = "No person detected in this frame";
  }

  return (
    <div className={s.stack}>
      <div className={[s.stage, skeletonOnly && s.stageSkeleton].filter(Boolean).join(" ")} style={{ aspectRatio: `${mw} / ${mh}` }}>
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
        {!skeletonOnly && <span ref={videoNoteRef} className={s.stageNote} hidden />}
        {syncCheck && <div ref={syncRef} style={SYNC_STYLE} aria-label="Sync check readout" />}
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
        <label title="Shows the video time, the time of the pose drawn and the difference — useful when reporting a skeleton that looks out of sync.">
          <input type="checkbox" checked={syncCheck} onChange={(e) => setSyncCheck(e.target.checked)} />
          Sync check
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
          {annotations !== undefined && (
            <span>
              <span className={s.swatch} style={{ background: TONE_COLORS["worth-a-look"] }} aria-hidden />
              Glow / ! = worth a look, ? = couldn&apos;t see clearly (review moments)
            </span>
          )}
        </div>
      )}
    </div>
  );
}
