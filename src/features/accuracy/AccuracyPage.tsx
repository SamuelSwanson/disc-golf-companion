import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { accuracyTable, benchmarkThrows, type AccuracyRow, type BenchmarkMode, type EventScore, type ThrowScore } from "../../core/benchmark";
import { KEY_LABEL_EVENTS, THROW_EVENT_LABELS, type KeyLabelEvent } from "../../core/events/types";
import { readFileAsText } from "../../data/backup/download";
import { describeTrainingSet, summarizeTrainingSet } from "../../core/learning";
import type { ReferenceThrowInput } from "../../core/benchmark";
import { loadBundledTrainingSet, type BundledTrainingSet } from "../../data/dataset/bundled";
import { correctionToReferenceInput, createDataset, downloadText, isCorrectedAnalysis, isLabelledReference, importDataset, recordToReferenceInput } from "../../data/dataset/dataset";
import { datasetFileName, datasetThrowToReference, parseDataset, serializeDataset } from "../../data/dataset/schema";
import { listAnalyses } from "../../data/repositories/analyses";
import { getSettings, updateSettings } from "../../data/repositories/settings";
import { labelCount, listTrainingItems } from "../../data/training/repository";
import type { TrainingItemRecord } from "../../data/training/types";
import type { VideoAnalysisRecord } from "../../data/types";
import { Button, Card, Notice } from "../../ui/components";
import s from "./AccuracyPage.module.css";
import { WindowValuesSection } from "./WindowValuesSection";

const VIEW_WORD: Record<string, string> = { all: "All views", side: "Side", rear: "Rear", "front-oblique": "Front-oblique", other: "Other" };
const NO_DETECTOR: Partial<Record<KeyLabelEvent, string>> = {
  release: "Release is never detected automatically, so every labelled release counts as missed.",
  "follow-through": "Follow-through has no detector yet, so every labelled follow-through counts as missed.",
};

const f0 = (n: number | null) => (n === null ? "—" : n.toFixed(0));
const f1 = (n: number | null) => (n === null ? "—" : n.toFixed(1));
const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);

function errorClass(e: EventScore): string | undefined {
  if (e.errorFrames === null) return s.missed;
  const a = Math.abs(e.errorFrames);
  return a <= 1 ? s.ok : a > 2 ? s.big : undefined;
}

function errorText(e: EventScore | undefined): string {
  if (!e) return "";
  if (e.errorFrames === null) return "missed";
  const sign = e.errorFrames > 0 ? "+" : "";
  return `${sign}${e.errorFrames} fr (${sign}${Math.round(e.errorMs as number)} ms)`;
}

function worstAbsMs(t: ThrowScore): number {
  return Math.max(0, ...t.events.map((e) => (e.errorMs === null ? Number.POSITIVE_INFINITY : Math.abs(e.errorMs))));
}

/**
 * Where a labelled throw comes from: a saved analysis (Label tab), moments fixed by hand in a saved
 * analysis (opt-in), the Training batch, or the shipped training set.
 */
export type ThrowOrigin = "analysis" | "correction" | "batch" | "shipped";

/**
 * All labelled throws, one per id. A throw in this device's training batch wins over the same id
 * in the shipped set (it may hold newer fixes); a labelled analysis wins over the shipped set too, and
 * a corrected analysis (hand-fixed moments) only fills ids nothing else has.
 */
export function combineLabelledThrows(
  analyses: ReferenceThrowInput[],
  batch: ReferenceThrowInput[],
  shipped: ReferenceThrowInput[],
  corrections: ReferenceThrowInput[] = [],
): Array<{ input: ReferenceThrowInput; origin: ThrowOrigin }> {
  const out = new Map<string, { input: ReferenceThrowInput; origin: ThrowOrigin }>();
  for (const [list, origin] of [[batch, "batch"], [analyses, "analysis"], [shipped, "shipped"], [corrections, "correction"]] as const)
    for (const input of list) if (!out.has(input.id)) out.set(input.id, { input, origin });
  return [...out.values()];
}

/** Labelled throws: accuracy of the automatic moments, and dataset export / import. */
export default function AccuracyPage() {
  const [records, setRecords] = useState<VideoAnalysisRecord[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<BenchmarkMode>("blind");
  const [reload, setReload] = useState(0);
  const [importMsg, setImportMsg] = useState<{ tone: "info" | "warning" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [batch, setBatch] = useState<TrainingItemRecord[]>([]);
  const [shipped, setShipped] = useState<BundledTrainingSet | null>(null);
  const [useCorrections, setUseCorrections] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadBundledTrainingSet().then((b) => alive && setShipped(b));
    getSettings()
      .then((st) => alive && setUseCorrections(st.countCorrectionsAsLabels === true))
      .catch(() => undefined);
    listTrainingItems()
      .then((t) => alive && setBatch(t))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    listAnalyses()
      .then((all) => alive && setRecords(all))
      .catch((e: unknown) => alive && setLoadError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [reload]);

  const refs = useMemo(() => (records ?? []).filter(isLabelledReference), [records]);
  const corrected = useMemo(() => (records ?? []).filter(isCorrectedAnalysis), [records]);
  const unlabelled = useMemo(() => (records ?? []).filter((r) => r.reference?.isReference && !isLabelledReference(r)).length, [records]);
  const all = useMemo(
    () =>
      combineLabelledThrows(
        refs.map(recordToReferenceInput),
        batch.filter((t) => labelCount(t) > 0).map(datasetThrowToReference),
        (shipped?.throws ?? []).map(datasetThrowToReference),
        useCorrections ? corrected.map(correctionToReferenceInput) : [],
      ),
    [refs, batch, shipped, corrected, useCorrections],
  );
  const windowThrows = useMemo(() => all.map((x) => x.input), [all]);
  const originOf = useMemo(() => new Map(all.map((x) => [x.input.id, x.origin])), [all]);
  const counts = useMemo(() => {
    const c = { analysis: 0, correction: 0, batch: 0, shipped: 0 };
    for (const x of all) c[x.origin]++;
    return c;
  }, [all]);
  const setSummary = describeTrainingSet(summarizeTrainingSet(all.map((x) => ({ view: x.input.setup.view }))));
  const { scores, rows, error } = useMemo(() => {
    try {
      const scores = benchmarkThrows(all.map((x) => x.input), mode);
      return { scores, rows: accuracyTable(scores), error: null as string | null };
    } catch (e) {
      return { scores: [] as ThrowScore[], rows: [] as AccuracyRow[], error: e instanceof Error ? e.message : String(e) };
    }
  }, [all, mode]);
  const perThrow = useMemo(() => [...scores].sort((a, b) => worstAbsMs(b) - worstAbsMs(a)), [scores]);
  const titleOf = useMemo(() => new Map(scores.map((t) => [t.id, t.title || "Untitled"])), [scores]);

  const exportDataset = async () => {
    setBusy(true);
    try {
      const d = await createDataset(new Date(), { includeCorrections: useCorrections });
      downloadText(serializeDataset(d), datasetFileName());
    } finally {
      setBusy(false);
    }
  };

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    setImportMsg(null);
    setBusy(true);
    try {
      const parsed = parseDataset(await readFileAsText(file));
      if (!parsed.ok) {
        setImportMsg({ tone: "error", text: parsed.error });
        return;
      }
      const res = await importDataset(parsed.dataset);
      const parts = [`Added ${res.added} labelled throw${res.added === 1 ? "" : "s"}.`];
      if (res.skipped) parts.push(`${res.skipped} were already on this device and were left as they are.`);
      parts.push(...parsed.warnings);
      setImportMsg({ tone: parsed.warnings.length ? "warning" : "info", text: parts.join(" ") });
      setReload((n) => n + 1);
    } catch (e) {
      setImportMsg({ tone: "error", text: `Couldn't import: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(false);
    }
  };

  const toggleCorrections = (on: boolean) => {
    setUseCorrections(on);
    void updateSettings({ countCorrectionsAsLabels: on }).catch(() => undefined);
  };
  const exportCount = refs.length + (useCorrections ? corrected.length : 0);

  const labelledEvents = KEY_LABEL_EVENTS.filter((t) => scores.some((sc) => sc.events.some((e) => e.type === t)));

  return (
    <div className={s.page}>
      <h1>Labels &amp; accuracy</h1>
      <p className={s.intro}>
        Labelled throws — where a person confirmed the true frame of the key moments — are used to check how far off the app's automatic
        moments are. The fastest way to label is <Link to="/training">Training mode</Link> (many clips in a row, nothing added to your
        history). You can also label a saved analysis in its <strong>Label</strong> tab.
      </p>

      {loadError && <Notice tone="error">Couldn't load your analyses: {loadError}</Notice>}
      {records === null && !loadError && <p className={s.hint}>Loading…</p>}

      {records !== null && (
        <Card>
          <div className={s.stack}>
            <h2 style={{ margin: 0 }}>Accuracy of the automatic moments</h2>
            <p className={s.count} aria-live="polite">
              Training set: {setSummary}
            </p>
            <p className={s.hint}>
              Shipped with the website: {shipped ? counts.shipped : "loading…"} · on this device: {counts.batch} from Training mode, {counts.analysis}{" "}
              labelled analyses{unlabelled ? ` (plus ${unlabelled} marked as reference with no confirmed moments yet)` : ""}
              {useCorrections ? `, ${counts.correction} with moments you fixed` : ""}.
            </p>
            <label className={s.row}>
              <input type="checkbox" checked={useCorrections} onChange={(e) => toggleCorrections(e.target.checked)} />
              <span>
                Count moments I fixed in Video Analysis as labels ({corrected.length} analys{corrected.length === 1 ? "is" : "es"} with fixed moments)
              </span>
            </label>
            {useCorrections && (
              <p className={s.hint}>
                Only the moments you moved or marked by hand count. If you mostly fix the moments that were wrong, the report looks worse
                than the app really is — that's fine for finding what to improve.
              </p>
            )}
            {shipped && shipped.problems.length > 0 && (
              <Notice tone="warning">Some shipped training files were left out: {shipped.problems.join(" ")}</Notice>
            )}
            <p className={s.hint}>
              Error = the app's frame − your
              confirmed frame: + means the app is late, − early. Times are real-world (using each clip's “filmed at” frame rate). A missed
              moment counts as outside ±1 and ±2 frames.
            </p>
            <div className={s.row} role="group" aria-label="How the detectors are run">
              <span className={s.hint}>Run the detectors:</span>
              <span className={s.segmented}>
                <Button size="small" aria-pressed={mode === "blind"} onClick={() => setMode("blind")}>
                  From the skeleton only
                </Button>
                <Button size="small" aria-pressed={mode === "anchored"} onClick={() => setMode("anchored")}>
                  Given your confirmed plant
                </Button>
              </span>
            </div>
            <p className={s.hint}>
              {mode === "blind"
                ? "“From the skeleton only” is what you get when a clip is first analysed."
                : "“Given your confirmed plant” checks the moments searched around the plant (reach-back, hips, power pocket) without plant errors leaking in."}
            </p>
            {error && <Notice tone="error">The accuracy check failed: {error}</Notice>}
            {all.length === 0 ? (
              <Notice>No labelled throws yet. Label a few throws (or import a dataset below) to see the report.</Notice>
            ) : (
              <>
                <div className={s.tableWrap}>
                  <table className={s.table} aria-label="Accuracy per moment and camera view">
                    <thead>
                      <tr>
                        <th>Moment</th>
                        <th>View</th>
                        <th className={s.num}>Labelled</th>
                        <th className={s.num}>Found</th>
                        <th className={s.num}>Median error</th>
                        <th className={s.num}>Worst error</th>
                        <th className={s.num}>Bias</th>
                        <th className={s.num}>Within ±1 frame</th>
                        <th className={s.num}>Within ±2 frames</th>
                        <th>Worst throw</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={`${r.event}-${r.view}`} className={r.view === "all" ? s.allRow : undefined}>
                          <td>{r.view === "all" ? THROW_EVENT_LABELS[r.event] : ""}</td>
                          <td>{VIEW_WORD[r.view] ?? r.view}</td>
                          <td className={s.num}>{r.labelled}</td>
                          <td className={s.num}>{r.detected}</td>
                          <td className={s.num}>
                            {f1(r.medianAbsFrames)} fr · {f0(r.medianAbsMs)} ms
                          </td>
                          <td className={s.num}>
                            {f0(r.worstAbsFrames)} fr · {f0(r.worstAbsMs)} ms
                          </td>
                          <td className={s.num}>{r.medianSignedMs === null ? "—" : `${r.medianSignedMs > 0 ? "+" : ""}${f0(r.medianSignedMs)} ms`}</td>
                          <td className={s.num}>{pct(r.within1)}</td>
                          <td className={s.num}>{pct(r.within2)}</td>
                          <td>{r.worstThrowId ? <ThrowLink id={r.worstThrowId} title={titleOf.get(r.worstThrowId) ?? "Untitled"} origin={originOf.get(r.worstThrowId)} /> : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {labelledEvents.filter((t) => NO_DETECTOR[t]).map((t) => (
                  <p key={t} className={s.hint}>
                    {NO_DETECTOR[t]}
                  </p>
                ))}

                <h3 style={{ margin: 0 }}>Per throw (worst first)</h3>
                <div className={s.tableWrap}>
                  <table className={s.table} aria-label="Errors per throw">
                    <thead>
                      <tr>
                        <th>Throw</th>
                        <th>Thrower</th>
                        <th>View</th>
                        <th className={s.num}>Filmed at</th>
                        {labelledEvents.map((t) => (
                          <th key={t}>{THROW_EVENT_LABELS[t]}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {perThrow.map((t) => (
                        <tr key={t.id}>
                          <td>
                            <ThrowLink id={t.id} title={t.title || "Untitled"} origin={originOf.get(t.id)} />
                          </td>
                          <td>{t.thrower || "—"}</td>
                          <td>{VIEW_WORD[t.view] ?? t.view}</td>
                          <td className={s.num}>{t.captureFps} fps</td>
                          {labelledEvents.map((type) => {
                            const e = t.events.find((x) => x.type === type);
                            return (
                              <td key={type} className={e ? errorClass(e) : undefined}>
                                {e ? errorText(e) : <span className={s.hint}>not labelled</span>}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <WindowValuesSection throws={windowThrows} />
              </>
            )}
          </div>
        </Card>
      )}

      <Card>
        <div className={s.stack}>
          <h2 style={{ margin: 0 }}>Labelled-throw dataset</h2>
          <p className={s.hint}>
            Export your labelled throws as a JSON file to keep, share or use for training later. It contains the <strong>skeleton only</strong>
            : body-point positions per frame, the frame rates, the throw setup, your thrower/source notes and your confirmed moments.{" "}
            <strong>No video, no pictures, no thumbnails.</strong> Thrower names and notes are included, so check them before sharing.
          </p>
          <div className={s.row}>
            <Button variant="primary" onClick={exportDataset} disabled={busy || exportCount === 0}>
              Export {exportCount} labelled throw{exportCount === 1 ? "" : "s"}
            </Button>
          </div>
          <label className={s.stack} style={{ gap: "var(--space-1)" }}>
            <span>Import a dataset file (.json)</span>
            <input
              className={s.fileInput}
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={(e) => {
                void onImport(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <p className={s.hint}>Importing never overwrites: throws already on this device are skipped, so importing the same file twice adds nothing.</p>
          {importMsg && <Notice tone={importMsg.tone}>{importMsg.text}</Notice>}
        </div>
      </Card>
    </div>
  );
}

/** Link to where a labelled throw can be opened: its analysis, the Training page, or plain text for shipped throws. */
function ThrowLink({ id, title, origin }: { id: string; title: string; origin: ThrowOrigin | undefined }) {
  if (origin === "analysis") return <Link to={`/analyze/${encodeURIComponent(id)}`}>{title}</Link>;
  if (origin === "correction") return <Link to={`/analyze/${encodeURIComponent(id)}`}>{title} (fixed moments)</Link>;
  if (origin === "batch") return <Link to="/training">{title} (training batch)</Link>;
  return <span>{title} (shipped)</span>;
}
