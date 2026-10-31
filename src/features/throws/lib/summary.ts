/**
 * Filtering, summarising, sorting and formatting saved throws for the Throws page. Pure functions.
 */
import { mean } from "../../../core/stats";
import type { SettingsRecord, ThrowMetrics, ThrowRecord } from "../../../data/types";
import { distanceFromMetres, speedFromMps } from "./csvImport";

// ---------- Filters ----------

export type StyleFilter = "all" | "backhand" | "forehand";
export type RangeFilter = "session" | "30d" | "all";

/** Throws more than this far apart belong to different sessions. */
export const SESSION_GAP_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Start (epoch ms) of the most recent session: going back from the newest throw, the earliest
 * throw reached without a gap longer than SESSION_GAP_MS. Null when there are no throws.
 */
export function lastSessionStart(throws: readonly ThrowRecord[]): number | null {
  const times = throws.map((t) => Date.parse(t.thrownAt)).sort((a, b) => b - a);
  if (times.length === 0) return null;
  let start = times[0]!;
  for (const t of times.slice(1)) {
    if (start - t > SESSION_GAP_MS) break;
    start = t;
  }
  return start;
}

export function filterThrows(throws: readonly ThrowRecord[], style: StyleFilter, range: RangeFilter, now: Date): ThrowRecord[] {
  // The session is found among the throws of the chosen style, so "forehand, last session"
  // means the last time you threw forehands.
  const styled = style === "all" ? [...throws] : throws.filter((t) => t.style === style);
  if (range === "all") return styled;
  const from = range === "30d" ? now.getTime() - 30 * DAY_MS : lastSessionStart(styled);
  if (from === null) return [];
  return styled.filter((t) => Date.parse(t.thrownAt) >= from);
}

// ---------- Summary ----------

export interface ThrowSummary {
  count: number;
  /** Averages over the throws that have that number (null when none do), in stored units. */
  avg: Record<"speedMps" | "spinRpm" | "launchDeg" | "noseDeg" | "hyzerDeg", number | null>;
  bestSpeedMps: number | null;
}

export function summarizeThrows(throws: readonly ThrowRecord[]): ThrowSummary {
  const values = (k: keyof ThrowMetrics) => throws.map((t) => t.metrics[k]).filter((v): v is number => typeof v === "number");
  const speeds = values("speedMps");
  return {
    count: throws.length,
    avg: {
      speedMps: mean(speeds),
      spinRpm: mean(values("spinRpm")),
      launchDeg: mean(values("launchDeg")),
      noseDeg: mean(values("noseDeg")),
      hyzerDeg: mean(values("hyzerDeg")),
    },
    bestSpeedMps: speeds.length ? Math.max(...speeds) : null,
  };
}

// ---------- Sorting ----------

export type SortKey = "thrownAt" | "speedMps" | "spinRpm" | "launchDeg" | "noseDeg" | "hyzerDeg" | "wobbleDeg";
export type SortDir = "asc" | "desc";

/** Sorted copy. Throws missing the number always go last, whichever way the sort runs. */
export function sortThrows(throws: readonly ThrowRecord[], key: SortKey, dir: SortDir): ThrowRecord[] {
  const value = (t: ThrowRecord) => (key === "thrownAt" ? Date.parse(t.thrownAt) : t.metrics[key]);
  const sign = dir === "asc" ? 1 : -1;
  return [...throws].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === undefined || vb === undefined) return va === vb ? 0 : va === undefined ? 1 : -1;
    return (va - vb) * sign;
  });
}

// ---------- Import batches ----------

export interface ImportBatch {
  batchId: string;
  fileName: string;
  importedAt: string;
  count: number;
}

/** One entry per import (newest import first). Throws not from a file are not listed. */
export function importBatches(throws: readonly ThrowRecord[]): ImportBatch[] {
  const by = new Map<string, ImportBatch>();
  for (const t of throws) {
    if (!t.importInfo) continue;
    const b = by.get(t.importInfo.batchId);
    if (b) b.count++;
    else by.set(t.importInfo.batchId, { batchId: t.importInfo.batchId, fileName: t.importInfo.fileName, importedAt: t.importInfo.importedAt, count: 1 });
  }
  return [...by.values()].sort((a, b) => b.importedAt.localeCompare(a.importedAt));
}

// ---------- Formatting (stored units → the units chosen in Settings) ----------

type Units = SettingsRecord["units"];

/** "45.0 mph" / "72.4 km/h", or "–" when missing. */
export function formatSpeed(mps: number | null | undefined, units: Units): string {
  if (mps === null || mps === undefined) return "–";
  return `${speedFromMps(mps, units).toFixed(1)} ${units === "mph" ? "mph" : "km/h"}`;
}

/** Feet alongside mph, metres alongside km/h. */
export function formatDistance(m: number | null | undefined, units: Units): string {
  if (m === null || m === undefined) return "–";
  return units === "mph" ? `${Math.round(distanceFromMetres(m, "ft"))} ft` : `${Math.round(m)} m`;
}

export function formatDegrees(deg: number | null | undefined): string {
  return deg === null || deg === undefined ? "–" : `${deg.toFixed(1)}°`;
}

export function formatRpm(rpm: number | null | undefined): string {
  return rpm === null || rpm === undefined ? "–" : `${Math.round(rpm).toLocaleString()} rpm`;
}
