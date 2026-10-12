import { useId, type ReactNode } from "react";
import { Button, Card, Notice } from "../../../ui/components";
import s from "./va.module.css";

/** Title + notes + save button. */
export function SavePanel({
  title,
  notes,
  onTitle,
  onNotes,
  onSave,
  saving,
  error,
  saveLabel = "Save analysis",
  status,
  disabled,
  children,
}: {
  title: string;
  notes: string;
  onTitle: (v: string) => void;
  onNotes: (v: string) => void;
  onSave: () => void;
  saving: boolean;
  error: string | null;
  saveLabel?: string;
  status?: string | null;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <Card>
      <div className={s.stack}>
        <h2>Save</h2>
        <div className={s.field}>
          <label htmlFor={`${id}-title`}>Title</label>
          <input id={`${id}-title`} value={title} onChange={(e) => onTitle(e.target.value)} maxLength={120} />
        </div>
        <div className={s.field}>
          <label htmlFor={`${id}-notes`}>Notes</label>
          <textarea id={`${id}-notes`} value={notes} onChange={(e) => onNotes(e.target.value)} />
        </div>
        <p className={s.hint}>Saves the landmarks, events, measurements and a small thumbnail on this device. The video file itself is not stored.</p>
        {error && <Notice tone="error">{error}</Notice>}
        <div className={s.row}>
          <Button variant="primary" onClick={onSave} disabled={saving || disabled}>
            {saving ? "Saving…" : saveLabel}
          </Button>
          {status && (
            <span className={s.small} aria-live="polite">
              {status}
            </span>
          )}
          {children}
        </div>
      </div>
    </Card>
  );
}
