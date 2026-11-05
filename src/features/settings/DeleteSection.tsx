import { useId, useState } from "react";
import { deleteAllData } from "../../data/storage";
import { Button, Card, Notice } from "../../ui/components";
import s from "./SettingsPage.module.css";

export const DELETE_CONFIRM_WORD = "DELETE";

/** Delete-all with an in-page typed confirmation (no browser pop-up dialogs). */
export function DeleteSection({ onDeleted }: { onDeleted: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const helpId = useId();
  const confirmed = typed.trim() === DELETE_CONFIRM_WORD;

  async function onDelete() {
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    try {
      const r = await deleteAllData();
      setTyped("");
      setDone(
        `All data was deleted from this device (${r.analysesDeleted} ${r.analysesDeleted === 1 ? "analysis" : "analyses"}, ${r.liveSessionsDeleted} Live Coach ${r.liveSessionsDeleted === 1 ? "session" : "sessions"}, ${r.guidedSessionsDeleted} Guided ${r.guidedSessionsDeleted === 1 ? "Session" : "Sessions"}, ${r.throwsDeleted} ${r.throwsDeleted === 1 ? "throw" : "throws"}). Settings are back to their defaults.`,
      );
      onDeleted();
    } catch (e) {
      setError(`Deleting failed: ${e instanceof Error ? e.message : String(e)}. Some data may remain; try again or clear this site's data in your browser settings.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className={[s.section, s.danger].join(" ")}>
      <h2 id="delete" className={s.dangerTitle}>
        Delete all data
      </h2>
      <p className={s.lead}>
        Permanently removes every analysis, your Live Coach and Guided Session history, your 2-week plans, your saved throws and your settings from this browser on this device. This cannot be undone.{" "}
        <a href="#backup">Export a backup first</a> if you might want them later. Backup files you already downloaded are
        not affected.
      </p>
      <form
        className={s.row}
        onSubmit={(e) => {
          e.preventDefault();
          void onDelete();
        }}
      >
        <label htmlFor={inputId}>
          Type <strong className="mono">{DELETE_CONFIRM_WORD}</strong> to confirm:
        </label>
        <input
          id={inputId}
          className={s.textInput}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setDone(null);
          }}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-describedby={helpId}
        />
        <Button type="submit" variant="danger" disabled={!confirmed || busy}>
          {busy ? "Deleting…" : "Delete everything"}
        </Button>
      </form>
      <p id={helpId} className={s.status}>
        The button unlocks once you type the word exactly.
      </p>
      <p className={s.status} role="status">
        {done}
      </p>
      {error && <Notice tone="error">{error}</Notice>}
    </Card>
  );
}
