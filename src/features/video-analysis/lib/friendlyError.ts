/** Turns pipeline errors into messages a thrower can act on. Pure. */

export type PoseErrorKind = "cancelled" | "decode" | "model" | "unavailable" | "other";

export interface FriendlyError {
  kind: PoseErrorKind;
  title: string;
  message: string;
}

const HEVC_HELP =
  "Videos from iPhones are often HEVC (H.265), which some browsers (e.g. Chrome or Edge on Windows) can't decode. " +
  "Re-export the clip as H.264 / MP4, set the camera to \"Most Compatible\", or try Safari.";

function nameOf(e: unknown): string {
  return typeof e === "object" && e !== null && typeof (e as { name?: unknown }).name === "string" ? (e as { name: string }).name : "";
}

function messageOf(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return "";
}

export function friendlyPoseError(e: unknown): FriendlyError {
  const name = nameOf(e);
  const msg = messageOf(e);
  if (name === "AbortError") {
    return { kind: "cancelled", title: "Analysis cancelled", message: "Pose analysis was cancelled. You can run it again or mark events manually." };
  }
  if (/not implemented/i.test(msg)) {
    return {
      kind: "unavailable",
      title: "Pose analysis isn't available yet",
      message: "Automatic pose analysis isn't available in this version. You can still step through the video and mark events manually.",
    };
  }
  if (name === "VideoDecodeError" || /decode|codec|unsupported|not supported|MEDIA_ERR|format/i.test(msg)) {
    return {
      kind: "decode",
      title: "This video couldn't be decoded",
      message: name === "VideoDecodeError" && msg ? msg : `${HEVC_HELP}${msg ? ` (Details: ${msg})` : ""}`,
    };
  }
  if (name === "PoseDetectorInitError" || /model|wasm|webgl|gpu|fetch|network|load/i.test(msg)) {
    return {
      kind: "model",
      title: "The pose model couldn't be loaded",
      message: `Check your connection and reload the page, then try again.${msg ? ` (Details: ${msg})` : ""} You can still mark events manually.`,
    };
  }
  return {
    kind: "other",
    title: "Pose analysis failed",
    message: `${msg || "Something went wrong."} You can still mark events manually.`,
  };
}
