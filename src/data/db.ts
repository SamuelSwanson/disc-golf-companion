import Dexie, { type EntityTable } from "dexie";
import type { GuidedSessionRecord, LiveSessionRecord, PlanRecord, SettingsRecord, ThrowRecord, VideoAnalysisRecord } from "./types";
import type { AppStateRecord, TrainingItemRecord } from "./training/types";

/**
 * Local database (IndexedDB via Dexie).
 *
 * MIGRATIONS: never edit an existing `.version(n)` block once released. To change the schema,
 * add `.version(n + 1).stores({...}).upgrade(tx => ...)` below and add a test in db.test.ts.
 */
export class AppDatabase extends Dexie {
  analyses!: EntityTable<VideoAnalysisRecord, "id">;
  settings!: EntityTable<SettingsRecord, "id">;
  /** Training mode's labelled throws (skeleton + labels only). Separate from analyses/history. */
  trainingItems!: EntityTable<TrainingItemRecord, "id">;
  /** Small device-local values, e.g. the "datasets" folder the owner picked. */
  appState!: EntityTable<AppStateRecord, "id">;
  /** Finished Live Coach sessions (summary only: no video, no pose frames). */
  liveSessions!: EntityTable<LiveSessionRecord, "id">;
  /** Finished Guided Sessions (summary only: no video, no pose frames). */
  guidedSessions!: EntityTable<GuidedSessionRecord, "id">;
  /** Throw flight numbers (speed, spin, angles), e.g. imported from a TechDisc CSV export. */
  throws!: EntityTable<ThrowRecord, "id">;
  /** 2-week plans written after a throw test, with each day's tick-off. */
  plans!: EntityTable<PlanRecord, "id">;

  constructor(name = "disc-golf-companion") {
    super(name);
    this.version(1).stores({
      analyses: "id, createdAt, updatedAt, isSample",
      settings: "id",
    });
    // Version 2: "filmed at" (capture) frame rate stored separately from the file's playback fps.
    // Existing analyses were timed with their confirmed fps, so captureFps = fps keeps every number
    // the same. Reference-labelling info (`reference`) is optional and needs no migration.
    this.version(2)
      .stores({ analyses: "id, createdAt, updatedAt, isSample" })
      .upgrade(async (tx) => {
        await tx
          .table("analyses")
          .toCollection()
          .modify((a: { fps?: number; captureFps?: number }) => {
            if (a.captureFps === undefined && typeof a.fps === "number") a.captureFps = a.fps;
          });
      });
    // Version 3: Training mode. Two NEW tables; existing tables are unchanged, so no upgrade
    // function is needed. trainingItems are kept apart from analyses so labelling clips for the
    // training set never adds anything to the owner's history.
    this.version(3).stores({ trainingItems: "id, createdAt, updatedAt, view", appState: "id" });
    // Version 4: Live Coach session history. One NEW table; existing tables are unchanged, so no
    // upgrade function is needed. Indexed by end time (recent sessions) and drill (per-drill trend).
    this.version(4).stores({ liveSessions: "id, endedAt, drillId" });
    // Version 5: Guided Session history. One NEW table; existing tables are unchanged, so no
    // upgrade function is needed. Indexed by end time (recent sessions).
    this.version(5).stores({ guidedSessions: "id, endedAt" });
    // Version 6: throw metrics (TechDisc / CSV import). One NEW table; existing tables are
    // unchanged, so no upgrade function is needed. Indexed by throw time (lists, date filters),
    // dedupe key (skip throws already imported) and import batch (delete one import).
    this.version(6).stores({ throws: "id, thrownAt, dedupeKey, importInfo.batchId" });
    // Version 7: 2-week plans. One NEW table; existing tables are unchanged, so no upgrade
    // function is needed. Indexed by creation time (the newest plan is the one running).
    this.version(7).stores({ plans: "id, createdAt" });
  }
}

export const SCHEMA_VERSION = 7;

export const db = new AppDatabase();
