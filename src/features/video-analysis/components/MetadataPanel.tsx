import { useId, useState } from "react";
import { Badge, Button, Notice } from "../../../ui/components";
import type { VideoMetadata } from "../../../video/types";
import { COMMON_FPS, formatMs, suggestFps, timingPrecision } from "../lib/frameMath";
import { formatBytes } from "../lib/format";
import s from "./va.module.css";

const PRECISION_COLOR = { enabled: "var(--q-high)", moderate: "var(--q-moderate)", low: "var(--q-low)" } as const;

export function PrecisionBadge({ fps }: { fps: number }) {
  const p = timingPrecision(fps);
  return (
    <Badge color={PRECISION_COLOR[p.level]} title={p.explanation}>
      {p.label}
    </Badge>
  );
}

/**
 * Video details and the REQUIRED frame-rate confirmation. The analysis can't start until the
 * user has confirmed (or corrected) the fps, because every timing depends on it.
 */
export function MetadataPanel({
  metadata,
  warning,
  confirmedFps,
  onConfirmFps,
  poseWillReset,
  locked = false,
}: {
  metadata: VideoMetadata;
  warning: string | null;
  confirmedFps: number | null;
  onConfirmFps: (fps: number) => void;
  /** True when changing fps would discard existing pose results. */
  poseWillReset: boolean;
  /** Disables changes (e.g. while pose analysis is running). */
  locked?: boolean;
}) {
  const id = useId();
  const initial = confirmedFps ?? suggestFps(metadata.estimatedFps);
  const [choice, setChoice] = useState<number | null>(initial);
  const [custom, setCustom] = useState<string>(initial != null && !(COMMON_FPS as readonly number[]).includes(initial) ? String(initial) : "");
  const valid = choice != null && Number.isFinite(choice) && choice >= 1 && choice <= 1000;
  const changed = valid && choice !== confirmedFps;

  return (
    <div className={s.stack}>
      {warning && <Notice tone="warning">{warning}</Notice>}
      <dl className={s.metaList}>
        <dt>File</dt>
        <dd>{metadata.fileName}</dd>
        <dt>Duration</dt>
        <dd>{metadata.durationMs > 0 ? formatMs(metadata.durationMs) : "Unknown"}</dd>
        <dt>Resolution</dt>
        <dd>{metadata.width > 0 ? `${metadata.width} × ${metadata.height}` : "Unknown"}</dd>
        <dt>Size</dt>
        <dd>{formatBytes(metadata.fileSizeBytes)}</dd>
        <dt>Estimated frame rate</dt>
        <dd>{metadata.estimatedFps != null ? `${Math.round(metadata.estimatedFps * 10) / 10} fps (best guess)` : "Couldn't be estimated"}</dd>
      </dl>

      <fieldset className={s.stack} style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className={s.fieldLegend}>Confirm the file's frame rate — how fast the video plays back (required)</legend>
        <p className={s.hint}>
          This is the frame rate of the video file as it plays; the app's best guess is preselected, so usually just confirm it. Frame numbers
          use it. Filmed in slow motion? Many phones save a 240 fps slow-mo clip to play back at 30 fps — confirm the file's rate here, then
          pick the slow-mo rate under “Filmed at” so all times are real-world times.
        </p>
        <div className={s.segmented} role="group" aria-label="Common frame rates">
          {COMMON_FPS.map((f) => (
            <Button
              key={f}
              aria-pressed={choice === f}
              onClick={() => {
                setChoice(f);
                setCustom("");
              }}
            >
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
              max={1000}
              step="any"
              value={custom}
              aria-label="Custom frame rate in fps"
              onChange={(e) => {
                setCustom(e.target.value);
                const n = Number(e.target.value);
                setChoice(e.target.value !== "" && Number.isFinite(n) ? n : null);
              }}
            />
          </label>
        </div>
        <div className={s.row}>
          <Button variant="primary" disabled={!changed || locked} onClick={() => valid && onConfirmFps(choice)} aria-describedby={`${id}-fps-status`}>
            {confirmedFps != null && changed ? `Change to ${choice} fps` : `Confirm ${valid ? `${choice} fps` : "frame rate"}`}
          </Button>
          <span id={`${id}-fps-status`} className={s.small} aria-live="polite">
            {confirmedFps != null ? (
              <>
                Confirmed: <strong>{confirmedFps} fps</strong> (playback)
              </>
            ) : (
              "Not confirmed yet."
            )}
          </span>
        </div>

        {poseWillReset && changed && (
          <Notice tone="warning">Changing the frame rate discards the pose analysis (it was sampled at the old rate). Your marked events are kept.</Notice>
        )}
      </fieldset>
    </div>
  );
}
