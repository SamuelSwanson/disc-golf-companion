/**
 * Samples the camera picture into small greyscale frames and asks core/net/impact for a suggested hit
 * (issue #63, experimental). Browser-only (canvas); the detection itself is pure and tested.
 */
import { suggestImpact, type GreyFrame, type ImpactSuggestion } from "../../../core/net";

const W = 96;
const H = 54;
/** Keep about this much of the latest picture history. */
const KEEP_MS = 1500;
/** Look for a hit this often. */
const CHECK_EVERY_MS = 250;

export interface AutoHit {
  stop(): void;
  /** Forget what has been seen (after a hit was accepted or dismissed). */
  clear(): void;
}

/** Starts watching `video`; `onSuggest` gets each new suggestion once. */
export function startAutoHit(video: HTMLVideoElement, aspect: number, onSuggest: (s: ImpactSuggestion) => void): AutoHit {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  let frames: GreyFrame[] = [];
  let raf = 0;
  let lastCheck = 0;
  let lastSuggestedAt = -Infinity;
  let stopped = false;

  const tick = (now: number) => {
    if (stopped) return;
    raf = requestAnimationFrame(tick);
    if (!ctx || video.readyState < 2) return;
    ctx.drawImage(video, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;
    const grey = new Uint8Array(W * H);
    for (let i = 0; i < grey.length; i++) grey[i] = (px[i * 4]! * 77 + px[i * 4 + 1]! * 150 + px[i * 4 + 2]! * 29) >> 8;
    frames.push({ tMs: now, data: grey });
    frames = frames.filter((f) => now - f.tMs <= KEEP_MS);
    if (now - lastCheck < CHECK_EVERY_MS) return;
    lastCheck = now;
    const s = suggestImpact(frames, W, H, aspect);
    if (!s) return;
    const at = frames[Math.min(s.frame, frames.length - 1)]!.tMs;
    if (at <= lastSuggestedAt + KEEP_MS) return;
    lastSuggestedAt = at;
    onSuggest(s);
  };
  raf = requestAnimationFrame(tick);
  return {
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
    },
    clear() {
      frames = [];
    },
  };
}
