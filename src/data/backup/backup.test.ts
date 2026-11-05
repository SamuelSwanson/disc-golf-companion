import { beforeEach, describe, expect, it } from "vitest";
import { db, SCHEMA_VERSION } from "../db";
import { saveAnalysis } from "../repositories/analyses";
import { getSettings, updateSettings } from "../repositories/settings";
import { makeAnalysis, makeFrames, makeGuidedSession, makeLiveSession, makePlan, makeThrow, resetDb } from "../testing/fixtures";
import { DEFAULT_SETTINGS } from "../types";
import {
  applyImport,
  backupFileName,
  createBackup,
  deepEqual,
  KEEP_BOTH_TITLE_SUFFIX,
  mergeImportedSettings,
  parseBackup,
  planImport,
  serializeBackup,
  StalePlanError,
  validateFrames,
  type Backup,
} from "./index";

beforeEach(resetDb);

async function exportText(): Promise<string> {
  return serializeBackup(await createBackup());
}

function parsedOrThrow(text: string): Backup {
  const r = parseBackup(text);
  if (!r.ok) throw new Error(`${r.error.message} ${r.error.details.join(" | ")}`);
  return r.backup;
}

describe("createBackup / parseBackup round-trip", () => {
  it("exports and re-imports into an empty database with identical content", async () => {
    const a = makeAnalysis();
    const b = makeAnalysis({ frames: makeFrames(10, 3), thumbnail: null, modelUsed: null });
    await db.analyses.bulkPut([a, b]);
    await updateSettings({ defaultHandedness: "left", units: "kmh" });

    const text = await exportText();
    const backup = parsedOrThrow(text);
    expect(backup.app).toBe("disc-golf-companion");
    expect(backup.formatVersion).toBe(1);
    expect(backup.schemaVersion).toBe(SCHEMA_VERSION);
    expect(backup.analyses).toHaveLength(2);

    await resetDb();
    const plan = await planImport(backup);
    expect(plan.newRecords).toHaveLength(2);
    const result = await applyImport(plan, { conflict: "skip", restoreSettings: true });
    expect(result).toMatchObject({ added: 2, replaced: 0, skipped: 0, keptBoth: 0, settingsRestored: true, preImportBackup: null });

    expect(deepEqual(await db.analyses.get(a.id), a)).toBe(true);
    expect(deepEqual(await db.analyses.get(b.id), b)).toBe(true);
    const s = await getSettings();
    expect(s.defaultHandedness).toBe("left");
    expect(s.units).toBe("kmh");
  });

  it("re-importing the same backup finds everything identical and changes nothing", async () => {
    await db.analyses.bulkPut([makeAnalysis(), makeAnalysis()]);
    const backup = parsedOrThrow(await exportText());
    const plan = await planImport(backup);
    expect(plan.identical).toHaveLength(2);
    expect(plan.newRecords).toHaveLength(0);
    expect(plan.conflicting).toHaveLength(0);
    const result = await applyImport(plan, { conflict: "replace" });
    expect(result.identical).toBe(2);
    expect(result.preImportBackup).toBeNull(); // nothing replaced, so no snapshot needed
    expect(await db.analyses.count()).toBe(2);
  });

  it("keeps unknown extra fields (from a newer app version) instead of dropping them", async () => {
    const rec = { ...makeAnalysis(), futureField: { a: 1 } };
    const backup: Backup = { ...(await createBackup()), analyses: [rec] };
    const parsed = parsedOrThrow(serializeBackup(backup));
    expect((parsed.analyses[0] as unknown as { futureField: unknown }).futureField).toEqual({ a: 1 });
  });

  it("names the file with the date", () => {
    expect(backupFileName(new Date(2026, 9, 5))).toBe("disc-golf-companion-backup-2026-10-05.json");
    expect(backupFileName(new Date(2026, 9, 5), "-before-import")).toBe("disc-golf-companion-backup-2026-10-05-before-import.json");
  });
});

describe("parseBackup rejects bad files with readable errors", () => {
  const valid = (): Record<string, unknown> => ({
    app: "disc-golf-companion",
    formatVersion: 1,
    schemaVersion: 1,
    exportedAt: "2026-10-11T10:00:00.000Z",
    analyses: [makeAnalysis()],
    settings: DEFAULT_SETTINGS,
  });

  it("invalid JSON", () => {
    const r = parseBackup("{ not json");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("invalid-json");
  });

  it("JSON that is not a backup", () => {
    for (const text of ["[]", "42", '{"hello":"world"}']) {
      const r = parseBackup(text);
      expect(r.ok, text).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("not-a-backup");
    }
  });

  it("a backup from another app", () => {
    const r = parseBackup(JSON.stringify({ ...valid(), app: "some-other-app" }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("wrong-app");
      expect(r.error.message).toContain("some-other-app");
    }
  });

  it("a future file format", () => {
    const r = parseBackup(JSON.stringify({ ...valid(), formatVersion: 2 }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("future-format");
      expect(r.error.message).toMatch(/newer/);
    }
  });

  it("a newer schemaVersion is accepted with a warning", () => {
    const r = parseBackup(JSON.stringify({ ...valid(), schemaVersion: SCHEMA_VERSION + 1 }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.warnings).toHaveLength(1);
  });

  it("reports which record is broken, by number and title", () => {
    const good = makeAnalysis();
    const badFrames = makeAnalysis({ title: "Broken one" });
    (badFrames.frames[1]!.landmarks![5] as unknown as Record<string, unknown>).x = "oops";
    const missingField = { ...makeAnalysis() } as Record<string, unknown>;
    delete missingField.setup;
    const r = parseBackup(JSON.stringify({ ...valid(), analyses: [good, badFrames, missingField] }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("invalid-records");
      expect(r.error.message).toMatch(/2 items/);
      expect(r.error.details[0]).toContain("Analysis #2");
      expect(r.error.details[0]).toContain("Broken one");
      expect(r.error.details[0]).toContain("frames[1].landmarks[5].x");
      expect(r.error.details[1]).toContain("Analysis #3");
      expect(r.error.details[1]).toContain("setup");
    }
  });

  it("rejects remote thumbnails (privacy) and invalid settings", () => {
    const r1 = parseBackup(JSON.stringify({ ...valid(), analyses: [makeAnalysis({ thumbnail: "https://tracker.example/x.png" })] }));
    expect(r1.ok).toBe(false);
    const r2 = parseBackup(JSON.stringify({ ...valid(), settings: { ...DEFAULT_SETTINGS, units: "furlongs" } }));
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error.details[0]).toContain("Settings");
  });

  it("rejects duplicate ids", () => {
    const a = makeAnalysis();
    const r = parseBackup(JSON.stringify({ ...valid(), analyses: [a, { ...a }] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("duplicate-ids");
  });

  it("accepts an older backup whose events predate the full reach-back event type", () => {
    const oldTypes = ["approach-start", "plant-foot-contact", "brace-established", "pelvis-rotation-start", "pelvis-rotation-peak", "torso-rotation-start", "arm-acceleration", "elbow-extension", "release", "follow-through"];
    const base = makeAnalysis();
    const events = oldTypes.map((type) => ({ ...base.events[0]!, type }));
    const r = parseBackup(JSON.stringify({ ...valid(), analyses: [{ ...base, events }] }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.backup.analyses[0]!.events.map((e) => e.type)).not.toContain("max-reach-back");
  });

  it("accepts a backup that includes the full reach-back event", () => {
    const base = makeAnalysis();
    const events = [...base.events, { ...base.events[0]!, type: "max-reach-back" as const, frame: 3 }];
    const r = parseBackup(JSON.stringify({ ...valid(), analyses: [{ ...base, events }] }));
    expect(r.ok).toBe(true);
  });

  it("accepts a backup without settings", () => {
    const r = parseBackup(JSON.stringify({ ...valid(), settings: null }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.backup.settings).toBeNull();
  });
});

describe("validateFrames", () => {
  it("accepts frames with and without a detected person", () => {
    expect(validateFrames(makeFrames(5, 2))).toBeNull();
  });
  it("rejects wrong landmark counts and non-numbers", () => {
    const f = makeFrames(1);
    f[0]!.landmarks!.pop();
    expect(validateFrames(f)).toMatch(/33 points/);
    expect(validateFrames([{ frameIndex: 0, timeMs: "x", landmarks: null }])).toMatch(/timeMs/);
    expect(validateFrames("nope")).toMatch(/list/);
  });
  it("is fast enough for long clips (2,000 frames)", () => {
    const frames = makeFrames(2000);
    const t0 = performance.now();
    expect(validateFrames(frames)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe("conflicts", () => {
  async function setupConflict() {
    const original = makeAnalysis({ title: "On this device", updatedAt: "2026-09-01T00:00:00.000Z" });
    await db.analyses.put(original);
    const incoming = { ...original, title: "From backup", updatedAt: "2026-09-05T00:00:00.000Z" };
    const fresh = makeAnalysis();
    const backup: Backup = { ...(await createBackup()), analyses: [incoming, fresh] };
    const plan = await planImport(parsedOrThrow(serializeBackup(backup)));
    return { original, incoming, fresh, plan };
  }

  it("detects a conflict and which copy is newer", async () => {
    const { plan } = await setupConflict();
    expect(plan.newRecords).toHaveLength(1);
    expect(plan.conflicting).toHaveLength(1);
    expect(plan.conflicting[0]!.incomingIsNewer).toBe(true);
    expect(plan.conflicting[0]!.existing.title).toBe("On this device");
  });

  it("skip keeps this device's version", async () => {
    const { original, plan } = await setupConflict();
    const r = await applyImport(plan, { conflict: "skip" });
    expect(r).toMatchObject({ added: 1, skipped: 1, replaced: 0 });
    expect((await db.analyses.get(original.id))!.title).toBe("On this device");
    expect(await db.analyses.count()).toBe(2);
  });

  it("replace overwrites, preserves the backup's updatedAt, and returns a pre-import snapshot", async () => {
    const { original, plan } = await setupConflict();
    const r = await applyImport(plan, { conflict: "replace" });
    expect(r).toMatchObject({ added: 1, replaced: 1 });
    const stored = await db.analyses.get(original.id);
    expect(stored!.title).toBe("From backup");
    expect(stored!.updatedAt).toBe("2026-09-05T00:00:00.000Z");
    expect(r.preImportBackup).not.toBeNull();
    expect(r.preImportBackup!.analyses).toHaveLength(1);
    expect(r.preImportBackup!.analyses[0]!.title).toBe("On this device");
  });

  it("keep-both adds the backup's copy under a new id", async () => {
    const { original, incoming, plan } = await setupConflict();
    const r = await applyImport(plan, { conflict: "keep-both" });
    expect(r).toMatchObject({ added: 1, keptBoth: 1 });
    expect(await db.analyses.count()).toBe(3);
    expect((await db.analyses.get(original.id))!.title).toBe("On this device");
    const copies = (await db.analyses.toArray()).filter((a) => a.title === incoming.title + KEEP_BOTH_TITLE_SUFFIX);
    expect(copies).toHaveLength(1);
    expect(copies[0]!.id).not.toBe(original.id);
  });

  it("refuses to apply an outdated preview", async () => {
    const { original, plan } = await setupConflict();
    await saveAnalysis({ ...original, title: "Edited after preview" });
    await expect(applyImport(plan, { conflict: "replace" })).rejects.toBeInstanceOf(StalePlanError);
    expect((await db.analyses.get(original.id))!.title).toBe("Edited after preview");
  });
});

describe("settings import", () => {
  it("keeps this device's lastBackupAt and heavy-model consent", () => {
    const current = { ...DEFAULT_SETTINGS, lastBackupAt: "2026-10-01T00:00:00.000Z" };
    const imported = { ...DEFAULT_SETTINGS, poseModel: "heavy" as const, heavyModelConsent: true, lastBackupAt: null, units: "kmh" as const };
    const merged = mergeImportedSettings(current, imported);
    expect(merged.lastBackupAt).toBe("2026-10-01T00:00:00.000Z");
    expect(merged.heavyModelConsent).toBe(false);
    expect(merged.poseModel).toBe("full");
    expect(merged.units).toBe("kmh");
  });

  it("does not restore settings unless asked", async () => {
    const backup: Backup = { ...(await createBackup()), settings: { ...DEFAULT_SETTINGS, units: "kmh" } };
    const r = await applyImport(await planImport(backup), { conflict: "skip" });
    expect(r.settingsRestored).toBe(false);
    expect((await getSettings()).units).toBe("mph");
  });
});

describe("deepEqual", () => {
  it("ignores key order and undefined-valued keys", () => {
    expect(deepEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(deepEqual({ a: 1, x: undefined }, { a: 1 })).toBe(true);
    expect(deepEqual({ a: 1 }, { a: 2 })).toBe(false);
    expect(deepEqual([1, 2], [1, 2, 3])).toBe(false);
    expect(deepEqual(null, {})).toBe(false);
  });
});

describe("Guided Sessions in backups", () => {
  it("are exported and re-imported; ones already here are left alone", async () => {
    const a = makeGuidedSession();
    const b = makeGuidedSession({ after: null, change: null, items: [] });
    await db.guidedSessions.bulkPut([a, b]);
    const backup = parsedOrThrow(await exportText());
    expect(backup.guidedSessions.map((g) => g.id).sort()).toEqual([a.id, b.id].sort());

    await db.guidedSessions.delete(a.id);
    const plan = await planImport(backup);
    expect(plan.newGuidedSessions.map((g) => g.id)).toEqual([a.id]);
    expect(plan.existingGuidedSessions).toBe(1);
    const r = await applyImport(plan, { conflict: "skip" });
    expect(r.guidedSessionsAdded).toBe(1);
    expect(deepEqual(await db.guidedSessions.get(a.id), a)).toBe(true);
  });

  it("keep per-view scores (side + rear sets), and older one-view sessions still import", async () => {
    const both = makeGuidedSession({
      before: {
        score: 61, throwScores: [55, 58, 61, 60, null, 66], spread: 6,
        views: { side: { score: 58, throwScores: [55, 58, 61], spread: 6 }, rear: { score: 63, throwScores: [60, null, 66], spread: 6 } },
      },
      after: { score: 70, throwScores: [64, 67, 70, 72], spread: 6, views: { side: { score: 67, throwScores: [64, 67, 70], spread: 6 }, rear: { score: 72, throwScores: [72], spread: null } } },
      viewChanges: { side: { delta: 9, clear: true }, rear: { delta: 9, clear: true } },
      focus: [{ ruleId: "short-reach-back", title: "Reach-back looked short", seenIn: 3, throws: 3, view: "side" }],
      items: [{ key: "reach-back-distance", label: "Full reach-back distance", before: 0.33, after: 1, delta: 0.67, view: "side" }],
    });
    const old = makeGuidedSession();
    await db.guidedSessions.bulkPut([both, old]);
    const backup = parsedOrThrow(await exportText());
    await db.guidedSessions.clear();
    await applyImport(await planImport(backup), { conflict: "skip" });
    expect(deepEqual(await db.guidedSessions.get(both.id), both)).toBe(true);
    expect(deepEqual(await db.guidedSessions.get(old.id), old)).toBe(true);
    // A broken per-view score is still caught.
    const env = JSON.stringify({ app: "disc-golf-companion", formatVersion: 1, schemaVersion: 5, exportedAt: "2026-10-01T10:00:00.000Z", analyses: [], guidedSessions: [{ ...both, viewChanges: { rear: { delta: "a lot", clear: true } } }] });
    expect(parseBackup(env).ok).toBe(false);
  });

  it("an older backup without Guided Sessions still imports", async () => {
    const old = { app: "disc-golf-companion", formatVersion: 1, schemaVersion: 4, exportedAt: "2026-10-01T10:00:00.000Z", analyses: [], settings: null, liveSessions: [] };
    const parsed = parsedOrThrow(JSON.stringify(old));
    expect(parsed.guidedSessions).toEqual([]);
  });

  it("rejects a damaged Guided Session and repeated ids", () => {
    const env = (guidedSessions: unknown[]) =>
      JSON.stringify({ app: "disc-golf-companion", formatVersion: 1, schemaVersion: 5, exportedAt: "2026-10-01T10:00:00.000Z", analyses: [], guidedSessions });
    const bad = parseBackup(env([{ ...makeGuidedSession(), before: { score: 140, throwScores: [], spread: null } }]));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.details[0]).toMatch(/Guided Session #1/);
    const g = makeGuidedSession();
    const dup = parseBackup(env([g, g]));
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe("duplicate-ids");
  });
});

describe("Throws in backups", () => {
  it("are exported and re-imported with identical content; ones already here are left alone", async () => {
    const a = makeThrow();
    const b = makeThrow({ source: "csv", sourceId: null, dedupeKey: "csv:t1|s20.1", style: null, styleRaw: "Roller", metrics: { spinRpm: 900 }, importInfo: null });
    await db.throws.bulkPut([a, b]);
    const backup = parsedOrThrow(await exportText());
    expect(backup.throws.map((t) => t.id).sort()).toEqual([a.id, b.id].sort());

    await db.throws.delete(a.id);
    const plan = await planImport(backup);
    expect(plan.newThrows.map((t) => t.id)).toEqual([a.id]);
    expect(plan.existingThrows).toBe(1);
    const r = await applyImport(plan, { conflict: "skip" });
    expect(r.throwsAdded).toBe(1);
    expect(deepEqual(await db.throws.get(a.id), a)).toBe(true);
    expect(deepEqual(await db.throws.get(b.id), b)).toBe(true);
  });

  it("does not double a throw imported separately on another device (same dedupe key, different id)", async () => {
    const here = makeThrow();
    await db.throws.put(here);
    const backup: Backup = { ...(await createBackup()), throws: [{ ...here, id: "other-device-id" }] };
    const plan = await planImport(parsedOrThrow(serializeBackup(backup)));
    expect(plan.newThrows).toHaveLength(0);
    expect(plan.existingThrows).toBe(1);
  });

  it("an older backup without throws still imports", async () => {
    const old = { app: "disc-golf-companion", formatVersion: 1, schemaVersion: 5, exportedAt: "2026-10-01T10:00:00.000Z", analyses: [], guidedSessions: [] };
    expect(parsedOrThrow(JSON.stringify(old)).throws).toEqual([]);
  });

  it("rejects a damaged throw and repeated ids", () => {
    const env = (throws: unknown[]) =>
      JSON.stringify({ app: "disc-golf-companion", formatVersion: 1, schemaVersion: 6, exportedAt: "2026-10-01T10:00:00.000Z", analyses: [], throws });
    const bad = parseBackup(env([{ ...makeThrow(), metrics: { speedMps: "fast" } }]));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.details[0]).toMatch(/Throw #1.*speedMps/);
    const t = makeThrow();
    const dup = parseBackup(env([t, t]));
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe("duplicate-ids");
  });
});

describe("2-week plans in backups", () => {
  it("are exported and re-imported with their ticked-off days; ones already here are left alone", async () => {
    const running = makePlan();
    running.days[0]!.completedAt = "2026-11-02T18:00:00.000Z";
    // Day 1 was run hands-free (issue #57): its summary comes along.
    running.days[0]!.summary = {
      startedAt: "2026-11-02T17:50:00.000Z",
      endedAt: "2026-11-02T18:00:00.000Z",
      drills: [
        { drillId: "reach-back-line-check", reps: 8, target: 8, status: "done" },
        { drillId: "spring-back-rhythm", reps: 0, target: 8, status: "skipped" },
      ],
    };
    const done = makePlan({ endedAt: "2026-11-20T10:00:00.000Z", retest: { sessionId: "guided-9", score: 66 } });
    await db.plans.bulkPut([running, done]);
    const backup = parsedOrThrow(await exportText());
    expect(backup.plans.map((p) => p.id).sort()).toEqual([running.id, done.id].sort());
    expect(deepEqual(backup.plans.find((p) => p.id === running.id), running)).toBe(true);

    // This device ticked off another day since: its copy wins.
    await db.plans.delete(done.id);
    await db.plans.update(running.id, { days: running.days.map((d) => (d.day === 2 ? { ...d, completedAt: "2026-11-03T18:00:00.000Z" } : d)) });
    const plan = await planImport(backup);
    expect(plan.newPlans.map((p) => p.id)).toEqual([done.id]);
    expect(plan.existingPlans).toBe(1);
    const r = await applyImport(plan, { conflict: "skip" });
    expect(r.plansAdded).toBe(1);
    expect(deepEqual(await db.plans.get(done.id), done)).toBe(true);
    expect((await db.plans.get(running.id))?.days[1]?.completedAt).toBe("2026-11-03T18:00:00.000Z");
  });

  it("an older backup without plans still imports", () => {
    const old = { app: "disc-golf-companion", formatVersion: 1, schemaVersion: 6, exportedAt: "2026-10-01T10:00:00.000Z", analyses: [], throws: [] };
    expect(parsedOrThrow(JSON.stringify(old)).plans).toEqual([]);
  });

  it("rejects a damaged plan and repeated ids", () => {
    const env = (plans: unknown[]) =>
      JSON.stringify({ app: "disc-golf-companion", formatVersion: 1, schemaVersion: 7, exportedAt: "2026-10-01T10:00:00.000Z", analyses: [], plans });
    const p = makePlan();
    const bad = parseBackup(env([{ ...p, days: [{ ...p.days[0], tempo: "very fast" }] }]));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.details[0]).toMatch(/2-week plan #1.*tempo/);
    const dup = parseBackup(env([p, p]));
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe("duplicate-ids");
  });
});

describe("Live Coach sessions in backups", () => {
  it("are exported and re-imported; ones already here are left alone", async () => {
    const a = makeLiveSession();
    const b = makeLiveSession({ freeReps: true, tempo: null, mostCommonFault: null });
    await db.liveSessions.bulkPut([a, b]);
    const backup = parsedOrThrow(await exportText());
    expect(backup.schemaVersion).toBe(SCHEMA_VERSION);
    expect(backup.formatVersion).toBe(1);
    expect(backup.liveSessions.map((l) => l.id).sort()).toEqual([a.id, b.id].sort());

    await db.liveSessions.delete(a.id);
    const plan = await planImport(backup);
    expect(plan.newLiveSessions.map((l) => l.id)).toEqual([a.id]);
    expect(plan.existingLiveSessions).toBe(1);
    const r = await applyImport(plan, { conflict: "skip" });
    expect(r.liveSessionsAdded).toBe(1);
    expect(deepEqual(await db.liveSessions.get(a.id), a)).toBe(true);
    expect(await db.liveSessions.count()).toBe(2);
  });

  it("an older backup without live sessions still imports", async () => {
    const old = { app: "disc-golf-companion", formatVersion: 1, schemaVersion: 3, exportedAt: "2026-10-01T10:00:00.000Z", analyses: [makeAnalysis()], settings: null };
    const parsed = parsedOrThrow(JSON.stringify(old));
    expect(parsed.liveSessions).toEqual([]);
    const plan = await planImport(parsed);
    expect(plan.newLiveSessions).toEqual([]);
    const r = await applyImport(plan, { conflict: "skip" });
    expect(r).toMatchObject({ added: 1, liveSessionsAdded: 0 });
  });

  it("rejects a damaged live session and repeated ids", () => {
    const env = (liveSessions: unknown[]) =>
      JSON.stringify({ app: "disc-golf-companion", formatVersion: 1, schemaVersion: 4, exportedAt: "2026-10-01T10:00:00.000Z", analyses: [], liveSessions });
    const bad = parseBackup(env([{ ...makeLiveSession(), checks: [{ id: "x", label: "X", judged: 1, passed: 1, close: 0, failed: 0, unknown: 0, passRate: 3 }] }]));
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.code).toBe("invalid-records");
      expect(bad.error.details[0]).toMatch(/Live Coach session #1/);
    }
    const s = makeLiveSession();
    const dup = parseBackup(env([s, s]));
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe("duplicate-ids");
  });
});
