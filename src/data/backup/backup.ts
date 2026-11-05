/**
 * Backup export / import.
 *
 * Typical flow (see SettingsPage for the UI):
 *
 *   EXPORT:  const backup = await createBackup();
 *            downloadBackup(backup);          // ./download.ts
 *            await markBackupDone();          // ../storage.ts
 *
 *   IMPORT:  const parsed = parseBackup(fileText);           // 1. validate (no database writes)
 *            if (!parsed.ok) show(parsed.error);
 *            const plan = await planImport(parsed.backup);    // 2. preview: new / identical / conflicting
 *            const result = await applyImport(plan, { conflict: "skip" });  // 3. write
 *
 * Safety rules:
 * - Nothing is ever overwritten silently. Records whose id already exists with different
 *   content are "conflicting" and the caller must choose a policy.
 * - With the "replace" policy, a full backup of the current data is created FIRST and returned
 *   as `result.preImportBackup`, so the UI can offer it as a download (an undo).
 * - If the database changed between preview and apply, applyImport refuses (StalePlanError)
 *   instead of guessing.
 */
import { db, SCHEMA_VERSION } from "../db";
import {
  DEFAULT_SETTINGS,
  type GuidedSessionRecord,
  type LiveSessionRecord,
  type PlanRecord,
  type SettingsRecord,
  type ThrowRecord,
  type VideoAnalysisRecord,
} from "../types";
import {
  analysisRecordSchema,
  BACKUP_APP_ID,
  BACKUP_FORMAT_VERSION,
  envelopeSchema,
  guidedSessionRecordSchema,
  liveSessionRecordSchema,
  planRecordSchema,
  settingsRecordSchema,
  throwRecordSchema,
  type Backup,
} from "./schema";

export type { Backup } from "./schema";

// ---------- Export ----------

/** Reads everything from the local database into a backup object. */
export async function createBackup(now: Date = new Date()): Promise<Backup> {
  const [analyses, settings, liveSessions, guidedSessions, throws, plans] = await Promise.all([
    db.analyses.orderBy("createdAt").toArray(),
    db.settings.get("settings"),
    db.liveSessions.orderBy("endedAt").toArray(),
    db.guidedSessions.orderBy("endedAt").toArray(),
    db.throws.orderBy("thrownAt").toArray(),
    db.plans.orderBy("createdAt").toArray(),
  ]);
  return {
    app: BACKUP_APP_ID,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    analyses,
    settings: settings ?? null,
    liveSessions,
    guidedSessions,
    throws,
    plans,
  };
}

/** Compact JSON (pose frames make pretty-printing several times larger). */
export function serializeBackup(backup: Backup): string {
  return JSON.stringify(backup);
}

/** e.g. "disc-golf-companion-backup-2026-10-11.json" (local date). */
export function backupFileName(date: Date = new Date(), suffix = ""): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `disc-golf-companion-backup-${day}${suffix}.json`;
}

// ---------- Parse / validate ----------

export type BackupErrorCode =
  | "invalid-json"
  | "not-a-backup"
  | "wrong-app"
  | "future-format"
  | "invalid-records"
  | "duplicate-ids";

export interface BackupError {
  code: BackupErrorCode;
  /** One plain-language sentence suitable for showing to the user. */
  message: string;
  /** Extra lines, e.g. "Analysis #3: frames[12].timeMs must be a number". At most MAX_DETAILS. */
  details: string[];
}

export type ParseBackupResult =
  | { ok: true; backup: Backup; warnings: string[] }
  | { ok: false; error: BackupError };

const MAX_DETAILS = 10;

function fail(code: BackupErrorCode, message: string, details: string[] = []): ParseBackupResult {
  return { ok: false, error: { code, message, details: details.slice(0, MAX_DETAILS) } };
}

function describeIssues(error: { issues: ReadonlyArray<{ path: PropertyKey[]; message: string }> }): string {
  return error.issues
    .slice(0, 3)
    .map((i) => (i.path.length ? `${i.path.map(String).join(".")}: ${i.message}` : i.message))
    .join("; ");
}

/**
 * Validates the text of a backup file. Does not touch the database.
 * The whole file is rejected if any record is invalid — a partly corrupted file is not
 * trustworthy, and importing "most of it" would hide the problem.
 */
export function parseBackup(text: string): ParseBackupResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail("invalid-json", "This file is not valid JSON. It may be damaged or not a backup file.");
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return fail("not-a-backup", "This file does not look like a Disc Golf Companion backup.");
  }
  const app = (raw as Record<string, unknown>).app;
  if (app !== undefined && app !== BACKUP_APP_ID) {
    return fail("wrong-app", `This backup was made by a different app ("${String(app)}"), so it can't be imported here.`);
  }

  const envelope = envelopeSchema.safeParse(raw);
  if (!envelope.success) {
    return fail("not-a-backup", "This file does not look like a Disc Golf Companion backup.", [describeIssues(envelope.error)]);
  }
  const env = envelope.data;
  if (env.app !== BACKUP_APP_ID) {
    return fail("wrong-app", `This backup was made by a different app ("${env.app}"), so it can't be imported here.`);
  }
  if (env.formatVersion > BACKUP_FORMAT_VERSION) {
    return fail(
      "future-format",
      `This backup uses a newer file format (version ${env.formatVersion}) than this version of the app understands (version ${BACKUP_FORMAT_VERSION}). Update the app and try again.`,
    );
  }

  const analyses: VideoAnalysisRecord[] = [];
  const details: string[] = [];
  let badCount = 0;
  env.analyses.forEach((rec, index) => {
    const r = analysisRecordSchema.safeParse(rec);
    if (r.success) {
      analyses.push(r.data as VideoAnalysisRecord);
    } else {
      badCount++;
      const title = typeof (rec as { title?: unknown })?.title === "string" ? ` ("${(rec as { title: string }).title}")` : "";
      details.push(`Analysis #${index + 1}${title}: ${describeIssues(r.error)}`);
    }
  });

  let settings: SettingsRecord | null = null;
  if (env.settings !== undefined && env.settings !== null) {
    const s = settingsRecordSchema.safeParse(env.settings);
    if (s.success) settings = s.data as SettingsRecord;
    else {
      badCount++;
      details.push(`Settings: ${describeIssues(s.error)}`);
    }
  }

  const liveSessions: LiveSessionRecord[] = [];
  (env.liveSessions ?? []).forEach((rec, index) => {
    const r = liveSessionRecordSchema.safeParse(rec);
    if (r.success) liveSessions.push(r.data as LiveSessionRecord);
    else {
      badCount++;
      details.push(`Live Coach session #${index + 1}: ${describeIssues(r.error)}`);
    }
  });

  const guidedSessions: GuidedSessionRecord[] = [];
  (env.guidedSessions ?? []).forEach((rec, index) => {
    const r = guidedSessionRecordSchema.safeParse(rec);
    if (r.success) guidedSessions.push(r.data as GuidedSessionRecord);
    else {
      badCount++;
      details.push(`Guided Session #${index + 1}: ${describeIssues(r.error)}`);
    }
  });

  const throws: ThrowRecord[] = [];
  (env.throws ?? []).forEach((rec, index) => {
    const r = throwRecordSchema.safeParse(rec);
    if (r.success) throws.push(r.data as ThrowRecord);
    else {
      badCount++;
      details.push(`Throw #${index + 1}: ${describeIssues(r.error)}`);
    }
  });

  const plans: PlanRecord[] = [];
  (env.plans ?? []).forEach((rec, index) => {
    const r = planRecordSchema.safeParse(rec);
    if (r.success) plans.push(r.data as PlanRecord);
    else {
      badCount++;
      details.push(`2-week plan #${index + 1}: ${describeIssues(r.error)}`);
    }
  });

  if (badCount > 0) {
    return fail(
      "invalid-records",
      `${badCount} item${badCount === 1 ? " in this backup is" : "s in this backup are"} damaged or in an unexpected format, so nothing was imported.`,
      details,
    );
  }

  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const a of analyses) {
    if (seen.has(a.id)) dupes.add(a.id);
    seen.add(a.id);
  }
  if (dupes.size > 0) {
    return fail("duplicate-ids", "This backup contains the same analysis more than once, so it may be damaged.", [...dupes].map((id) => `Repeated id: ${id}`));
  }
  const liveSeen = new Set<string>();
  const liveDupes = new Set<string>();
  for (const l of liveSessions) {
    if (liveSeen.has(l.id)) liveDupes.add(l.id);
    liveSeen.add(l.id);
  }
  if (liveDupes.size > 0) {
    return fail("duplicate-ids", "This backup contains the same Live Coach session more than once, so it may be damaged.", [...liveDupes].map((id) => `Repeated id: ${id}`));
  }

  const guidedSeen = new Set<string>();
  const guidedDupes = new Set<string>();
  for (const g of guidedSessions) {
    if (guidedSeen.has(g.id)) guidedDupes.add(g.id);
    guidedSeen.add(g.id);
  }
  if (guidedDupes.size > 0) {
    return fail("duplicate-ids", "This backup contains the same Guided Session more than once, so it may be damaged.", [...guidedDupes].map((id) => `Repeated id: ${id}`));
  }

  const throwSeen = new Set<string>();
  const throwDupes = new Set<string>();
  for (const t of throws) {
    if (throwSeen.has(t.id)) throwDupes.add(t.id);
    throwSeen.add(t.id);
  }
  if (throwDupes.size > 0) {
    return fail("duplicate-ids", "This backup contains the same throw more than once, so it may be damaged.", [...throwDupes].map((id) => `Repeated id: ${id}`));
  }

  const planDupes = plans.map((p) => p.id).filter((id, i, all) => all.indexOf(id) !== i);
  if (planDupes.length > 0) {
    return fail("duplicate-ids", "This backup contains the same 2-week plan more than once, so it may be damaged.", [...new Set(planDupes)].map((id) => `Repeated id: ${id}`));
  }

  const warnings: string[] = [];
  if (env.schemaVersion > SCHEMA_VERSION) {
    warnings.push(
      "This backup was made by a newer version of the app. It passed all checks, but some newer information may not be shown until you update.",
    );
  }

  return {
    ok: true,
    warnings,
    backup: {
      app: BACKUP_APP_ID,
      formatVersion: BACKUP_FORMAT_VERSION,
      schemaVersion: env.schemaVersion,
      exportedAt: env.exportedAt,
      analyses,
      settings,
      liveSessions,
      guidedSessions,
      throws,
      plans,
    },
  };
}

// ---------- Plan (preview) ----------

export interface ImportConflict {
  incoming: VideoAnalysisRecord;
  existing: VideoAnalysisRecord;
  /** true if the backup's copy was edited more recently; null if the dates are equal. */
  incomingIsNewer: boolean | null;
}

export interface ImportPlan {
  backup: Backup;
  /** Not on this device yet — will be added. */
  newRecords: VideoAnalysisRecord[];
  /** Already on this device with exactly the same content — nothing to do. */
  identical: VideoAnalysisRecord[];
  /** Same id exists on this device but the content differs — needs a decision. */
  conflicting: ImportConflict[];
  /**
   * Live Coach sessions not on this device yet — will be added. A saved session never changes, so
   * one whose id is already here is left as it is (no conflicts to decide).
   */
  newLiveSessions: LiveSessionRecord[];
  /** Live Coach sessions already on this device. */
  existingLiveSessions: number;
  /** Guided Sessions not on this device yet (like Live Coach sessions, a saved one never changes). */
  newGuidedSessions: GuidedSessionRecord[];
  /** Guided Sessions already on this device. */
  existingGuidedSessions: number;
  /**
   * Throws not on this device yet. A throw counts as already here when its id OR its dedupe key
   * is (e.g. the same TechDisc file was imported on two devices), so restoring never doubles it.
   */
  newThrows: ThrowRecord[];
  /** Throws already on this device (left as they are). */
  existingThrows: number;
  /**
   * 2-week plans not on this device yet. A plan already here is left as it is: this device's
   * copy has its own ticked-off days, and the one in use wins.
   */
  newPlans: PlanRecord[];
  /** 2-week plans already on this device. */
  existingPlans: number;
}

/** Compares the backup against the database without changing anything. */
export async function planImport(backup: Backup): Promise<ImportPlan> {
  const existing = await db.analyses.bulkGet(backup.analyses.map((a) => a.id));
  const liveHere = await db.liveSessions.bulkGet(backup.liveSessions.map((l) => l.id));
  const newLiveSessions = backup.liveSessions.filter((_, i) => !liveHere[i]);
  const guidedHere = await db.guidedSessions.bulkGet(backup.guidedSessions.map((g) => g.id));
  const newGuidedSessions = backup.guidedSessions.filter((_, i) => !guidedHere[i]);
  const throwsHere = await db.throws.bulkGet(backup.throws.map((t) => t.id));
  const keysHere = new Set(
    (await db.throws.where("dedupeKey").anyOf([...new Set(backup.throws.map((t) => t.dedupeKey))]).toArray()).map((t) => t.dedupeKey),
  );
  const newThrows = backup.throws.filter((t, i) => {
    if (throwsHere[i] || keysHere.has(t.dedupeKey)) return false;
    keysHere.add(t.dedupeKey); // the same throw twice in one backup is added once
    return true;
  });
  const plansHere = await db.plans.bulkGet(backup.plans.map((p) => p.id));
  const newPlans = backup.plans.filter((_, i) => !plansHere[i]);
  const plan: ImportPlan = {
    backup,
    newRecords: [],
    identical: [],
    conflicting: [],
    newLiveSessions,
    existingLiveSessions: backup.liveSessions.length - newLiveSessions.length,
    newGuidedSessions,
    existingGuidedSessions: backup.guidedSessions.length - newGuidedSessions.length,
    newThrows,
    existingThrows: backup.throws.length - newThrows.length,
    newPlans,
    existingPlans: backup.plans.length - newPlans.length,
  };
  backup.analyses.forEach((incoming, i) => {
    const current = existing[i];
    if (!current) plan.newRecords.push(incoming);
    else if (deepEqual(current, incoming)) plan.identical.push(incoming);
    else {
      const a = Date.parse(incoming.updatedAt);
      const b = Date.parse(current.updatedAt);
      plan.conflicting.push({ incoming, existing: current, incomingIsNewer: a === b ? null : a > b });
    }
  });
  return plan;
}

// ---------- Apply ----------

/**
 * What to do with conflicting records:
 * - "skip":      keep the version on this device, ignore the backup's version (safest).
 * - "replace":   overwrite with the backup's version. A pre-import backup is made first.
 * - "keep-both": keep this device's version AND add the backup's version as a copy with a new id.
 */
export type ConflictPolicy = "skip" | "replace" | "keep-both";

export interface ApplyImportOptions {
  conflict: ConflictPolicy;
  /** Also restore preferences (handedness, style, units, pose model). Default false. */
  restoreSettings?: boolean;
}

export interface ImportResult {
  added: number;
  replaced: number;
  keptBoth: number;
  skipped: number;
  identical: number;
  /** Live Coach sessions added. */
  liveSessionsAdded: number;
  /** Guided Sessions added. */
  guidedSessionsAdded: number;
  /** Throws added. */
  throwsAdded: number;
  /** 2-week plans added. */
  plansAdded: number;
  settingsRestored: boolean;
  /** Snapshot of the data as it was just before a "replace" import. Offer it as a download. */
  preImportBackup: Backup | null;
}

export class StalePlanError extends Error {
  constructor() {
    super("Your data changed after the preview was made. Please choose the file again to get a fresh preview.");
    this.name = "StalePlanError";
  }
}

export const KEEP_BOTH_TITLE_SUFFIX = " (imported copy)";

export async function applyImport(plan: ImportPlan, options: ApplyImportOptions): Promise<ImportResult> {
  const { conflict, restoreSettings = false } = options;
  const result: ImportResult = {
    added: 0,
    replaced: 0,
    keptBoth: 0,
    skipped: 0,
    identical: plan.identical.length,
    liveSessionsAdded: 0,
    guidedSessionsAdded: 0,
    throwsAdded: 0,
    plansAdded: 0,
    settingsRestored: false,
    preImportBackup: null,
  };

  if (conflict === "replace" && plan.conflicting.length > 0) {
    result.preImportBackup = await createBackup();
  }

  await db.transaction("rw", [db.analyses, db.settings, db.liveSessions, db.guidedSessions, db.throws, db.plans], async () => {
    // Re-check inside the transaction so nothing is overwritten based on an outdated preview.
    const fresh = await planImport(plan.backup);
    if (!samePlan(plan, fresh)) throw new StalePlanError();

    const toWrite: VideoAnalysisRecord[] = [...plan.newRecords];
    result.added = plan.newRecords.length;

    for (const c of plan.conflicting) {
      if (conflict === "skip") result.skipped++;
      else if (conflict === "replace") {
        toWrite.push(c.incoming);
        result.replaced++;
      } else {
        toWrite.push({ ...c.incoming, id: newId(), title: c.incoming.title + KEEP_BOTH_TITLE_SUFFIX });
        result.keptBoth++;
      }
    }
    // put (not saveAnalysis) so the original updatedAt dates are preserved.
    if (toWrite.length) await db.analyses.bulkPut(toWrite);
    if (plan.newLiveSessions.length) await db.liveSessions.bulkPut(plan.newLiveSessions);
    result.liveSessionsAdded = plan.newLiveSessions.length;
    if (plan.newGuidedSessions.length) await db.guidedSessions.bulkPut(plan.newGuidedSessions);
    result.guidedSessionsAdded = plan.newGuidedSessions.length;
    if (plan.newThrows.length) await db.throws.bulkPut(plan.newThrows);
    result.throwsAdded = plan.newThrows.length;
    if (plan.newPlans.length) await db.plans.bulkPut(plan.newPlans);
    result.plansAdded = plan.newPlans.length;

    if (restoreSettings && plan.backup.settings) {
      const current = (await db.settings.get("settings")) ?? DEFAULT_SETTINGS;
      await db.settings.put(mergeImportedSettings(current, plan.backup.settings));
      result.settingsRestored = true;
    }
  });

  return result;
}

/**
 * Settings from a backup, with two things kept from THIS device:
 * - lastBackupAt (it describes this device's backups, not the file's),
 * - heavy-model consent (consent to contact Google's servers is given per device, in person).
 */
export function mergeImportedSettings(current: SettingsRecord, imported: SettingsRecord): SettingsRecord {
  const merged: SettingsRecord = {
    ...DEFAULT_SETTINGS,
    ...imported,
    id: "settings",
    lastBackupAt: current.lastBackupAt,
    heavyModelConsent: current.heavyModelConsent,
  };
  if (merged.poseModel === "heavy" && !merged.heavyModelConsent) merged.poseModel = "full";
  return merged;
}

// ---------- helpers ----------

function samePlan(a: ImportPlan, b: ImportPlan): boolean {
  const ids = (list: { id: string }[]) => list.map((r) => r.id).join("\n");
  return (
    ids(a.newRecords) === ids(b.newRecords) &&
    ids(a.identical) === ids(b.identical) &&
    ids(a.conflicting.map((c) => c.incoming)) === ids(b.conflicting.map((c) => c.incoming)) &&
    ids(a.newLiveSessions) === ids(b.newLiveSessions) &&
    ids(a.newGuidedSessions) === ids(b.newGuidedSessions) &&
    ids(a.newThrows) === ids(b.newThrows) &&
    ids(a.newPlans) === ids(b.newPlans) &&
    a.conflicting.every((c, i) => deepEqual(c.existing, b.conflicting[i]?.existing))
  );
}

export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Structural equality for JSON-like data. Object key order is ignored; keys whose value is
 * `undefined` count as absent (that is how they look after a JSON round-trip). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b);
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    if (a.length !== bb.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], bb[i])) return false;
    return true;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
  if (ak.length !== bk.length) return false;
  for (const k of ak) if (!deepEqual(ao[k], bo[k])) return false;
  return true;
}
