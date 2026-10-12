/** Errors raised by the browser video pipeline. Messages are written for end users. */

export type VideoDecodeReason =
  /** The browser can't decode the video codec (typical: iPhone HEVC .mov in Chrome on Windows). */
  | "unsupported-codec"
  /** The file loaded but has no decodable picture (width/height 0, audio only). */
  | "no-video-track"
  /** Loading timed out. */
  | "timeout"
  /** Anything else reported by the media element. */
  | "load-failed";

const REEXPORT_HELP =
  "This browser can't decode this video. Videos from iPhones are often recorded in HEVC (H.265), " +
  "which some browsers (for example Chrome or Edge on Windows without the HEVC extension) can't play. " +
  "To fix it: re-export or share the clip as H.264 / \"Most Compatible\" (on iPhone: Settings → Camera → " +
  "Formats → Most Compatible, then record again; or export the video from Photos/another app as MP4 H.264), " +
  "or open this app in Safari.";

export class VideoDecodeError extends Error {
  readonly reason: VideoDecodeReason;
  constructor(reason: VideoDecodeReason, detail?: string) {
    const base =
      reason === "timeout"
        ? "The video took too long to load. It may be very large or in a format this browser can't decode. " + REEXPORT_HELP
        : REEXPORT_HELP;
    super(detail ? `${base} (Details: ${detail})` : base);
    this.name = "VideoDecodeError";
    this.reason = reason;
  }
}

/** The pose model or its runtime couldn't be loaded. */
export class PoseDetectorInitError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PoseDetectorInitError";
  }
}

/** Standard abort error (same shape as fetch() abort). */
export function abortError(): DOMException {
  return new DOMException("Pose estimation was cancelled.", "AbortError");
}

export function isAbortError(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { name?: unknown }).name === "AbortError";
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}
