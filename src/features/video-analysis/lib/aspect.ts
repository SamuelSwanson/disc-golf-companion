/** Video width ÷ height, or null when the dimensions are unknown. */
export function aspectOf(video: { width: number; height: number } | null | undefined): number | null {
  if (!video || !(video.width > 0) || !(video.height > 0)) return null;
  return video.width / video.height;
}
