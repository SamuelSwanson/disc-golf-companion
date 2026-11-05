/** Saved Guided Sessions (summaries only; see GuidedSessionRecord). */
import { db } from "../db";
import type { GuidedSessionRecord } from "../types";

export async function saveGuidedSession(record: GuidedSessionRecord): Promise<void> {
  await db.guidedSessions.put(record);
}

/** Newest first. */
export async function listGuidedSessions(limit?: number): Promise<GuidedSessionRecord[]> {
  const q = db.guidedSessions.orderBy("endedAt").reverse();
  return limit === undefined ? q.toArray() : q.limit(limit).toArray();
}

export async function getGuidedSession(id: string): Promise<GuidedSessionRecord | null> {
  return (await db.guidedSessions.get(id)) ?? null;
}
