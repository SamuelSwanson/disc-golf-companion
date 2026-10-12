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
import { makeAnalysis } from "./testing/fixtures";
import { DEFAULT_SETTINGS } from "./types";

describe("AppDatabase", () => {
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
    expect(stored).toEqual(record);
    expect((await current.settings.get("settings"))?.units).toBe("kmh");
    // When version 2 exists, also assert the upgraded fields here, e.g.:
    // expect(stored?.tags).toEqual([]);
    current.close();
    await Dexie.delete(name);
  });
});
