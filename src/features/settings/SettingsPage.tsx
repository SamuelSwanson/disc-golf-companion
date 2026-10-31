import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { getSettings, updateSettings } from "../../data/repositories/settings";
import type { SettingsRecord } from "../../data/types";
import { Notice } from "../../ui/components";
import { DataLocationSection, ExportSection } from "./DataSections";
import { DeleteSection } from "./DeleteSection";
import { ImportSection } from "./ImportSection";
import { AppearanceSection, DefaultsSection, PoseModelSection } from "./PreferencesSections";
import s from "./SettingsPage.module.css";

type Patch = Partial<Omit<SettingsRecord, "id">>;

const SECTIONS = [
  { id: "appearance", label: "Appearance" },
  { id: "defaults", label: "Defaults" },
  { id: "pose-model", label: "Pose model" },
  { id: "data", label: "Where your data lives" },
  { id: "backup", label: "Export" },
  { id: "import", label: "Import" },
  { id: "delete", label: "Delete all" },
];

export default function SettingsPage() {
  const [settings, setSettings] = useState<SettingsRecord | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  /** Bumped after import/delete so every section re-reads the database. */
  const [dataVersion, setDataVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    getSettings()
      .then((st) => alive && setSettings(st))
      .catch((e: unknown) => alive && setLoadError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [dataVersion]);

  // Links like /settings#backup: scroll to the section once it has rendered.
  const { hash } = useLocation();
  const loaded = settings !== null;
  useEffect(() => {
    if (loaded && hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView?.();
  }, [loaded, hash]);

  // Saves run one after another: updateSettings reads then writes, so two quick clicks
  // running at the same time could otherwise undo each other.
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

  function save(patch: Patch) {
    setSettings((cur) => (cur ? { ...cur, ...patch } : cur)); // show the change immediately
    saveQueue.current = saveQueue.current.then(async () => {
      try {
        const next = await updateSettings(patch);
        setSettings(next);
        setSaveStatus("Saved.");
      } catch (e) {
        setSaveStatus(`Could not save: ${e instanceof Error ? e.message : String(e)}`);
      }
    });
  }

  const dataChanged = () => setDataVersion((v) => v + 1);

  return (
    <div className={s.page}>
      <header className={s.header}>
        <h1>Settings &amp; data</h1>
        <p>Preferences, and everything about where your data is kept and how to back it up.</p>
        <nav aria-label="Settings sections">
          <ul className={s.toc}>
            {SECTIONS.map((x) => (
              <li key={x.id}>
                <a href={`#${x.id}`}>{x.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      {loadError && (
        <Notice tone="error">
          Your settings could not be loaded ({loadError}). This can happen in a private window or if the browser blocks
          site storage.
        </Notice>
      )}

      <AppearanceSection />

      {settings ? (
        <>
          <DefaultsSection settings={settings} onChange={save} />
          <PoseModelSection settings={settings} onChange={save} />
          <p className={s.status} role="status" aria-live="polite">
            {saveStatus}
          </p>
          <DataLocationSection refreshKey={dataVersion} />
          <ExportSection settings={settings} onBackupDone={setSettings} refreshKey={dataVersion} />
          <ImportSection onImported={dataChanged} />
          <DeleteSection onDeleted={dataChanged} />
        </>
      ) : (
        !loadError && <p className="muted">Loading settings…</p>
      )}
    </div>
  );
}
