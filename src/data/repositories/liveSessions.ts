/** Saved Live Coach sessions (summaries only; see LiveSessionRecord). */
import { db } from "../db";
import type { LiveSessionRecord } from "../types";

export async function saveLiveSession(record: LiveSessionRecord): Promise<void> {
  await db.liveSessions.put(record);
}

/** Newest first. */
export async function listLiveSessions(limit?: number): Promise<LiveSessionRecord[]> {
  const q = db.liveSessions.orderBy("endedAt").reverse();
  return limit === undefined ? q.toArray() : q.limit(limit).toArray();
}

/** One drill's sessions, newest first. */
export async function listLiveSessionsForDrill(drillId: string, limit?: number): Promise<LiveSessionRecord[]> {
  const all = await db.liveSessions.where("drillId").equals(drillId).toArray();
  all.sort((a, b) => b.endedAt.localeCompare(a.endedAt));
  return limit === undefined ? all : all.slice(0, limit);
}

export async function countLiveSessions(): Promise<number> {
  return db.liveSessions.count();
}
