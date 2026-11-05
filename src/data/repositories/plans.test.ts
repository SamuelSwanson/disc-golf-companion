import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../db";
import { makePlan, resetDb } from "../testing/fixtures";
import { completeDay, currentPlan, latestPlan, listPlans, startPlan } from "./plans";

beforeEach(resetDb);

describe("plans repository", () => {
  it("no plan at first", async () => {
    expect(await currentPlan()).toBeNull();
    expect(await latestPlan()).toBeNull();
  });

  it("starting a plan ends the one running", async () => {
    const first = makePlan({ createdAt: "2026-11-01T10:00:00.000Z" });
    const second = makePlan({ createdAt: "2026-11-05T10:00:00.000Z" });
    await startPlan(first);
    expect((await currentPlan())?.id).toBe(first.id);
    await startPlan(second);
    expect((await currentPlan())?.id).toBe(second.id);
    expect((await db.plans.get(first.id))?.endedAt).toBe(second.createdAt);
    expect((await listPlans()).map((p) => p.id)).toEqual([second.id, first.id]);
  });

  it("ticks days off in order; day 14 finishes the plan with the retest score", async () => {
    const p = makePlan();
    await startPlan(p);
    const after1 = await completeDay(p.id, new Date("2026-11-02T18:00:00.000Z"));
    expect(after1?.days[0]?.completedAt).toBe("2026-11-02T18:00:00.000Z");
    expect(after1?.endedAt).toBeNull();
    for (let d = 2; d <= 13; d++) await completeDay(p.id, new Date(Date.UTC(2026, 10, d + 1, 18)));
    expect(await currentPlan()).not.toBeNull();
    const done = await completeDay(p.id, new Date("2026-11-16T10:00:00.000Z"), { sessionId: "guided-7", score: 66 });
    expect(done?.days.every((d) => d.completedAt)).toBe(true);
    expect(done?.endedAt).toBe("2026-11-16T10:00:00.000Z");
    expect(done?.retest).toEqual({ sessionId: "guided-7", score: 66 });
    expect(await currentPlan()).toBeNull();
    expect((await latestPlan())?.id).toBe(p.id);
  });

  it("completeDay on an unknown plan returns null", async () => {
    expect(await completeDay("nope")).toBeNull();
  });
});
