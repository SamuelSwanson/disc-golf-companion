import { useId, useState, type ReactNode } from "react";
import { Button, Notice } from "../../../ui/components";
import s from "./va.module.css";

/** Compact save bar: title field + Save, with notes tucked behind a toggle. */
export function SaveBar({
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
  /** Extra actions at the end of the bar (e.g. delete). */
  children?: ReactNode;
}) {
  const id = useId();
  const [showNotes, setShowNotes] = useState(notes.trim() !== "");
  return (
    <section className={s.saveBar} aria-label="Save">
      <div className={s.saveLine}>
        <label htmlFor={`${id}-title`} className={s.saveLabel}>
          Title
        </label>
        <input id={`${id}-title`} className={`${s.input} ${s.saveTitle}`} value={title} onChange={(e) => onTitle(e.target.value)} maxLength={120} />
        <Button variant="primary" onClick={onSave} disabled={saving || disabled}>
          {saving ? "Saving…" : saveLabel}
        </Button>
        <Button size="small" aria-expanded={showNotes} aria-controls={`${id}-notes`} onClick={() => setShowNotes((v) => !v)}>
          {showNotes ? "Hide notes" : "Notes"}
        </Button>
        {status && (
          <span className={s.small} aria-live="polite">
            {status}
          </span>
        )}
        {children}
      </div>
      {showNotes && (
        <div className={s.field}>
          <label htmlFor={`${id}-notes`}>Notes</label>
          <textarea id={`${id}-notes`} value={notes} onChange={(e) => onNotes(e.target.value)} />
        </div>
      )}
      <p className={s.hint}>Saved on this device only (landmarks, events, measurements and a small thumbnail — not the video file).</p>
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}
