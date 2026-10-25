/**
 * Live camera + live pose detection for the Live Coach. Browser-only.
 *
 * - Frames are never recorded or uploaded; each one is turned into landmarks and dropped.
 * - The pose model runs in the existing worker (main-thread fallback), one frame in flight at a
 *   time, so a slow device simply processes fewer frames instead of falling behind.
 * - Landmarks are in RAW camera coordinates. The front-camera preview is mirrored by CSS only.
 */
import { initFirstAvailable, type PoseDetector, type PoseDetectorInfo, type PoseModel } from "./detector";
import { MainThreadPoseDetector } from "./mainThreadDetector";
import { WorkerPoseDetector } from "./workerDetector";
import type { Landmark } from "../core/pose/types";

export type CameraFacing = "user" | "environment";

export type CameraErrorCode = "insecure" | "unsupported" | "denied" | "no-camera" | "in-use" | "failed";

export class CameraError extends Error {
  constructor(
    readonly code: CameraErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CameraError";
  }
}

export function cameraErrorFrom(e: unknown): CameraError {
  if (e instanceof CameraError) return e;
  const name = typeof e === "object" && e !== null ? (e as { name?: string }).name : undefined;
  const msg = e instanceof Error ? e.message : String(e);
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return new CameraError("denied", msg);
    case "NotFoundError":
    case "OverconstrainedError":
      return new CameraError("no-camera", msg);
    case "NotReadableError":
    case "AbortError":
      return new CameraError("in-use", msg);
    default:
      return new CameraError("failed", msg);
  }
}

/**
 * Opens the camera. Tries the requested facing first, then any camera. `frameRate` is a wish
 * (most laptop webcams stop at 30; many phones give 60 in the browser).
 */
export async function openCamera(facing: CameraFacing, opts: { frameRate?: number } = {}): Promise<MediaStream> {
  if (typeof window !== "undefined" && window.isSecureContext === false) {
    throw new CameraError("insecure", "The camera only works on a secure (https) page.");
  }
  const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
  if (!md?.getUserMedia) throw new CameraError("unsupported", "This browser can't use the camera.");
  const video: MediaTrackConstraints = { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: opts.frameRate ?? 30 } };
  try {
    return await md.getUserMedia({ video, audio: false });
  } catch (e) {
    const err = cameraErrorFrom(e);
    if (err.code === "denied") throw err;
    try {
      return await md.getUserMedia({ video: true, audio: false });
    } catch (e2) {
      throw cameraErrorFrom(e2);
    }
  }
}

export function stopStream(s: MediaStream | null): void {
  s?.getTracks().forEach((t) => {
    try {
      t.stop();
    } catch {
      /* ignore */
    }
  });
}

/** How many cameras the device reports (labels need permission; the count usually doesn't). */
export async function countCameras(): Promise<number> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === "videoinput").length;
  } catch {
    return 0;
  }
}

/** Whether the actual track faces the user (decides mirroring); falls back to what we asked for. */
export function streamFacing(s: MediaStream, asked: CameraFacing): CameraFacing {
  const fm = s.getVideoTracks()[0]?.getSettings?.().facingMode;
  if (fm === "user" || fm === "environment") return fm;
  return asked;
}

/** A pose detector for live frames. `detect` resolves to landmarks or null (nobody / skipped). */
export class LivePoseDetector {
  private detector: PoseDetector | null = null;
  private busy = false;
  private lastTs = 0;
  info: PoseDetectorInfo | null = null;

  constructor(readonly model: Extract<PoseModel, "lite" | "full">) {}

  async init(signal?: AbortSignal): Promise<PoseDetectorInfo> {
    const chosen = await initFirstAvailable(
      [() => new WorkerPoseDetector({ model: this.model }), () => new MainThreadPoseDetector({ model: this.model })],
      signal,
      (e) => console.warn("[live] worker backend unavailable, falling back to main thread:", e),
    );
    this.detector = chosen.detector;
    this.info = chosen.info;
    return chosen.info;
  }

  get isBusy(): boolean {
    return this.busy;
  }

  /**
   * Grabs the current video picture and runs the model. Returns undefined (not null) when it
   * skipped because a frame was already in flight or the video isn't ready.
   */
  async detect(video: HTMLVideoElement): Promise<Landmark[] | null | undefined> {
    if (!this.detector || this.busy || video.readyState < 2 || video.videoWidth === 0) return undefined;
    this.busy = true;
    try {
      const bitmap = await createImageBitmap(video);
      // MediaPipe VIDEO mode needs strictly increasing timestamps.
      const ts = Math.max(this.lastTs + 1, Math.round(performance.now()));
      this.lastTs = ts;
      return await this.detector.detect(bitmap, ts);
    } finally {
      this.busy = false;
    }
  }

  close(): void {
    this.detector?.close();
    this.detector = null;
  }
}
