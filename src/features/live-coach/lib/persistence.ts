/**
 * Saving Live Coach sessions to the history (database table `liveSessions`, version 4).
 * Only the summary is stored: drill, dates, views, reps per view, pass rate per check, the most
 * common fault and the coaching mode. No video and no pose frames.
 */
import type { LiveSessionSummary, Tempo } from "../../../core/live";
import { newId } from "../../../data/backup/backup";
import { saveLiveSession } from "../../../data/repositories/liveSessions";
import type { LiveSessionRecord } from "../../../data/types";

/** What happened to the summary: saved, not saved because no reps were counted, or saving failed. */
export type SaveState = "pending" | "saved" | "empty" | "failed";

export interface SessionMode {
  /** Coached-sequence drills only. */
  freeReps: boolean;
  /** Coached-sequence drills with step calls only; otherwise null. */
  tempo: Tempo | null;
}

export function toLiveSessionRecord(summary: LiveSessionSummary, mode: SessionMode, id: string = newId()): LiveSessionRecord {
  return { ...summary, id, freeReps: mode.freeReps, tempo: mode.freeReps ? null : mode.tempo };
}

/** Saves the session unless no reps were counted. Never throws. */
export async function saveLiveSessionSummary(summary: LiveSessionSummary, mode: SessionMode): Promise<SaveState> {
  if (summary.totalReps === 0) return "empty";
  try {
    await saveLiveSession(toLiveSessionRecord(summary, mode));
    return "saved";
  } catch (e) {
    console.warn("[live] saving the session failed", e);
    return "failed";
  }
}
