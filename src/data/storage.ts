/**
 * Browser storage helpers: persistence, usage estimate, delete-all and backup bookkeeping.
 *
 * Every function here works even when the browser lacks the relevant API (older Safari,
 * private windows, tests). It returns "unsupported" or null instead of throwing.
 */
import { db } from "./db";
import { updateSettings } from "./repositories/settings";
import type { SettingsRecord } from "./types";

type StorageManagerLike = Partial<Pick<StorageManager, "persist" | "persisted" | "estimate" | "getDirectory">>;

function storageManager(): StorageManagerLike | null {
  if (typeof navigator === "undefined") return null;
  return (navigator.storage as StorageManagerLike | undefined) ?? null;
}

export type PersistenceStatus = "persisted" | "not-persisted" | "unsupported";

/** Whether the browser has promised not to clear this site's data automatically. */
export async function getPersistenceStatus(): Promise<PersistenceStatus> {
  const sm = storageManager();
  if (!sm?.persisted) return "unsupported";
  try {
    return (await sm.persisted()) ? "persisted" : "not-persisted";
  } catch {
    return "unsupported";
  }
}

export type PersistRequestResult = "granted" | "denied" | "unsupported";

/**
 * Asks the browser to keep our data even when the device is low on space.
 * Browsers decide on their own: Chrome often grants it to sites you use a lot or have
 * installed, Firefox may ask, and Safari mostly relies on "Add to Home Screen".
 */
export async function requestPersistentStorage(): Promise<PersistRequestResult> {
  const sm = storageManager();
  if (!sm?.persist) return "unsupported";
  try {
    return (await sm.persist()) ? "granted" : "denied";
  } catch {
    return "denied";
  }
}

export interface StorageEstimateInfo {
  usageBytes: number;
  /** Space the browser allows this site to use (often a share of free disk space). */
  quotaBytes: number;
}

/** Approximate space used by this site, or null if the browser cannot tell us. */
export async function getStorageEstimate(): Promise<StorageEstimateInfo | null> {
  const sm = storageManager();
  if (!sm?.estimate) return null;
  try {
    const e = await sm.estimate();
    if (typeof e.usage !== "number" || typeof e.quota !== "number") return null;
    return { usageBytes: e.usage, quotaBytes: e.quota };
  } catch {
    return null;
  }
}

/** "1.4 MB" style text. Uses 1000-based units, like phone and OS storage screens. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "unknown";
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return i === 0 ? `${Math.round(v)} bytes` : `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export interface DeleteAllResult {
  analysesDeleted: number;
  /** Saved Live Coach sessions removed. */
  liveSessionsDeleted: number;
  /** Saved Guided Sessions removed. */
  guidedSessionsDeleted: number;
  /** Saved throws (e.g. imported from TechDisc) removed. */
  throwsDeleted: number;
  /** Entries removed from the browser's private file storage (OPFS), if any were there. */
  filesDeleted: number;
}

/**
 * Permanently deletes everything this app stored on this device: all analyses, Live Coach and
 * Guided sessions, throws, 2-week plans, settings (back to defaults) and any saved video files. Cannot be undone, so the UI must confirm first.
 *
 * Tables are cleared rather than deleting the whole database, because other parts of the app
 * keep the database open; clearing takes effect immediately without a page reload.
 */
export async function deleteAllData(): Promise<DeleteAllResult> {
  let analysesDeleted = 0;
  let liveSessionsDeleted = 0;
  let guidedSessionsDeleted = 0;
  let throwsDeleted = 0;
  await db.transaction("rw", [db.analyses, db.settings, db.trainingItems, db.appState, db.liveSessions, db.guidedSessions, db.throws, db.plans], async () => {
    analysesDeleted = await db.analyses.count();
    liveSessionsDeleted = await db.liveSessions.count();
    guidedSessionsDeleted = await db.guidedSessions.count();
    throwsDeleted = await db.throws.count();
    await db.analyses.clear();
    await db.liveSessions.clear();
    await db.guidedSessions.clear();
    await db.throws.clear();
    await db.plans.clear();
    await db.settings.clear();
    // Training mode's batch and the remembered datasets folder go too ("delete everything").
    await db.trainingItems.clear();
    await db.appState.clear();
  });

  let filesDeleted = 0;
  const sm = storageManager();
  if (sm?.getDirectory) {
    try {
      const root = await sm.getDirectory();
      const names: string[] = [];
      // `keys()` is missing from some TypeScript DOM typings, so access it loosely.
      const iter = (root as unknown as { keys?: () => AsyncIterable<string> }).keys?.();
      if (iter) for await (const name of iter) names.push(name);
      for (const name of names) {
        await root.removeEntry(name, { recursive: true });
        filesDeleted++;
      }
    } catch {
      // File storage unavailable (e.g. a private window), so nothing was stored there.
    }
  }
  return { analysesDeleted, liveSessionsDeleted, guidedSessionsDeleted, throwsDeleted, filesDeleted };
}

/** Records that a backup was just exported. Drives the "back up your data" reminder. */
export async function markBackupDone(at: Date = new Date()): Promise<SettingsRecord> {
  return updateSettings({ lastBackupAt: at.toISOString() });
}

export const BACKUP_REMINDER_DAYS = 14;

/**
 * True when there is something worth backing up and the last backup is missing or older
 * than `days`. Pure function: pass `now` explicitly (keeps React render code pure).
 */
export function isBackupDue(lastBackupAt: string | null, analysisCount: number, now: Date, days = BACKUP_REMINDER_DAYS): boolean {
  if (analysisCount === 0) return false;
  if (!lastBackupAt) return true;
  const last = Date.parse(lastBackupAt);
  if (Number.isNaN(last)) return true;
  return now.getTime() - last > days * 24 * 60 * 60 * 1000;
}

/** Whole days between an ISO date and `now`, or null if there is no date. */
export function daysSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((now.getTime() - t) / (24 * 60 * 60 * 1000)));
}
