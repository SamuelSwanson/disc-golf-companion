import type { Landmark, ThrowSetup } from "../../../core/pose/types";
import { buildSkeleton, highlightFor, paintSkeleton } from "./overlay";

export function thumbnailSize(srcW: number, srcH: number, targetW = 240): { width: number; height: number } {
  const w = srcW > 0 ? srcW : 16;
  const h = srcH > 0 ? srcH : 9;
  return { width: targetW, height: Math.max(1, Math.round((targetW * h) / w)) };
}

/**
 * Small JPEG of the current frame (video picture when available, plus the skeleton), ~240 px wide.
 * Returns null when the browser can't produce one (e.g. no canvas support).
 */
export function captureThumbnail(opts: {
  video: HTMLVideoElement | null;
  mediaWidth: number;
  mediaHeight: number;
  landmarks: readonly Landmark[] | null;
  setup: ThrowSetup;
}): string | null {
  try {
    const { width, height } = thumbnailSize(opts.mediaWidth, opts.mediaHeight);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#0b1117";
    ctx.fillRect(0, 0, width, height);
    const v = opts.video;
    if (v && v.readyState >= 2 && v.videoWidth > 0) ctx.drawImage(v, 0, 0, width, height);
    const list = buildSkeleton(opts.landmarks, { x: 0, y: 0, width, height }, { showUnreliable: false, highlight: highlightFor(opts.setup) });
    paintSkeleton(ctx, list, 1, 1.5);
    const url = canvas.toDataURL("image/jpeg", 0.75);
    return url.startsWith("data:image") ? url : null;
  } catch {
    return null;
  }
}
