import { useId, useRef, useState } from "react";
import {
  applyImport,
  backupFileName,
  downloadBackup,
  parseBackup,
  planImport,
  readFileAsText,
  StalePlanError,
  type BackupError,
  type ConflictPolicy,
  type ImportPlan,
  type ImportResult,
} from "../../data/backup";
import { Button, Card, Notice } from "../../ui/components";
import { formatDateTime } from "./format";
import { RadioGroup } from "./RadioGroup";
import s from "./SettingsPage.module.css";

type State =
  | { step: "idle" }
  | { step: "reading" }
  | { step: "error"; error: BackupError }
  | { step: "preview"; plan: ImportPlan; fileName: string; warnings: string[] }
  | { step: "applying"; plan: ImportPlan; fileName: string; warnings: string[] }
  | { step: "done"; result: ImportResult; fileName: string };

const MAX_CONFLICTS_SHOWN = 8;

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

export function ImportSection({ onImported }: { onImported: () => void }) {
  const [state, setState] = useState<State>({ step: "idle" });
  const [policy, setPolicy] = useState<ConflictPolicy>("skip");
  const [restoreSettings, setRestoreSettings] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  function reset() {
    setState({ step: "idle" });
    setPolicy("skip");
    setRestoreSettings(false);
    setApplyError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function onFile(file: File | undefined) {
    setApplyError(null);
    if (!file) return reset();
    setState({ step: "reading" });
    try {
      const text = await readFileAsText(file);
      const parsed = parseBackup(text);
      if (!parsed.ok) return setState({ step: "error", error: parsed.error });
      const plan = await planImport(parsed.backup);
      setPolicy("skip");
      setRestoreSettings(false);
      setState({ step: "preview", plan, fileName: file.name, warnings: parsed.warnings });
    } catch (e) {
      setState({
        step: "error",
        error: { code: "invalid-json", message: `The file could not be read: ${e instanceof Error ? e.message : String(e)}`, details: [] },
      });
    }
  }

  async function onApply() {
    if (state.step !== "preview") return;
    setApplyError(null);
    setState({ ...state, step: "applying" });
    try {
      const result = await applyImport(state.plan, { conflict: policy, restoreSettings });
      setState({ step: "done", result, fileName: state.fileName });
      if (inputRef.current) inputRef.current.value = "";
      onImported();
    } catch (e) {
      setState({ ...state, step: "preview" });
      setApplyError(
        e instanceof StalePlanError ? e.message : `Import failed and nothing was changed: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  return (
    <Card className={s.section}>
      <h2 id="import">Import a backup</h2>
      <p className={s.lead}>
        Choose a backup file. You&apos;ll see what it contains <strong>before</strong> anything is changed. Nothing on
        this device is overwritten unless you choose to.
      </p>

      <div>
        <label htmlFor={inputId} className={s.fileLabel}>
          Backup file (.json)
        </label>
        <input
          id={inputId}
          ref={inputRef}
          className={s.fileInput}
          type="file"
          accept="application/json,.json"
          disabled={state.step === "reading" || state.step === "applying"}
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
      </div>

      {state.step === "reading" && (
        <p className={s.status} role="status">
          Checking the file…
        </p>
      )}

      {state.step === "error" && (
        <Notice tone="error">
          <strong>This file can&apos;t be imported.</strong> {state.error.message}
          {state.error.details.length > 0 && (
            <ul className={s.details}>
              {state.error.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </Notice>
      )}

      {(state.step === "preview" || state.step === "applying") && (
        <ImportPreview
          plan={state.plan}
          fileName={state.fileName}
          warnings={state.warnings}
          policy={policy}
          onPolicy={setPolicy}
          restoreSettings={restoreSettings}
          onRestoreSettings={setRestoreSettings}
          busy={state.step === "applying"}
          onApply={() => void onApply()}
          onCancel={reset}
          error={applyError}
        />
      )}

      {state.step === "done" && <ImportSummary result={state.result} fileName={state.fileName} onClose={reset} />}
    </Card>
  );
}

function ImportPreview(props: {
  plan: ImportPlan;
  fileName: string;
  warnings: string[];
  policy: ConflictPolicy;
  onPolicy: (p: ConflictPolicy) => void;
  restoreSettings: boolean;
  onRestoreSettings: (v: boolean) => void;
  busy: boolean;
  onApply: () => void;
  onCancel: () => void;
  error: string | null;
}) {
  const { plan, fileName, warnings, policy } = props;
  const nNew = plan.newRecords.length;
  const nSame = plan.identical.length;
  const nConf = plan.conflicting.length;
  const hasSettings = plan.backup.settings !== null;
  const nLive = plan.newLiveSessions.length;
  const nGuided = plan.newGuidedSessions.length;
  const nThrows = plan.newThrows.length;
  const nPlans = plan.newPlans.length;
  const nothingToDo =
    nNew === 0 && nConf === 0 && nLive === 0 && nGuided === 0 && nThrows === 0 && nPlans === 0 && !(hasSettings && props.restoreSettings);

  return (
    <div className={s.section} aria-live="polite">
      <h3 style={{ margin: 0 }}>Preview of “{fileName}”</h3>
      <p className="muted" style={{ margin: 0 }}>
        Backup made {formatDateTime(plan.backup.exportedAt)} · {plural(plan.backup.analyses.length, "analysis", "analyses")}
      </p>
      {warnings.map((w) => (
        <Notice key={w} tone="warning">
          {w}
        </Notice>
      ))}
      <dl className={s.stats}>
        <div className={s.stat}>
          <dt>New</dt>
          <dd>{nNew}</dd>
        </div>
        <div className={s.stat}>
          <dt>Already here (identical)</dt>
          <dd>{nSame}</dd>
        </div>
        <div className={s.stat}>
          <dt>Conflicts</dt>
          <dd>{nConf}</dd>
        </div>
      </dl>
      {(nLive > 0 || plan.existingLiveSessions > 0) && (
        <p style={{ margin: 0 }}>
          Live Coach sessions: {nLive} new
          {plan.existingLiveSessions > 0 ? `, ${plan.existingLiveSessions} already on this device (left as they are)` : ""}.
        </p>
      )}
      {(nGuided > 0 || plan.existingGuidedSessions > 0) && (
        <p style={{ margin: 0 }}>
          Guided Sessions: {nGuided} new
          {plan.existingGuidedSessions > 0 ? `, ${plan.existingGuidedSessions} already on this device (left as they are)` : ""}.
        </p>
      )}
      {(nThrows > 0 || plan.existingThrows > 0) && (
        <p style={{ margin: 0 }}>
          Throws (speed, spin…): {nThrows} new
          {plan.existingThrows > 0 ? `, ${plan.existingThrows} already on this device (left as they are)` : ""}.
        </p>
      )}
      {(nPlans > 0 || plan.existingPlans > 0) && (
        <p style={{ margin: 0 }}>
          2-week plans: {nPlans} new
          {plan.existingPlans > 0 ? `, ${plan.existingPlans} already on this device (left as they are)` : ""}.
        </p>
      )}

      {nConf > 0 && (
        <>
          <p style={{ margin: 0 }}>
            {nConf === 1 ? "One analysis exists" : `${nConf} analyses exist`} both here and in the backup, but with
            different content:
          </p>
          <ul className={s.conflicts}>
            {plan.conflicting.slice(0, MAX_CONFLICTS_SHOWN).map((c) => (
              <li key={c.incoming.id}>
                <strong>{c.existing.title || "Untitled"}</strong> — this device: edited {formatDateTime(c.existing.updatedAt)}; backup:
                edited {formatDateTime(c.incoming.updatedAt)}
                {c.incomingIsNewer === true && " (backup is newer)"}
                {c.incomingIsNewer === false && " (this device is newer)"}
              </li>
            ))}
            {nConf > MAX_CONFLICTS_SHOWN && <li>…and {nConf - MAX_CONFLICTS_SHOWN} more</li>}
          </ul>
          <RadioGroup
            legend="What should happen to conflicts?"
            stacked
            value={policy}
            onChange={props.onPolicy}
            options={[
              { value: "skip", label: <strong>Keep the versions on this device</strong>, hint: "The backup's versions are ignored. Safest choice." },
              {
                value: "keep-both",
                label: <strong>Keep both</strong>,
                hint: "The backup's versions are added as copies, marked “(imported copy)”.",
              },
              {
                value: "replace",
                label: <strong>Replace with the backup's versions</strong>,
                hint: "The versions on this device are overwritten. A backup of your current data is made first so you can undo.",
              },
            ]}
          />
        </>
      )}

      {hasSettings && (
        <label className={s.checkbox}>
          <input type="checkbox" checked={props.restoreSettings} onChange={(e) => props.onRestoreSettings(e.target.checked)} />
          <span>
            Also restore preferences from the backup (hand, style, units, pose model). Your heavy-model permission and last
            backup date on this device are kept.
          </span>
        </label>
      )}

      {props.error && <Notice tone="error">{props.error}</Notice>}

      <div className={s.row}>
        <Button variant="primary" onClick={props.onApply} disabled={props.busy || nothingToDo}>
          {props.busy ? "Importing…" : nothingToDo ? "Nothing new to import" : "Import"}
        </Button>
        <Button onClick={props.onCancel} disabled={props.busy}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function ImportSummary({ result, fileName, onClose }: { result: ImportResult; fileName: string; onClose: () => void }) {
  const [saved, setSaved] = useState(false);
  const lines = [
    result.added > 0 && `${plural(result.added, "analysis", "analyses")} added`,
    result.replaced > 0 && `${result.replaced} replaced with the backup's version`,
    result.keptBoth > 0 && `${result.keptBoth} added as copies`,
    result.skipped > 0 && `${result.skipped} kept as they were on this device`,
    result.identical > 0 && `${result.identical} already up to date`,
    result.liveSessionsAdded > 0 && `${plural(result.liveSessionsAdded, "Live Coach session", "Live Coach sessions")} added`,
    result.guidedSessionsAdded > 0 && `${plural(result.guidedSessionsAdded, "Guided Session", "Guided Sessions")} added`,
    result.throwsAdded > 0 && `${plural(result.throwsAdded, "throw", "throws")} added`,
    result.plansAdded > 0 && `${plural(result.plansAdded, "2-week plan", "2-week plans")} added`,
    result.settingsRestored && "Preferences restored",
  ].filter(Boolean) as string[];

  return (
    <div className={s.section}>
      <Notice tone="info">
        <p role="status" style={{ marginBottom: "var(--space-2)" }}>
          <strong>Import from “{fileName}” finished.</strong>
        </p>
        <ul className={s.list}>{lines.length ? lines.map((l) => <li key={l}>{l}</li>) : <li>No changes were needed.</li>}</ul>
      </Notice>
      {result.preImportBackup && (
        <Notice tone="warning">
          <p style={{ marginBottom: "var(--space-2)" }}>
            Before replacing anything, the app made a backup of your data as it was. Download it if you might want to undo
            this import. (It is only kept until you leave this page.)
          </p>
          <Button
            onClick={() => {
              if (!result.preImportBackup) return;
              downloadBackup(result.preImportBackup, backupFileName(new Date(result.preImportBackup.exportedAt), "-before-import"));
              setSaved(true);
            }}
          >
            {saved ? "Downloaded — download again" : "Download pre-import backup"}
          </Button>
        </Notice>
      )}
      <div className={s.row}>
        <Button onClick={onClose}>Import another file</Button>
      </div>
    </div>
  );
}
