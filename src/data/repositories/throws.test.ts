import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../db";
import { makeThrow, resetDb } from "../testing/fixtures";
import { addThrows, deleteImportBatch, deleteThrow, existingDedupeKeys, listThrows } from "./throws";

beforeEach(resetDb);

describe("throws repository", () => {
  it("adds only throws whose dedupe key isn't saved yet (also within one call)", async () => {
    const a = makeThrow();
    expect(await addThrows([a])).toBe(1);
    const again = { ...a, id: "new-id" };
    const b = makeThrow();
    const bTwice = { ...b, id: "b-copy" };
    expect(await addThrows([again, b, bTwice])).toBe(1);
    expect((await listThrows()).map((t) => t.id).sort()).toEqual([a.id, b.id].sort());
    expect(await existingDedupeKeys([a.dedupeKey, "techdisc:nope"])).toEqual(new Set([a.dedupeKey]));
    expect(await existingDedupeKeys([])).toEqual(new Set());
  });

  it("lists newest first, deletes one throw or a whole import", async () => {
    const info = (batchId: string) => ({ batchId, fileName: "x.csv", importedAt: "2026-10-30T00:00:00.000Z", line: 2, format: "techdisc" as const });
    const old = makeThrow({ thrownAt: "2026-10-01T09:00:00.000Z", importInfo: info("b1") });
    const mid = makeThrow({ thrownAt: "2026-10-02T09:00:00.000Z", importInfo: info("b1") });
    const latest = makeThrow({ thrownAt: "2026-10-03T09:00:00.000Z", importInfo: info("b2") });
    await db.throws.bulkPut([mid, latest, old]);
    expect((await listThrows()).map((t) => t.id)).toEqual([latest.id, mid.id, old.id]);
    expect(await deleteImportBatch("b1")).toBe(2);
    expect((await listThrows()).map((t) => t.id)).toEqual([latest.id]);
    await deleteThrow(latest.id);
    expect(await db.throws.count()).toBe(0);
  });
});
