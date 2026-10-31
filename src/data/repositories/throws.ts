/**
 * Saved throws (flight numbers such as speed and spin; see ThrowRecord).
 *
 * TODO (Guided Session link): a Guided Session stores startedAt / endedAt but no per-throw times
 * yet. To show TechDisc numbers next to a session's test throws, save each test throw's time in
 * the session record, then match each one to the throw here with the nearest `thrownAt` within a
 * few seconds, after the user confirms the clock offset between the two devices (see
 * ARCHITECTURE.md Q6 / Q7). Never link automatically without the user confirming.
 */
import { db } from "../db";
import type { ThrowRecord } from "../types";

/** Newest first. */
export async function listThrows(): Promise<ThrowRecord[]> {
  return db.throws.orderBy("thrownAt").reverse().toArray();
}

export async function countThrows(): Promise<number> {
  return db.throws.count();
}

/** The dedupe keys from `keys` that are already saved on this device. */
export async function existingDedupeKeys(keys: readonly string[]): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const found = await db.throws.where("dedupeKey").anyOf([...new Set(keys)]).toArray();
  return new Set(found.map((t) => t.dedupeKey));
}

/** Adds new throws. Throws whose dedupe key is already saved are left out (checked in the same
 * transaction, so two imports at once can't both add the same throw). Returns how many were added. */
export async function addThrows(records: readonly ThrowRecord[]): Promise<number> {
  return db.transaction("rw", db.throws, async () => {
    const already = await existingDedupeKeys(records.map((r) => r.dedupeKey));
    const seen = new Set<string>();
    const fresh = records.filter((r) => {
      if (already.has(r.dedupeKey) || seen.has(r.dedupeKey)) return false;
      seen.add(r.dedupeKey);
      return true;
    });
    if (fresh.length) await db.throws.bulkAdd(fresh);
    return fresh.length;
  });
}

export async function deleteThrow(id: string): Promise<void> {
  await db.throws.delete(id);
}

/** Deletes every throw from one import. Returns how many were deleted. */
export async function deleteImportBatch(batchId: string): Promise<number> {
  return db.throws.where("importInfo.batchId").equals(batchId).delete();
}
