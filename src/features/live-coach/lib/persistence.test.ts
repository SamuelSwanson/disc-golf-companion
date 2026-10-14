import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../../data/db";
import { resetDb } from "../../../data/testing/fixtures";
import type { LiveSessionSummary } from "../../../core/live";
import { saveLiveSessionSummary } from "./persistence";

beforeEach(resetDb);

const summary = (totalReps: number): LiveSessionSummary => ({
  drillId: "pocket-elbow-up-reps",
  startedAt: "2026-10-13T10:00:00.000Z",
  endedAt: "2026-10-13T10:10:00.000Z",
  totalReps,
  views: totalReps ? [{ view: "side", reps: totalReps, target: 8 }] : [],
  checks: [],
  mostCommonFault: null,
  suggestedDrillId: null,
});

describe("saving Live Coach sessions", () => {
  it("saves the summary with the coaching mode (no tempo in free reps)", async () => {
    expect(await saveLiveSessionSummary(summary(5), { freeReps: true, tempo: "slow" })).toBe("saved");
    const [rec] = await db.liveSessions.toArray();
    expect(rec).toMatchObject({ drillId: "pocket-elbow-up-reps", totalReps: 5, freeReps: true, tempo: null });
    expect(Object.keys(rec!)).not.toContain("frames");
  });

  it("doesn't save a session with no reps", async () => {
    expect(await saveLiveSessionSummary(summary(0), { freeReps: false, tempo: "medium" })).toBe("empty");
    expect(await db.liveSessions.count()).toBe(0);
  });
});
