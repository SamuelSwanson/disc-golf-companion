import { db } from "../db";
import type { VideoAnalysisRecord } from "../types";

export async function saveAnalysis(record: VideoAnalysisRecord): Promise<void> {
  await db.analyses.put({ ...record, updatedAt: new Date().toISOString() });
}

export async function getAnalysis(id: string): Promise<VideoAnalysisRecord | undefined> {
  return db.analyses.get(id);
}

/** Newest first. */
export async function listAnalyses(): Promise<VideoAnalysisRecord[]> {
  return db.analyses.orderBy("createdAt").reverse().toArray();
}

export async function deleteAnalysis(id: string): Promise<void> {
  await db.analyses.delete(id);
}

/** Number of saved analyses (cheaper than listAnalyses().length — doesn't load pose frames). */
export async function countAnalyses(): Promise<number> {
  return db.analyses.count();
}
