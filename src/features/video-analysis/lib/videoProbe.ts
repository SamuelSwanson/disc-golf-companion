import { readVideoMetadata } from "../../../video/poseRunner";
import type { VideoMetadata } from "../../../video/types";

/** Read duration/size from a <video> element. Used only when readVideoMetadata is unavailable. */
function probeElement(url: string): Promise<{ durationMs: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    const timer = window.setTimeout(() => reject(new Error("timeout")), 10000);
    v.onloadedmetadata = () => {
      window.clearTimeout(timer);
      resolve({ durationMs: Number.isFinite(v.duration) ? v.duration * 1000 : 0, width: v.videoWidth, height: v.videoHeight });
    };
    v.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("This browser couldn't decode the video."));
    };
    v.src = url;
  });
}

export interface MetadataResult {
  metadata: VideoMetadata;
  /** Shown to the user when the full metadata reader failed and a fallback was used. */
  warning: string | null;
}

/** readVideoMetadata with a graceful fallback so the user can always continue. */
export async function loadMetadata(file: File, url: string | null): Promise<MetadataResult> {
  try {
    return { metadata: await readVideoMetadata(file), warning: null };
  } catch (e) {
    const base: VideoMetadata = {
      fileName: file.name,
      fileSizeBytes: file.size,
      mimeType: file.type,
      durationMs: 0,
      width: 0,
      height: 0,
      estimatedFps: null,
      fingerprint: `fallback:${file.size}:${file.name}`,
    };
    let probeError: string | null = null;
    if (url) {
      try {
        Object.assign(base, await probeElement(url));
      } catch (pe) {
        probeError = pe instanceof Error ? pe.message : String(pe);
      }
    }
    const detail = e instanceof Error ? e.message : String(e);
    return {
      metadata: base,
      warning: probeError
        ? `The video couldn't be read: ${probeError} If it's an iPhone HEVC clip, re-export it as H.264 / MP4.`
        : `Detailed video information isn't available (${detail}). Frame rate could not be estimated — enter it below.`,
    };
  }
}
