import { useId } from "react";
import type { CameraView, Handedness, TargetDirection, ThrowSetup, ThrowStyle } from "../../../core/pose/types";
import { TARGET_TEXT, VIEW_TEXT } from "../lib/format";
import s from "./va.module.css";

/** Throwing style, hand, camera view and target direction. */
export function SetupForm({ setup, onChange, disabled }: { setup: ThrowSetup; onChange: (patch: Partial<ThrowSetup>) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className={s.stack}>
      <div className={s.formGrid}>
        <div className={s.field}>
          <label htmlFor={`${id}-style`}>Throwing style</label>
          <select id={`${id}-style`} value={setup.style} disabled={disabled} onChange={(e) => onChange({ style: e.target.value as ThrowStyle })}>
            <option value="backhand">Backhand</option>
            <option value="forehand">Forehand (sidearm)</option>
          </select>
        </div>
        <div className={s.field}>
          <label htmlFor={`${id}-hand`}>Throwing hand</label>
          <select id={`${id}-hand`} value={setup.handedness} disabled={disabled} onChange={(e) => onChange({ handedness: e.target.value as Handedness })}>
            <option value="right">Right</option>
            <option value="left">Left</option>
          </select>
        </div>
        <div className={s.field}>
          <label htmlFor={`${id}-view`}>Camera view</label>
          <select id={`${id}-view`} value={setup.view} disabled={disabled} onChange={(e) => onChange({ view: e.target.value as CameraView })}>
            {(Object.keys(VIEW_TEXT) as CameraView[]).map((v) => (
              <option key={v} value={v}>
                {VIEW_TEXT[v]}
              </option>
            ))}
          </select>
        </div>
        <div className={s.field}>
          <label htmlFor={`${id}-target`}>Target direction</label>
          <select
            id={`${id}-target`}
            value={setup.targetDirection}
            disabled={disabled}
            onChange={(e) => onChange({ targetDirection: e.target.value as TargetDirection })}
            aria-describedby={`${id}-target-hint`}
          >
            {(Object.keys(TARGET_TEXT) as TargetDirection[]).map((v) => (
              <option key={v} value={v}>
                {TARGET_TEXT[v]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p id={`${id}-target-hint`} className={s.hint}>
        Target direction tells the app which way is "forward" in the picture: for a side view, is the target off the left or right edge? For
        a rear view it's usually "away from the camera". Hand and style decide which arm is the throwing arm and which foot is the plant foot —
        labels are never mirrored.
      </p>
    </div>
  );
}
