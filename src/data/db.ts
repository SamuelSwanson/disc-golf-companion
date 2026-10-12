import Dexie, { type EntityTable } from "dexie";
import type { SettingsRecord, VideoAnalysisRecord } from "./types";

/**
 * Local database (IndexedDB via Dexie).
 *
 * MIGRATIONS: never edit an existing `.version(n)` block once released. To change the schema,
 * add `.version(n + 1).stores({...}).upgrade(tx => ...)` below and add a test in db.test.ts.
 */
export class AppDatabase extends Dexie {
  analyses!: EntityTable<VideoAnalysisRecord, "id">;
  settings!: EntityTable<SettingsRecord, "id">;

  constructor(name = "disc-golf-companion") {
    super(name);
    this.version(1).stores({
      analyses: "id, createdAt, updatedAt, isSample",
      settings: "id",
    });
  }
}

export const SCHEMA_VERSION = 1;

export const db = new AppDatabase();
