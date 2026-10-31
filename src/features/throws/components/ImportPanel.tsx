import { useId, useRef, useState } from "react";
import { parseCsv, type CsvTable } from "../../../core/csv";
import { newId } from "../../../data/backup/backup";
import { readFileAsText } from "../../../data/backup/download";
import { addThrows, existingDedupeKeys } from "../../../data/repositories/throws";
import { Button, Notice } from "../../../ui/components";
import {
  convertRows,
  detectTechDisc,
  groupSkipped,
  guessMapping,
  planThrowImport,
  type ColumnMapping,
  type SkippedRow,
  type ThrowImportPlan,
} from "../lib/csvImport";
import { MappingStep } from "./MappingStep";
import s from "../throws.module.css";

type Format = "techdisc" | "mapped";

type State =
  | { step: "idle" }
  | { step: "reading" }
  | { step: "error"; message: string }
  | { step: "mapping"; fileName: string; table: CsvTable; mapping: ColumnMapping }
  | { step: "preview"; fileName: string; table: CsvTable; mapping: ColumnMapping; format: Format; plan: ThrowImportPlan; saving: boolean }
  | { step: "done"; fileName: string; added: number; alreadyImported: number; skipped: SkippedRow[] };

const MAX_LINES_SHOWN = 8;

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Import a CSV of throws: read the file on this device (never uploaded), recognise a TechDisc
 * export or ask which column is which, preview (new / already imported / skipped), then save.
 */
export function ImportPanel({ onImported, primary = false }: { onImported: () => void; primary?: boolean }) {
  const [state, setState] = useState<State>({ step: "idle" });
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  function reset() {
    setState({ step: "idle" });
    if (inputRef.current) inputRef.current.value = "";
  }

  async function preview(fileName: string, table: CsvTable, mapping: ColumnMapping, format: Format) {
    const converted = convertRows(table, mapping, {
      format,
      fileName,
      batchId: newId(),
      importedAt: new Date().toISOString(),
      makeId: newId,
    });
    const existing = await existingDedupeKeys(converted.throws.map((t) => t.dedupeKey));
    setState({ step: "preview", fileName, table, mapping, format, plan: planThrowImport(converted, existing), saving: false });
  }

  async function onFile(file: File | undefined) {
    if (!file) return reset();
    setState({ step: "reading" });
    try {
      const table = parseCsv(await readFileAsText(file));
      if (table.header.length === 0 || table.rows.length === 0) {
        return setState({ step: "error", message: "This file has no rows to import. Check that it is the CSV file (not a screenshot or PDF) and that it isn't empty." });
      }
      const techDisc = detectTechDisc(table.header);
      if (techDisc) await preview(file.name, table, techDisc, "techdisc");
      else setState({ step: "mapping", fileName: file.name, table, mapping: guessMapping(table.header) });
    } catch (e) {
      setState({ step: "error", message: `The file could not be read: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  async function onSave() {
    if (state.step !== "preview") return;
    setState({ ...state, saving: true });
    try {
      const added = await addThrows(state.plan.toAdd);
      setState({
        step: "done",
        fileName: state.fileName,
        added,
        // Anything not added was saved by something else in the meantime, so it's already here.
        alreadyImported: state.plan.alreadyImported + (state.plan.toAdd.length - added),
        skipped: state.plan.skipped,
      });
      if (inputRef.current) inputRef.current.value = "";
      onImported();
    } catch (e) {
      setState({ step: "error", message: `Saving failed and nothing was changed: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  const busy = state.step === "reading" || (state.step === "preview" && state.saving);

  return (
    <div className={s.importPanel}>
      <div className={s.row}>
        <input
          id={inputId}
          ref={inputRef}
          className={s.fileInput}
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        <label htmlFor={inputId} className={[s.fileButton, primary && s.fileButtonPrimary].filter(Boolean).join(" ")}>
          Import CSV
        </label>
        <span className={s.hint}>The file is read on this device and never uploaded.</span>
      </div>

      {state.step === "reading" && (
        <p className={s.hint} role="status">
          Reading the file…
        </p>
      )}

      {state.step === "error" && (
        <Notice tone="error">
          <strong>This file can&apos;t be imported.</strong> {state.message}
        </Notice>
      )}

      {state.step === "mapping" && (
        <MappingStep
          fileName={state.fileName}
          table={state.table}
          mapping={state.mapping}
          onChange={(mapping) => setState({ ...state, mapping })}
          onContinue={() => void preview(state.fileName, state.table, state.mapping, "mapped")}
          onCancel={reset}
        />
      )}

      {state.step === "preview" && (
        <div className={s.stack} aria-live="polite">
          <h3 className={s.flush}>Preview of “{state.fileName}”</h3>
          <p className={s.flush}>
            {state.format === "techdisc"
              ? "Recognised as a TechDisc export."
              : "Read with the columns you picked."}
          </p>
          <ImportCounts added={state.plan.toAdd.length} alreadyImported={state.plan.alreadyImported} skipped={state.plan.skipped} future />
          <div className={s.row}>
            <Button variant="primary" onClick={() => void onSave()} disabled={state.saving || state.plan.toAdd.length === 0}>
              {state.saving ? "Saving…" : state.plan.toAdd.length === 0 ? "Nothing new to import" : `Import ${plural(state.plan.toAdd.length, "throw", "throws")}`}
            </Button>
            {state.format === "mapped" && (
              <Button onClick={() => setState({ step: "mapping", fileName: state.fileName, table: state.table, mapping: state.mapping })} disabled={state.saving}>
                Change columns
              </Button>
            )}
            <Button onClick={reset} disabled={state.saving}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {state.step === "done" && (
        <Notice tone="info">
          <p role="status" className={s.flush}>
            <strong>Import from “{state.fileName}” finished.</strong>
          </p>
          <ImportCounts added={state.added} alreadyImported={state.alreadyImported} skipped={state.skipped} />
          <Button size="small" onClick={reset}>
            Close
          </Button>
        </Notice>
      )}
    </div>
  );
}

/** "N new, M already imported, K rows skipped" plus why rows were skipped. */
function ImportCounts({ added, alreadyImported, skipped, future = false }: { added: number; alreadyImported: number; skipped: SkippedRow[]; future?: boolean }) {
  const groups = groupSkipped(skipped);
  return (
    <>
      <p className={s.flush}>
        <strong>{added}</strong> {future ? "new" : "added"} · <strong>{alreadyImported}</strong> already imported ·{" "}
        <strong>{skipped.length}</strong> {skipped.length === 1 ? "row" : "rows"} skipped
      </p>
      {groups.length > 0 && (
        <ul className={s.details}>
          {groups.map((g) => (
            <li key={g.reason}>
              {plural(g.lines.length, "row", "rows")}: {g.text} ({g.lines.length === 1 ? "line" : "lines"} {g.lines.slice(0, MAX_LINES_SHOWN).join(", ")}
              {g.lines.length > MAX_LINES_SHOWN ? ", …" : ""})
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
