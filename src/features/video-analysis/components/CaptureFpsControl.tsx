import { useId, useState } from "react";
import { describeTimebase, effectiveCaptureFps } from "../../../core/timing";
import { Button, Notice } from "../../../ui/components";
import { timingPrecision } from "../lib/frameMath";
import { PrecisionBadge } from "./MetadataPanel";
import s from "./va.module.css";

const CAPTURE_CHOICES = [30, 60, 120, 240] as const;

/**
 * "Filmed at" — the frame rate the CAMERA recorded, separate from the file's playback rate.
 * Slow-motion phone clips are often recorded at 120/240 fps but saved to play at 30 fps; without
 * this every time would be 4–8× too long. `captureFps` null = same as the file (normal speed).
 */
export function CaptureFpsControl({
  playbackFps,
  captureFps,
  onChange,
  disabled = false,
}: {
  playbackFps: number;
  captureFps: number | null;
  onChange: (captureFps: number | null) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const current = effectiveCaptureFps(playbackFps, captureFps);
  const [custom, setCustom] = useState<string>(
    captureFps != null && !(CAPTURE_CHOICES as readonly number[]).includes(captureFps) ? String(captureFps) : "",
  );
  const customN = Number(custom);
  const customValid = custom !== "" && Number.isFinite(customN) && customN >= 1 && customN <= 2000;
  const pick = (n: number | null) => onChange(n == null || n === playbackFps ? null : n);

  return (
    <fieldset className={s.stack} style={{ border: 0, padding: 0, margin: 0 }} aria-describedby={`${id}-help`}>
      <legend className={s.fieldLegend}>Filmed at (real-world frame rate)</legend>
      <p id={`${id}-help`} className={s.hint}>
        If you filmed in slow-mo, pick the slow-mo rate your phone used (for example 240). Slow-motion clips are often saved to play back at
        30 fps, so the app needs to know how fast the camera really filmed — otherwise every time it shows would be several times too long.
        For a normal-speed video, leave it on “Same as the file”.
      </p>
      <div className={s.segmented} role="group" aria-label="Filmed at">
        <Button aria-pressed={captureFps == null} disabled={disabled} onClick={() => { setCustom(""); pick(null); }}>
          Same as the file ({playbackFps} fps)
        </Button>
        {CAPTURE_CHOICES.filter((f) => f !== playbackFps).map((f) => (
          <Button key={f} aria-pressed={captureFps === f} disabled={disabled} onClick={() => { setCustom(""); pick(f); }}>
            {f} fps
          </Button>
        ))}
        <label className={s.row}>
          <span className={s.small}>Other:</span>
          <input
            className={`${s.input} ${s.customFps}`}
            type="number"
            inputMode="decimal"
            min={1}
            max={2000}
            step="any"
            value={custom}
            disabled={disabled}
            aria-label="Custom filmed-at frame rate in fps"
            onChange={(e) => setCustom(e.target.value)}
          />
          <Button size="small" disabled={disabled || !customValid || customN === current} onClick={() => pick(customN)}>
            Use
          </Button>
        </label>
      </div>
      <p className={s.small} aria-live="polite" style={{ margin: 0 }}>
        This clip: {describeTimebase(playbackFps, captureFps)}. <PrecisionBadge fps={current} />
      </p>
      <p className={s.hint}>{timingPrecision(current).explanation}</p>
      {captureFps != null && captureFps < playbackFps && (
        <Notice tone="warning">The filmed-at rate is lower than the file's rate, which would mean a sped-up (time-lapse) clip. Check this is right.</Notice>
      )}
    </fieldset>
  );
}
