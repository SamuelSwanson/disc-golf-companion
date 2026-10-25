/**
 * Keeps the last few seconds of a live <video> as small ImageBitmaps, one per camera frame, so a
 * throw can be measured at the camera's full frame rate after it happened. The live pose model is
 * too slow for that (it skips frames); this buffer doesn't.
 *
 * Frames are timed on the performance.now() clock (the camera's capture time when the browser
 * reports it), so they line up with live pose times. Memory: about width × height × 4 bytes per
 * frame (640 × 360 at 60 fps for 3 s ≈ 165 MB), so keep `keepMs` short.
 */
export interface BufferedFrame {
  bitmap: ImageBitmap;
  /** performance.now() time of the frame. */
  t: number;
  /** Camera media time in seconds (steadier spacing than `t`), when known. */
  mediaTimeS: number | null;
}

interface FrameMeta {
  mediaTime?: number;
  captureTime?: number;
}

type VideoWithRvfc = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: FrameMeta) => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

export class FrameRing {
  private frames: BufferedFrame[] = [];
  private video: VideoWithRvfc | null = null;
  private handle = 0;
  private running = false;
  private lastMedia = -1;

  constructor(private readonly opts: { keepMs: number; maxWidth: number }) {}

  start(video: HTMLVideoElement): void {
    this.stop();
    this.video = video as VideoWithRvfc;
    this.running = true;
    this.schedule();
  }

  stop(): void {
    this.running = false;
    const v = this.video;
    if (v?.cancelVideoFrameCallback) v.cancelVideoFrameCallback(this.handle);
    else cancelAnimationFrame(this.handle);
    this.video = null;
  }

  /** Removes and returns the frames between `from` and `to` (performance.now() times). The caller owns them. */
  take(from: number, to: number): BufferedFrame[] {
    const out = this.frames.filter((f) => f.t >= from && f.t <= to);
    this.frames = this.frames.filter((f) => !out.includes(f));
    return out;
  }

  clear(): void {
    for (const f of this.frames) f.bitmap.close();
    this.frames = [];
  }

  dispose(): void {
    this.stop();
    this.clear();
  }

  private schedule(): void {
    const v = this.video;
    if (!this.running || !v) return;
    if (v.requestVideoFrameCallback) this.handle = v.requestVideoFrameCallback((now, meta) => this.onFrame(now, meta));
    // No per-frame callback (older browsers): grab at the display rate instead.
    else this.handle = requestAnimationFrame((now) => this.onFrame(now, {}));
  }

  private onFrame(now: number, meta: FrameMeta): void {
    const v = this.video;
    if (!this.running || !v) return;
    const media = meta.mediaTime ?? v.currentTime;
    if (v.readyState >= 2 && v.videoWidth > 0 && media !== this.lastMedia) {
      this.lastMedia = media;
      const t = meta.captureTime ?? now;
      const scale = Math.min(1, this.opts.maxWidth / v.videoWidth);
      const w = Math.round(v.videoWidth * scale), h = Math.round(v.videoHeight * scale);
      this.grab(v, w, h)
        .then((bitmap) => {
          if (!this.running) return bitmap.close();
          this.frames.push({ bitmap, t, mediaTimeS: meta.mediaTime ?? null });
          this.frames.sort((a, b) => a.t - b.t);
          while (this.frames.length > 0 && this.frames[0]!.t < t - this.opts.keepMs) this.frames.shift()!.bitmap.close();
        })
        .catch(() => undefined);
    }
    this.schedule();
  }

  private canvas: OffscreenCanvas | null = null;

  /**
   * The current picture at w × h. Drawn onto a small canvas first, so the size is guaranteed: some
   * browsers ignore createImageBitmap's resize options and would keep full-size frames (≈ 7× the memory).
   */
  private async grab(v: HTMLVideoElement, w: number, h: number): Promise<ImageBitmap> {
    if (typeof OffscreenCanvas !== "undefined") {
      if (!this.canvas || this.canvas.width !== w || this.canvas.height !== h) this.canvas = new OffscreenCanvas(w, h);
      const g = this.canvas.getContext("2d");
      if (g) {
        g.drawImage(v, 0, 0, w, h);
        return this.canvas.transferToImageBitmap();
      }
    }
    return createImageBitmap(v, { resizeWidth: w, resizeHeight: h, resizeQuality: "low" });
  }
}
