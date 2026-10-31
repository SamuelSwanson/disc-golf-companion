import { useEffect, useId, useState, type ReactNode } from "react";
import { deleteImportBatch, deleteThrow, listThrows } from "../../data/repositories/throws";
import { getSettings } from "../../data/repositories/settings";
import type { SettingsRecord, ThrowRecord } from "../../data/types";
import { Button, Card, Notice } from "../../ui/components";
import { ImportPanel } from "./components/ImportPanel";
import { ThrowList } from "./components/ThrowList";
import {
  filterThrows,
  formatDegrees,
  formatRpm,
  formatSpeed,
  importBatches,
  summarizeThrows,
  type ImportBatch,
  type RangeFilter,
  type StyleFilter,
} from "./lib/summary";
import s from "./throws.module.css";

type Units = SettingsRecord["units"];

interface PageData {
  throws: ThrowRecord[];
  units: Units;
}

/**
 * Throws: flight numbers (speed, spin, angles) per throw, imported from a TechDisc CSV export
 * or any spreadsheet. Everything stays on this device.
 */
export default function ThrowsPage() {
  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Bumped after an import or delete so the list re-reads the database. */
  const [version, setVersion] = useState(0);
  const [style, setStyle] = useState<StyleFilter>("all");
  const [range, setRange] = useState<RangeFilter>("all");

  useEffect(() => {
    let alive = true;
    Promise.all([listThrows(), getSettings()])
      .then(([throws, settings]) => alive && setData({ throws, units: settings.units }))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [version]);

  const reload = () => setVersion((v) => v + 1);

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
    } catch (e) {
      setError(`Deleting failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    reload();
  }

  return (
    <div className={s.page}>
      <header className={s.header}>
        <h1>Throws</h1>
        <p>
          Speed, spin and release angles for each throw, imported from a TechDisc sensor disc (or any spreadsheet).
          They stay on this device and are included in your backups.
        </p>
      </header>

      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <p className="muted">Loading…</p>}

      {data && data.throws.length === 0 && <EmptyState onImported={reload} />}

      {data && data.throws.length > 0 && (
        <>
          <Card className={s.stack}>
            <h2 className={s.flush}>Import more</h2>
            <p className={s.lead}>Import the same file again any time: throws already here are skipped.</p>
            <ImportPanel onImported={reload} />
          </Card>

          <Card className={s.stack}>
            <h2 className={s.flush}>Summary</h2>
            <div className={s.filters}>
              <Segmented
                legend="Style"
                value={style}
                onChange={setStyle}
                options={[
                  ["all", "All"],
                  ["backhand", "Backhand"],
                  ["forehand", "Forehand"],
                ]}
              />
              <Segmented
                legend="Dates"
                value={range}
                onChange={setRange}
                options={[
                  ["session", "Last session"],
                  ["30d", "Last 30 days"],
                  ["all", "All"],
                ]}
              />
            </div>
            <FilteredView throws={data.throws} units={data.units} style={style} range={range} onDelete={(id) => run(() => deleteThrow(id))} />
          </Card>

          <ImportsCard batches={importBatches(data.throws)} onDelete={(batchId) => run(() => deleteImportBatch(batchId))} />
          <TrademarkNote />
        </>
      )}
    </div>
  );
}

function EmptyState({ onImported }: { onImported: () => void }) {
  return (
    <Card className={s.stack}>
      <h2 className={s.flush}>No throws yet</h2>
      <p className={s.flush}>
        A TechDisc is a disc with a sensor inside. Its app measures each throw: how fast it left your hand, how much
        spin, and the angles at release (launch, nose, hyzer) and wobble. Bring those numbers here to see them next to
        your form work.
      </p>
      <h3 className={s.flush}>Get a CSV file from the TechDisc app</h3>
      <ol className={s.steps}>
        <li>
          Open your throws in the TechDisc app and look for <strong>Export</strong> or <strong>Share</strong> in the
          throw table. We haven&apos;t confirmed the exact menu path yet; if you can&apos;t find it, TechDisc&apos;s help
          centre or support can tell you.
        </li>
        <li>Save the CSV file somewhere this device can open it.</li>
        <li>Choose it below. Any other spreadsheet saved as CSV works too: you&apos;ll be asked which column is which.</li>
      </ol>
      <ImportPanel onImported={onImported} primary />
      <TrademarkNote />
    </Card>
  );
}

function FilteredView(props: { throws: ThrowRecord[]; units: Units; style: StyleFilter; range: RangeFilter; onDelete: (id: string) => Promise<void> }) {
  // The date filters compare against "now"; read it once per render of this view.
  const [now] = useState(() => new Date());
  const shown = filterThrows(props.throws, props.style, props.range, now);
  const sum = summarizeThrows(shown);
  const u = props.units;

  if (shown.length === 0) return <p className="muted">No throws match these filters.</p>;
  return (
    <>
      <dl className={s.stats}>
        <Stat label="Throws" value={String(sum.count)} />
        <Stat label="Average speed" value={formatSpeed(sum.avg.speedMps, u)} />
        <Stat label="Best speed" value={formatSpeed(sum.bestSpeedMps, u)} />
        <Stat label="Average spin" value={formatRpm(sum.avg.spinRpm)} />
        <Stat label="Average launch" value={formatDegrees(sum.avg.launchDeg)} />
        <Stat label="Average nose" value={formatDegrees(sum.avg.noseDeg)} />
        <Stat label="Average hyzer" value={formatDegrees(sum.avg.hyzerDeg)} />
      </dl>
      <p className={s.hint}>
        Averages use only the throws that have that number. “Last session” means throws with no gap of more than an
        hour, counting back from the newest. Units follow Settings ({u === "mph" ? "mph and feet" : "km/h and metres"}).
      </p>
      <h3 className={s.flush}>Your throws</h3>
      <ThrowList throws={shown} units={u} onDelete={props.onDelete} />
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={s.stat}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Segmented<T extends string>(props: { legend: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset className={s.segmented}>
      <legend>{props.legend}</legend>
      <div className={s.segments}>
        {props.options.map(([v, text]) => (
          <label key={v} className={s.segment}>
            <input type="radio" name={name} value={v} checked={props.value === v} onChange={() => props.onChange(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ImportsCard({ batches, onDelete }: { batches: ImportBatch[]; onDelete: (batchId: string) => Promise<void> }) {
  const [confirming, setConfirming] = useState<string | null>(null);
  if (batches.length === 0) return null;
  return (
    <Card className={s.stack}>
      <h2 className={s.flush}>Imports</h2>
      <p className={s.lead}>Imported the wrong file? Delete everything that came from it.</p>
      <ul className={s.batches}>
        {batches.map((b) => (
          <li key={b.batchId} className={s.batch}>
            <span>
              <strong>{b.fileName || "Unnamed file"}</strong>
              <br />
              <small className="muted">
                {new Date(b.importedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {b.count}{" "}
                {b.count === 1 ? "throw" : "throws"}
              </small>
            </span>
            <BatchActions
              confirming={confirming === b.batchId}
              count={b.count}
              onAsk={() => setConfirming(b.batchId)}
              onCancel={() => setConfirming(null)}
              onConfirm={() => {
                setConfirming(null);
                void onDelete(b.batchId);
              }}
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function BatchActions(props: { confirming: boolean; count: number; onAsk: () => void; onCancel: () => void; onConfirm: () => void }): ReactNode {
  const what = `${props.count} ${props.count === 1 ? "throw" : "throws"}`;
  if (!props.confirming) {
    return (
      <Button size="small" onClick={props.onAsk}>
        Delete these {what}
      </Button>
    );
  }
  return (
    <span className={s.row}>
      <span>Delete {what}? This can&apos;t be undone.</span>
      <Button size="small" variant="danger" onClick={props.onConfirm}>
        Yes, delete
      </Button>
      <Button size="small" onClick={props.onCancel}>
        Keep
      </Button>
    </span>
  );
}

function TrademarkNote() {
  return <p className={s.hint}>TechDisc is a trademark of its owner. This app isn&apos;t affiliated with or endorsed by TechDisc.</p>;
}
