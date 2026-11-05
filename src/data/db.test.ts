/**
 * Database schema / migration tests.
 *
 * HOW TO ADD A MIGRATION (example for version 2 — see also docs/DEVELOPMENT.md):
 *
 * 1. In db.ts, leave `this.version(1)...` exactly as it is and add BELOW it:
 *
 *      this.version(2)
 *        .stores({ analyses: "id, createdAt, updatedAt, isSample, setup.view" }) // only changed tables
 *        .upgrade(async (tx) => {
 *          // Example: give every existing analysis a new field with a sensible default.
 *          await tx.table("analyses").toCollection().modify((a) => {
 *            a.tags ??= [];
 *          });
 *        });
 *
 * 2. Set `SCHEMA_VERSION = 2` in db.ts, and make the new field OPTIONAL in types.ts (old backups
 *    won't have it).
 *
 * 3. Add a test here like the one below: create a database with ONLY the old version-1 schema
 *    (a plain Dexie instance), write old-style data, close it, then open it with AppDatabase and
 *    check the data was upgraded correctly and nothing was lost.
 */
import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { AppDatabase, SCHEMA_VERSION } from "./db";
import { makeAnalysis, makeGuidedSession, makeLiveSession, makePlan, makeThrow } from "./testing/fixtures";
import { DEFAULT_SETTINGS } from "./types";

describe("AppDatabase", () => {
  it("version 2 keeps an existing captureFps (e.g. a slow-motion clip) when upgrading", async () => {
    const name = "migration-keeps-capture";
    const record = { ...makeAnalysis({ fps: 30 }), captureFps: 240 };
    const v1 = new Dexie(name);
    v1.version(1).stores({ analyses: "id, createdAt, updatedAt, isSample", settings: "id" });
    await v1.open();
    await v1.table("analyses").put(record);
    v1.close();
    const current = new AppDatabase(name);
    await current.open();
    expect((await current.analyses.get(record.id))?.captureFps).toBe(240);
    current.close();
    await Dexie.delete(name);
  });

  it("version 4 adds an empty liveSessions table and keeps everything from version 3", async () => {
    const name = "migration-v3-to-v4";
    const record = { ...makeAnalysis({ title: "Before live history" }), captureFps: 60 };
    const v3 = new Dexie(name);
    v3.version(1).stores({ analyses: "id, createdAt, updatedAt, isSample", settings: "id" });
    v3.version(2).stores({ analyses: "id, createdAt, updatedAt, isSample" });
    v3.version(3).stores({ trainingItems: "id, createdAt, updatedAt, view", appState: "id" });
    await v3.open();
    await v3.table("analyses").put(record);
    await v3.table("appState").put({ id: "datasets-folder", value: "kept" });
    v3.close();

    const current = new AppDatabase(name);
    await current.open();
    expect(current.verno).toBe(SCHEMA_VERSION);
    expect(await current.analyses.get(record.id)).toEqual(record);
    expect(await current.appState.get("datasets-folder")).toEqual({ id: "datasets-folder", value: "kept" });
    expect(await current.liveSessions.count()).toBe(0);
    // The new table works and is indexed by end time and drill.
    const a = makeLiveSession({ drillId: "drill-a", endedAt: "2026-10-01T10:00:00.000Z" });
    const b = makeLiveSession({ drillId: "drill-b", endedAt: "2026-10-02T10:00:00.000Z" });
    await current.liveSessions.bulkPut([a, b]);
    expect((await current.liveSessions.orderBy("endedAt").reverse().first())?.id).toBe(b.id);
    expect(await current.liveSessions.where("drillId").equals("drill-a").count()).toBe(1);
    current.close();
    await Dexie.delete(name);
  });

  it("version 6 adds an empty throws table and keeps the Guided Sessions from version 5", async () => {
    const name = "migration-v5-to-v6";
    const session = makeGuidedSession();
    const v5 = new Dexie(name);
    v5.version(1).stores({ analyses: "id, createdAt, updatedAt, isSample", settings: "id" });
    v5.version(2).stores({ analyses: "id, createdAt, updatedAt, isSample" });
    v5.version(3).stores({ trainingItems: "id, createdAt, updatedAt, view", appState: "id" });
    v5.version(4).stores({ liveSessions: "id, endedAt, drillId" });
    v5.version(5).stores({ guidedSessions: "id, endedAt" });
    await v5.open();
    await v5.table("guidedSessions").put(session);
    v5.close();

    const current = new AppDatabase(name);
    await current.open();
    expect(current.verno).toBe(SCHEMA_VERSION);
    expect(await current.guidedSessions.get(session.id)).toEqual(session);
    expect(await current.throws.count()).toBe(0);
    // The new table is indexed by time, dedupe key and import batch.
    const a = makeThrow({ thrownAt: "2026-10-01T10:00:00.000Z" });
    const b = makeThrow({ thrownAt: "2026-10-02T10:00:00.000Z", importInfo: null });
    await current.throws.bulkPut([a, b]);
    expect((await current.throws.orderBy("thrownAt").reverse().first())?.id).toBe(b.id);
    expect(await current.throws.where("dedupeKey").equals(a.dedupeKey).count()).toBe(1);
    expect(await current.throws.where("importInfo.batchId").equals("batch-1").count()).toBe(1);
    current.close();
    await Dexie.delete(name);
  });

  it("version 7 adds an empty plans table and keeps the throws from version 6", async () => {
    const name = "migration-v6-to-v7";
    const t = makeThrow();
    const v6 = new Dexie(name);
    v6.version(1).stores({ analyses: "id, createdAt, updatedAt, isSample", settings: "id" });
    v6.version(2).stores({ analyses: "id, createdAt, updatedAt, isSample" });
    v6.version(3).stores({ trainingItems: "id, createdAt, updatedAt, view", appState: "id" });
    v6.version(4).stores({ liveSessions: "id, endedAt, drillId" });
    v6.version(5).stores({ guidedSessions: "id, endedAt" });
    v6.version(6).stores({ throws: "id, thrownAt, dedupeKey, importInfo.batchId" });
    await v6.open();
    await v6.table("throws").put(t);
    v6.close();

    const current = new AppDatabase(name);
    await current.open();
    expect(current.verno).toBe(SCHEMA_VERSION);
    expect(await current.throws.get(t.id)).toEqual(t);
    expect(await current.plans.count()).toBe(0);
    // The new table is indexed by creation time.
    const a = makePlan({ createdAt: "2026-11-01T10:00:00.000Z" });
    const b = makePlan({ createdAt: "2026-11-03T10:00:00.000Z" });
    await current.plans.bulkPut([a, b]);
    expect((await current.plans.orderBy("createdAt").last())?.id).toBe(b.id);
    current.close();
    await Dexie.delete(name);
  });

  it("SCHEMA_VERSION matches the latest Dexie version", async () => {
    const d = new AppDatabase("schema-version-check");
    await d.open();
    expect(d.verno).toBe(SCHEMA_VERSION);
    d.close();
    await Dexie.delete("schema-version-check");
  });

  it("opens a database created with the version-1 schema and keeps the data intact", async () => {
    const name = "migration-from-v1";
    const record = makeAnalysis({ title: "Old throw" });

    // Simulate a user who installed the app when the schema was version 1.
    const v1 = new Dexie(name);
    v1.version(1).stores({ analyses: "id, createdAt, updatedAt, isSample", settings: "id" });
    await v1.open();
    await v1.table("analyses").put(record);
    await v1.table("settings").put({ ...DEFAULT_SETTINGS, units: "kmh" });
    v1.close();

    // Open with the current app schema (runs any upgrade() functions).
    const current = new AppDatabase(name);
    await current.open();
    expect(current.verno).toBe(SCHEMA_VERSION);
    const stored = await current.analyses.get(record.id);
    // Version 2 adds captureFps (= the old confirmed fps, so timings don't change); nothing else changes.
    expect(stored).toEqual({ ...record, captureFps: record.fps });
    expect(stored?.reference).toBeUndefined();
    expect((await current.settings.get("settings"))?.units).toBe("kmh");
    current.close();
    await Dexie.delete(name);
  });
});
