/**
 * Turning a CSV file into throw records. Pure functions: no database, no React.
 *
 * Flow (see ThrowsPage / ImportPanel for the UI):
 *   const table = parseCsv(text);
 *   const mapping = detectTechDisc(table.header) ?? guessMapping(table.header);  // the user can change a guessed mapping
 *   const converted = convertRows(table, mapping, { format, fileName, ... });
 *   const plan = planThrowImport(converted, await existingDedupeKeys(keys));      // N new / M already here / K skipped
 *
 * TechDisc's export format is NOT documented. The column names below come from a third-party
 * project's sample file (github.com/cin/disc-golf-trends, tests/fixtures/throws.csv), not from a
 * real export we have seen. Detection is therefore tolerant: column order, letter case, spaces,
 * extra columns and some missing columns are all fine.
 */
import { normalizeHeader, type CsvTable } from "../../../core/csv";
import { kmhToMps, mphToMps, mpsToKmh, mpsToMph } from "../../../core/units";
import type { ThrowMetrics, ThrowRecord, ThrowSource } from "../../../data/types";

// ---------- Fields and mapping ----------

/** Things a column can hold. */
export const THROW_FIELDS = [
  "time",
  "speed",
  "spin",
  "launch",
  "nose",
  "hyzer",
  "wobble",
  "advanceRatio",
  "distance",
  "style",
  "shape",
  "id",
  "tags",
  "notes",
] as const;
export type ThrowField = (typeof THROW_FIELDS)[number];

/** Plain-language names for the column-mapping step. */
export const FIELD_LABELS: Record<ThrowField, string> = {
  time: "When the throw happened",
  speed: "Speed",
  spin: "Spin (rpm)",
  launch: "Launch angle (°)",
  nose: "Nose angle (°)",
  hyzer: "Hyzer angle (°)",
  wobble: "Wobble (°)",
  advanceRatio: "Advance ratio",
  distance: "Distance",
  style: "Throw style (backhand / forehand)",
  shape: "Shot shape (e.g. hyzer, flat)",
  id: "Throw id (to spot repeats)",
  tags: "Tags",
  notes: "Notes",
};

/** The metric fields: a row needs at least one of these to count as a throw. */
const METRIC_FIELDS = ["speed", "spin", "launch", "nose", "hyzer", "wobble", "advanceRatio", "distance"] as const;

export type SpeedUnit = "mph" | "kmh";
export type DistanceUnit = "ft" | "m";

export interface ColumnMapping {
  /** Column number (0-based) for each field, or null when the file doesn't have it. */
  columns: Record<ThrowField, number | null>;
  /** A second time column, tried when the first is empty or unreadable (TechDisc's text date). */
  timeFallback: number | null;
  speedUnit: SpeedUnit;
  distanceUnit: DistanceUnit;
}

export function emptyMapping(): ColumnMapping {
  const columns = Object.fromEntries(THROW_FIELDS.map((f) => [f, null])) as Record<ThrowField, number | null>;
  return { columns, timeFallback: null, speedUnit: "mph", distanceUnit: "ft" };
}

/** True when the mapping has a time column and at least one number column. */
export function mappingIsUsable(m: ColumnMapping): boolean {
  return m.columns.time !== null && METRIC_FIELDS.some((f) => m.columns[f] !== null);
}

// ---------- TechDisc detection ----------

/**
 * If the header looks like a TechDisc export, the mapping for it; otherwise null.
 *
 * Needs: a time column (timeSeconds or time), a speed column (speedMph or speedKmh), spinRpm and
 * at least one of the angle columns. Everything else is optional.
 */
export function detectTechDisc(header: readonly string[]): ColumnMapping | null {
  const at = new Map<string, number>();
  header.forEach((h, i) => {
    const key = normalizeHeader(h);
    if (key && !at.has(key)) at.set(key, i);
  });
  const col = (name: string) => at.get(name) ?? null;

  const timeSeconds = col("timeseconds");
  const timeText = col("time");
  const mph = col("speedmph");
  const kmh = col("speedkmh");
  const spin = col("spinrpm");
  const angles = ["launchangle", "noseangle", "hyzerangle"].some((n) => at.has(n));
  if ((timeSeconds === null && timeText === null) || (mph === null && kmh === null) || spin === null || !angles) return null;

  const feet = col("distancefeet");
  const metres = col("distancemeters") ?? col("distancemetres");
  return {
    columns: {
      time: timeSeconds ?? timeText,
      speed: mph ?? kmh,
      spin,
      launch: col("launchangle"),
      nose: col("noseangle"),
      hyzer: col("hyzerangle"),
      wobble: col("wobbleangle"),
      advanceRatio: col("advanceratio"),
      distance: feet ?? metres,
      style: col("primarythrowtype"),
      shape: col("throwtype"),
      id: col("id"),
      tags: col("tags"),
      notes: col("notes"),
    },
    timeFallback: timeSeconds !== null ? timeText : null,
    speedUnit: mph !== null ? "mph" : "kmh",
    distanceUnit: feet !== null ? "ft" : "m",
  };
}

// ---------- Guessing a mapping for any other CSV ----------

/** For each field, tests on the normalised header, best first. */
const GUESSES: Record<ThrowField, ((h: string) => boolean)[]> = {
  time: [(h) => h === "timeseconds" || h === "timestamp", (h) => h === "time" || h === "date" || h === "datetime" || h === "when",(h) => h.includes("time") || h.includes("date")],
  speed: [(h) => h.startsWith("speed"), (h) => h.includes("speed") || h === "mph" || h === "kmh"],
  spin: [(h) => h.startsWith("spin"), (h) => h.includes("spin") || h.includes("rpm")],
  launch: [(h) => h.includes("launch")],
  nose: [(h) => h.includes("nose")],
  hyzer: [(h) => h.includes("hyzer")],
  wobble: [(h) => h.includes("wobble")],
  advanceRatio: [(h) => h.includes("advance")],
  distance: [(h) => h.startsWith("dist"), (h) => h.includes("distance")],
  style: [(h) => h === "primarythrowtype" || h === "style" || h === "throwstyle", (h) => h.includes("style")],
  shape: [(h) => h === "throwtype" || h === "shape", (h) => h.includes("shape")],
  id: [(h) => h === "id" || h === "throwid"],
  tags: [(h) => h === "tags" || h === "tag"],
  notes: [(h) => h.startsWith("note") || h.startsWith("comment")],
};

/**
 * A best guess from the column names, for the user to check in the column-mapping step. Each
 * column is used for at most one field.
 */
export function guessMapping(header: readonly string[]): ColumnMapping {
  const m = emptyMapping();
  const keys = header.map(normalizeHeader);
  const used = new Set<number>();
  for (const field of THROW_FIELDS) {
    for (const test of GUESSES[field]) {
      const i = keys.findIndex((k, idx) => !used.has(idx) && k !== "" && test(k));
      if (i >= 0) {
        m.columns[field] = i;
        used.add(i);
        break;
      }
    }
  }
  const speedKey = m.columns.speed !== null ? keys[m.columns.speed]! : "";
  if (/kmh|kph|km/.test(speedKey)) m.speedUnit = "kmh";
  const distKey = m.columns.distance !== null ? keys[m.columns.distance]! : "";
  // Normalised names have no spaces, so "Distance (m)" is "distancem".
  if (/meter|metre|m$/.test(distKey)) m.distanceUnit = "m";
  return m;
}

// ---------- Reading cells ----------

/**
 * A number from a cell, or null. Accepts "45", " 45.00 ", "-1.5", "1,234.5" and a trailing unit
 * ("45 mph", "8°"). Decimal commas ("45,5") are NOT accepted: they can't be told apart from
 * thousands separators.
 */
export function parseNumber(cell: string | undefined): number | null {
  if (cell === undefined) return null;
  let s = cell.trim().replace(/\s*[a-z°%/]+$/i, "");
  if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** US time-zone abbreviations (TechDisc's sample uses "EDT"), as hours from UTC. */
const ZONES: Record<string, number> = {
  UTC: 0, GMT: 0, Z: 0,
  EST: -5, EDT: -4, CST: -6, CDT: -5, MST: -7, MDT: -6, PST: -8, PDT: -7,
  AKST: -9, AKDT: -8, HST: -10,
};

/** Times outside 2000–2100 are treated as unreadable (e.g. a column of small numbers). */
const MIN_MS = Date.UTC(2000, 0, 1);
const MAX_MS = Date.UTC(2100, 0, 1);
const sane = (ms: number) => (Number.isFinite(ms) && ms >= MIN_MS && ms < MAX_MS ? ms : null);

/**
 * When a throw happened, in milliseconds since 1970 (UTC), or null.
 *
 * - A plain number is a Unix time: seconds (TechDisc's `timeSeconds`), or milliseconds when it
 *   is too large to be seconds.
 * - "5/7/2026, 11:00:00 AM EDT" (TechDisc's `time`) is read as month/day/year. A known US zone
 *   is applied; with no zone (or an unknown one) the time is taken as this device's local time.
 * - Anything else is tried as an ISO date ("2026-05-07T15:00:00Z").
 */
export function parseTime(cell: string | undefined): number | null {
  const s = cell?.trim() ?? "";
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return sane(n > 1e11 ? n : n * 1000);
  }
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?\s*([a-z]{1,5})?$/i.exec(s);
  if (us) {
    const [, mo, d, y, hh, mi, ss, ampm, zone] = us;
    let hour = Number(hh);
    if (ampm) hour = (hour % 12) + (ampm.toLowerCase() === "pm" ? 12 : 0);
    const parts = [Number(y), Number(mo) - 1, Number(d), hour, Number(mi), Number(ss ?? 0)] as const;
    // Reject impossible dates instead of letting them roll over (13/45 is not 14 Feb next year).
    const check = new Date(Date.UTC(...parts));
    if (check.getUTCMonth() !== parts[1] || check.getUTCDate() !== parts[2] || check.getUTCHours() !== hour || check.getUTCMinutes() !== parts[4] || parts[5] > 59) {
      return null;
    }
    const offset = zone ? ZONES[zone.toUpperCase()] : undefined;
    if (offset !== undefined) return sane(Date.UTC(...parts) - offset * 3_600_000);
    return sane(new Date(...parts).getTime());
  }
  return sane(Date.parse(s));
}

/** Backhand / forehand from a source's label, or null for anything else (roller, thumber…). */
export function mapStyle(raw: string | null | undefined): "backhand" | "forehand" | null {
  if (!raw) return null;
  if (/back\s*hand/i.test(raw)) return "backhand";
  if (/fore\s*hand|side\s*arm/i.test(raw)) return "forehand";
  return null;
}

// ---------- Unit conversion (to the stored units; see ThrowMetrics) ----------

const METRES_PER_FOOT = 0.3048;

export function speedToMps(value: number, unit: SpeedUnit): number {
  return unit === "mph" ? mphToMps(value) : kmhToMps(value);
}

export function distanceToMetres(value: number, unit: DistanceUnit): number {
  return unit === "ft" ? value * METRES_PER_FOOT : value;
}

/** For display: m/s → the speed unit in Settings (mph or km/h). */
export function speedFromMps(mps: number, unit: SpeedUnit): number {
  return unit === "mph" ? mpsToMph(mps) : mpsToKmh(mps);
}

/** For display: metres → feet (when speed is shown in mph) or metres. */
export function distanceFromMetres(m: number, unit: DistanceUnit): number {
  return unit === "ft" ? m / METRES_PER_FOOT : m;
}

// ---------- Converting rows ----------

export type SkipReason = "no-time" | "no-numbers" | "repeated-in-file";

export const SKIP_REASON_TEXT: Record<SkipReason, string> = {
  "no-time": "no readable date or time",
  "no-numbers": "no throw numbers (speed, spin, angles…)",
  "repeated-in-file": "the same throw appears earlier in this file",
};

export interface SkippedRow {
  line: number;
  reason: SkipReason;
}

export interface ConvertOptions {
  format: "techdisc" | "mapped";
  fileName: string;
  batchId: string;
  importedAt: string;
  makeId: () => string;
}

export interface ConvertResult {
  throws: ThrowRecord[];
  skipped: SkippedRow[];
}

/** The dedupe key for a throw (see ThrowRecord.dedupeKey). */
export function dedupeKeyFor(source: ThrowSource, sourceId: string | null, thrownAtMs: number, speedMps: number | undefined): string {
  if (sourceId) return `${source}:${sourceId}`;
  return `${source}:t${thrownAtMs}|s${speedMps === undefined ? "-" : speedMps.toFixed(1)}`;
}

/** Reads every row with the mapping. Rows without a time or without any numbers are skipped. */
export function convertRows(table: CsvTable, mapping: ColumnMapping, opts: ConvertOptions): ConvertResult {
  const source: ThrowSource = opts.format === "techdisc" ? "techdisc" : "csv";
  const { columns } = mapping;
  const throws: ThrowRecord[] = [];
  const skipped: SkippedRow[] = [];
  const seen = new Set<string>();

  for (const row of table.rows) {
    const cell = (i: number | null) => (i === null ? "" : (row.cells[i] ?? "").trim());
    const num = (f: ThrowField) => parseNumber(cell(columns[f])) ?? undefined;

    const ms = parseTime(cell(columns.time)) ?? parseTime(cell(mapping.timeFallback));
    if (ms === null) {
      skipped.push({ line: row.line, reason: "no-time" });
      continue;
    }

    const speed = num("speed");
    const distance = num("distance");
    const metrics: ThrowMetrics = {};
    if (speed !== undefined) metrics.speedMps = speedToMps(speed, mapping.speedUnit);
    const spin = num("spin");
    if (spin !== undefined) metrics.spinRpm = spin;
    const launch = num("launch");
    if (launch !== undefined) metrics.launchDeg = launch;
    const nose = num("nose");
    if (nose !== undefined) metrics.noseDeg = nose;
    const hyzer = num("hyzer");
    if (hyzer !== undefined) metrics.hyzerDeg = hyzer;
    const wobble = num("wobble");
    if (wobble !== undefined) metrics.wobbleDeg = wobble;
    const advance = num("advanceRatio");
    if (advance !== undefined) metrics.advanceRatio = advance;
    if (distance !== undefined) metrics.distanceM = distanceToMetres(distance, mapping.distanceUnit);
    if (Object.keys(metrics).length === 0) {
      skipped.push({ line: row.line, reason: "no-numbers" });
      continue;
    }

    const sourceId = cell(columns.id) || null;
    const dedupeKey = dedupeKeyFor(source, sourceId, ms, metrics.speedMps);
    if (seen.has(dedupeKey)) {
      skipped.push({ line: row.line, reason: "repeated-in-file" });
      continue;
    }
    seen.add(dedupeKey);

    const styleRaw = cell(columns.style) || null;
    const shapeRaw = cell(columns.shape) || null;
    throws.push({
      id: opts.makeId(),
      source,
      sourceId,
      dedupeKey,
      thrownAt: new Date(ms).toISOString(),
      style: mapStyle(styleRaw) ?? mapStyle(shapeRaw),
      styleRaw,
      shapeRaw,
      metrics,
      tags: cell(columns.tags),
      notes: cell(columns.notes),
      importInfo: { batchId: opts.batchId, fileName: opts.fileName, importedAt: opts.importedAt, line: row.line, format: opts.format },
    });
  }
  return { throws, skipped };
}

// ---------- Plan: new vs already imported ----------

export interface ThrowImportPlan {
  /** Throws to add. */
  toAdd: ThrowRecord[];
  /** Throws that are already on this device (same dedupe key). */
  alreadyImported: number;
  skipped: SkippedRow[];
}

export function planThrowImport(converted: ConvertResult, existingKeys: ReadonlySet<string>): ThrowImportPlan {
  const toAdd = converted.throws.filter((t) => !existingKeys.has(t.dedupeKey));
  return { toAdd, alreadyImported: converted.throws.length - toAdd.length, skipped: converted.skipped };
}

/** Skipped rows grouped by reason, e.g. { reason: "no-time", lines: [4, 9] }. */
export function groupSkipped(skipped: readonly SkippedRow[]): { reason: SkipReason; text: string; lines: number[] }[] {
  const by = new Map<SkipReason, number[]>();
  for (const s of skipped) by.set(s.reason, [...(by.get(s.reason) ?? []), s.line]);
  return [...by].map(([reason, lines]) => ({ reason, text: SKIP_REASON_TEXT[reason], lines }));
}
