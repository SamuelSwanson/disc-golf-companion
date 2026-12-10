/**
 * Watches the camera for one disc (learned by colour) and reports where it hit the net (issue #63).
 * Browser-only (canvas); the finding and the hit call are pure and tested in core/net/discTrack.
 */
import { detectHit, findDisc, learnDisc, type ColorFrame, type DiscProfile, type Sighting } from "../../../core/net";

const W = 160;
const H = 90;
/** Keep about this much sighting history. */
const KEEP_MS = 2000;
/** Look for a hit this often. */
const CHECK_EVERY_MS = 100;
/** Tell the page where the disc is seen at most this often (it only draws a ring). */
const SEEN_EVERY_MS = 100;

const canvas = (): { ctx: CanvasRenderingContext2D | null } => {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  return { ctx: c.getContext("2d", { willReadFrequently: true }) };
};

/** One small colour picture of the camera right now, or null when it has nothing yet. */
export function grabFrame(video: HTMLVideoElement, tMs = performance.now()): ColorFrame | null {
  const { ctx } = canvas();
  if (!ctx || video.readyState < 2) return null;
  ctx.drawImage(video, 0, 0, W, H);
  return { tMs, w: W, h: H, data: ctx.getImageData(0, 0, W, H).data };
}

/** Learn the disc from where the person tapped (picture coordinates 0–1). */
export function learnFromTap(video: HTMLVideoElement, x: number, y: number): DiscProfile | null {
  const f = grabFrame(video);
  return f && learnDisc(f, x, y);
}

export interface DiscWatch {
  stop(): void;
}

export interface DiscWatchOptions {
  aspect: number;
  near?: { x: number; y: number; radius: number };
  /** Where the disc is seen now (null = not seen); about 10 times a second. */
  onSeen?: (at: { x: number; y: number } | null) => void;
}

export function startDiscWatch(video: HTMLVideoElement, profile: DiscProfile, onHit: (s: Sighting) => void, o: DiscWatchOptions): DiscWatch {
  const { ctx } = canvas();
  let prev: ColorFrame | null = null;
  let sightings: Sighting[] = [];
  let lastCheck = 0;
  let lastSeenTell = 0;
  let reportedAt = -Infinity;
  let raf = 0;
  let stopped = false;

  const tick = (now: number) => {
    if (stopped) return;
    raf = requestAnimationFrame(tick);
    if (!ctx || video.readyState < 2) return;
    ctx.drawImage(video, 0, 0, W, H);
    const cur: ColorFrame = { tMs: now, w: W, h: H, data: ctx.getImageData(0, 0, W, H).data };
    if (prev) {
      const at = findDisc(prev, cur, profile);
      if (at) sightings.push({ tMs: now, ...at });
      if (o.onSeen && now - lastSeenTell >= SEEN_EVERY_MS) {
        lastSeenTell = now;
        o.onSeen(at);
      }
    }
    prev = cur;
    sightings = sightings.filter((s) => now - s.tMs <= KEEP_MS);
    if (now - lastCheck < CHECK_EVERY_MS) return;
    lastCheck = now;
    const hit = detectHit(sightings, now, { aspect: o.aspect, near: o.near, afterMs: reportedAt });
    if (hit) {
      reportedAt = hit.tMs;
      onHit(hit);
    }
  };
  raf = requestAnimationFrame(tick);
  return {
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
    },
  };
}
