import { Button, Notice } from "../../../ui/components";
import type { PoseRunStatus } from "../hooks/usePoseRun";
import s from "./va.module.css";

/** "Analyse movement" button, progress bar, cancel and friendly errors. */
export function PoseRunPanel({
  status,
  disabled,
  hasPose,
  onStart,
  onCancel,
}: {
  status: PoseRunStatus;
  disabled: boolean;
  hasPose: boolean;
  onStart: () => void;
  onCancel: () => void;
}) {
  if (status.state === "running") {
    const pct = status.framesTotal > 0 ? Math.round((status.framesDone / status.framesTotal) * 100) : null;
    return (
      <div className={s.stack} aria-live="polite">
        <label className={s.small}>
          {status.framesTotal > 0
            ? `Analysing movement… frame ${status.framesDone} of ${status.framesTotal} (${pct} %)`
            : "Loading the pose model and preparing the video…"}
          <progress className={s.progress} max={status.framesTotal || undefined} value={status.framesTotal ? status.framesDone : undefined} />
        </label>
        <div className={s.row}>
          <Button onClick={onCancel}>Cancel</Button>
          <span className={s.hint}>Runs on this device. You can keep stepping through the video meanwhile.</span>
        </div>
      </div>
    );
  }
  return (
    <div className={s.stack}>
      {status.state === "error" && (
        <Notice tone={status.error.kind === "cancelled" ? "info" : "error"}>
          <strong>{status.error.title}.</strong> {status.error.message}
        </Notice>
      )}
      {status.state === "done" && (
        <Notice>
          Pose found in {Math.round(status.detectionRate * 100)} % of frames ({status.modelUsed} model, {(status.processingMs / 1000).toFixed(1)} s).
          Check the automatic events below and correct any that are off.
        </Notice>
      )}
      <div className={s.row}>
        <Button variant="primary" disabled={disabled} onClick={onStart}>
          {hasPose ? "Re-run movement analysis" : "Analyse movement"}
        </Button>
        <span className={s.hint}>
          {disabled ? "Confirm the frame rate first." : "Finds the body landmarks in every frame. You can also skip this and mark events by hand."}
        </span>
      </div>
    </div>
  );
}
