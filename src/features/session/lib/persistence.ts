/** Turning a finished Guided Session into its saved summary (no video, no pose frames). */
import { saveGuidedSession } from "../../../data/repositories/guidedSessions";
import type { GuidedSessionRecord, GuidedThrowSet } from "../../../data/types";
import { median } from "../../../video/fps";
import { newId } from "../../../data/backup/backup";
import type { SaveState } from "../../live-coach/lib/persistence";
import type { SessionSnapshot, TestThrow } from "./controller";

function throwSet(throws: TestThrow[], score: number | null, spread: number | null): GuidedThrowSet {
  return { score, throwScores: throws.map((t) => t.measured.score.score), spread };
}

export function sessionRecord(s: SessionSnapshot, endedAt: string, id = newId()): GuidedSessionRecord | null {
  const r = s.results;
  if (!r) return null;
  const fps = median([...s.before, ...s.after].map((t) => t.posed.fps));
  return {
    id,
    startedAt: s.startedAt || endedAt,
    endedAt,
    view: s.view,
    style: s.style,
    handedness: s.handedness,
    playerSource: s.playerSource,
    before: throwSet(s.before, r.before.score.score, r.before.score.spread),
    after: r.after ? throwSet(s.after, r.after.score.score, r.after.score.spread) : null,
    change: r.change,
    focus: r.before.focus.map((f) => ({ ruleId: f.ruleId, title: f.title, seenIn: f.seenIn, throws: f.throws })),
    drills: (s.plan?.drills ?? []).map((d) => ({ id: d.id, status: d.status, reps: d.reps })),
    items: r.items.map((i) => ({ ...i })),
    captureFps: Number.isFinite(fps) ? Math.round(fps) : null,
  };
}

/**
 * Saves a session with at least one measured throw (again under the same id after a correction).
 * Never throws: returns what happened.
 */
export async function saveSession(s: SessionSnapshot, id: string): Promise<SaveState> {
  if (s.before.length + s.after.length === 0) return "empty";
  const rec = sessionRecord(s, new Date().toISOString(), id);
  if (!rec) return "empty";
  try {
    await saveGuidedSession(rec);
    return "saved";
  } catch (e) {
    console.warn("[session] couldn't save the session", e);
    return "failed";
  }
}
