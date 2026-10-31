/** Turning a finished Guided Session into its saved summary (no video, no pose frames). */
import type { SessionScore } from "../../../core/session";
import { saveGuidedSession } from "../../../data/repositories/guidedSessions";
import type { GuidedSessionRecord, GuidedThrowSet, GuidedViewSet } from "../../../data/types";
import { median } from "../../../video/fps";
import { newId } from "../../../data/backup/backup";
import type { SaveState } from "../../live-coach/lib/persistence";
import type { SessionSnapshot, SetPart, TestThrow } from "./controller";
import type { SessionView } from "./wording";

const VIEWS: readonly SessionView[] = ["side", "rear"];

function viewSet(throws: TestThrow[], score: SessionScore | undefined): GuidedViewSet {
  return { score: score?.score ?? null, throwScores: throws.map((t) => t.measured.score.score), spread: score?.spread ?? null };
}

/** The combined score, every throw in order, and each view filmed (with its own median). */
function throwSet(throws: TestThrow[], part: SetPart): GuidedThrowSet {
  const views: NonNullable<GuidedThrowSet["views"]> = {};
  for (const v of VIEWS) {
    const own = throws.filter((t) => t.view === v);
    if (own.length) views[v] = viewSet(own, part.views[v]);
  }
  return { score: part.score.score, throwScores: throws.map((t) => t.measured.score.score), spread: part.score.spread, views };
}

export function sessionRecord(s: SessionSnapshot, endedAt: string, id = newId()): GuidedSessionRecord | null {
  const r = s.results;
  if (!r) return null;
  const fps = median([...s.before, ...s.after].map((t) => t.posed.fps));
  return {
    id,
    startedAt: s.startedAt || endedAt,
    endedAt,
    view: s.before[0]?.view ?? s.legs.before[0] ?? s.view,
    style: s.style,
    handedness: s.handedness,
    playerSource: s.playerSource,
    before: throwSet(s.before, r.before),
    after: r.after ? throwSet(s.after, r.after) : null,
    change: r.change,
    viewChanges: { ...r.viewChanges },
    focus: r.before.focus.map((f) => ({ ruleId: f.ruleId, title: f.title, seenIn: f.seenIn, throws: f.throws, ...(f.view === "side" || f.view === "rear" ? { view: f.view } : {}) })),
    drills: (s.plan?.drills ?? []).map((d) => ({ id: d.id, status: d.status, reps: d.reps })),
    items: r.items.map((i) => ({ key: i.key, label: i.label, before: i.before, after: i.after, delta: i.delta, ...(i.view === "side" || i.view === "rear" ? { view: i.view } : {}) })),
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
