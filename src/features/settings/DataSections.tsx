import { useEffect, useState } from "react";
import { createBackup, downloadBackup } from "../../data/backup";
import { countAnalyses } from "../../data/repositories/analyses";
import {
  formatBytes,
  getPersistenceStatus,
  getStorageEstimate,
  markBackupDone,
  requestPersistentStorage,
  type PersistenceStatus,
  type StorageEstimateInfo,
} from "../../data/storage";
import type { SettingsRecord } from "../../data/types";
import { Button, Card, Notice } from "../../ui/components";
import { formatDateTime } from "./format";
import s from "./SettingsPage.module.css";


const PERSIST_TEXT: Record<PersistenceStatus, string> = {
  persisted: "Protected. The browser has agreed not to clear this data on its own.",
  "not-persisted": "Not protected. The browser may clear this data if the device runs low on space.",
  unsupported: "Unknown. This browser does not report whether the data is protected.",
};

export function DataLocationSection({ refreshKey }: { refreshKey: number }) {
  const [estimate, setEstimate] = useState<StorageEstimateInfo | null | undefined>(undefined);
  const [persist, setPersist] = useState<PersistenceStatus | undefined>(undefined);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([getStorageEstimate(), getPersistenceStatus()]).then(([e, p]) => {
      if (!alive) return;
      setEstimate(e);
      setPersist(p);
    });
    return () => {
      alive = false;
    };
  }, [refreshKey]);

  async function onRequestPersist() {
    setBusy(true);
    const r = await requestPersistentStorage();
    setBusy(false);
    setPersist(await getPersistenceStatus());
    setMessage(
      r === "granted"
        ? "Done. The browser will keep this data unless you clear it yourself."
        : r === "denied"
          ? "The browser said no for now. Browsers usually agree once you use a site regularly or install it. Keep making backups in the meantime."
          : "This browser can't do this. Regular backups are the way to keep your data safe.",
    );
  }

  const percent = estimate && estimate.quotaBytes > 0 ? Math.min(100, (estimate.usageBytes / estimate.quotaBytes) * 100) : 0;

  return (
    <Card className={s.section}>
      <h2 id="data">Where your data lives</h2>
      <ul className={s.list}>
        <li>
          <strong>On this device only.</strong> Your analyses and settings are saved inside this web browser on this
          device. There is no account and no cloud copy.
        </li>
        <li>
          <strong>Not synced.</strong> Another browser, another device, or a private/incognito window will not see them.
          To move data, export a backup here and import it there.
        </li>
        <li>
          <strong>Your video files are not stored.</strong> The app keeps the analysis results (joint positions, marked
          events, measurements) and a small preview picture. Keep your original videos yourself if you want to re-watch
          them.
        </li>
        <li>
          <strong>The browser can delete it.</strong> Clearing browsing data or site data removes everything. Browsers may
          also clear storage when the device is low on space. <strong>Safari (iPhone, iPad and Mac) may delete it after 7
          days without a visit</strong>, unless you add the app to your Home Screen.
        </li>
        <li>
          <strong>So: export a backup regularly</strong> and keep the file somewhere safe (your computer, a cloud drive, or
          email it to yourself).
        </li>
      </ul>

      <dl className={s.stats}>
        <div className={s.stat}>
          <dt>Space used by this app</dt>
          <dd>{estimate === undefined ? "Checking…" : estimate === null ? "Not reported" : formatBytes(estimate.usageBytes)}</dd>
        </div>
        <div className={s.stat}>
          <dt>Space the browser allows</dt>
          <dd>{estimate === undefined ? "Checking…" : estimate === null ? "Not reported" : formatBytes(estimate.quotaBytes)}</dd>
        </div>
      </dl>
      {estimate && (
        <div
          className={s.meter}
          role="meter"
          aria-label="Share of allowed storage used"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
          aria-valuetext={`${percent < 1 ? "less than 1" : Math.round(percent)} percent`}
        >
          <div className={s.meterFill} style={{ width: `${Math.max(percent, 0.5)}%` }} />
        </div>
      )}

      <div>
        <h3>Protection from automatic clearing</h3>
        <p>{persist === undefined ? "Checking…" : PERSIST_TEXT[persist]}</p>
        {persist !== "persisted" && persist !== "unsupported" && (
          <Button onClick={onRequestPersist} disabled={busy}>
            Ask the browser to keep my data
          </Button>
        )}
        <p className={s.status} role="status">
          {message}
        </p>
      </div>
    </Card>
  );
}

export function ExportSection({
  settings,
  onBackupDone,
  refreshKey,
}: {
  settings: SettingsRecord;
  onBackupDone: (s: SettingsRecord) => void;
  refreshKey: number;
}) {
  const [count, setCount] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    countAnalyses()
      .then((n) => alive && setCount(n))
      .catch(() => alive && setCount(null));
    return () => {
      alive = false;
    };
  }, [settings.lastBackupAt, refreshKey]);

  async function onExport() {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const backup = await createBackup();
      const name = downloadBackup(backup);
      const next = await markBackupDone(new Date(backup.exportedAt));
      onBackupDone(next);
      setStatus(`Backup saved as "${name}" (${backup.analyses.length} ${backup.analyses.length === 1 ? "analysis" : "analyses"}). Check your Downloads folder.`);
    } catch (e) {
      setError(`The backup could not be created: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className={s.section}>
      <h2 id="backup">Export a backup</h2>
      <p className={s.lead}>
        Downloads one <code>.json</code> file with all your analyses and settings. It does not contain your videos. Keep
        it somewhere safe; you can import it later on this or another device.
      </p>
      <p>
        Last backup: <strong>{formatDateTime(settings.lastBackupAt)}</strong>
        {count !== null && (
          <span className="muted">
            {" "}
            · {count} {count === 1 ? "analysis" : "analyses"} on this device
          </span>
        )}
      </p>
      <div className={s.row}>
        <Button variant="primary" onClick={onExport} disabled={busy}>
          {busy ? "Preparing backup…" : "Download backup"}
        </Button>
      </div>
      <p className={s.status} role="status">
        {status}
      </p>
      {error && <Notice tone="error">{error}</Notice>}
    </Card>
  );
}
