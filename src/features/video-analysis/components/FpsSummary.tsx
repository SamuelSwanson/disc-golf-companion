import { effectiveCaptureFps, slowMotionFactor } from "../../../core/timing";
import { PrecisionBadge } from "./MetadataPanel";

/** "240 fps" or "Filmed at 240 fps (plays at 30 fps)", with the real-world timing precision badge. */
export function FpsSummary({ playbackFps, captureFps }: { playbackFps: number; captureFps: number | null | undefined }) {
  const cap = effectiveCaptureFps(playbackFps, captureFps);
  const slow = slowMotionFactor(playbackFps, captureFps) !== 1;
  return (
    <span>
      {slow ? `Filmed at ${cap} fps (plays at ${playbackFps} fps)` : `${playbackFps} fps`} <PrecisionBadge fps={cap} />
    </span>
  );
}
