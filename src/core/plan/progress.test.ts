import { describe, expect, it } from "vitest";
import { completeNextDay, planProgress, type DayState } from "./progress";

const fresh = (): DayState[] => Array.from({ length: 14 }, (_, i) => ({ day: i + 1, completedAt: null }));
const at = (d: number, h = 10) => new Date(2026, 10, d, h);
/** Days 1..n ticked off on 1 Nov, 2 Nov, … */
const doneThrough = (n: number) => fresh().map((d) => (d.day <= n ? { ...d, completedAt: at(d.day).toISOString() } : d));

describe("planProgress", () => {
  it("a new plan starts on day 1", () => {
    expect(planProgress(fresh(), at(1))).toEqual({ day: 1, state: "todo", doneDays: 0, next: 1 });
  });

  it("a day ticked off today stays on screen until tomorrow", () => {
    expect(planProgress(doneThrough(4), at(4, 20))).toEqual({ day: 4, state: "done", doneDays: 4, next: 5 });
    expect(planProgress(doneThrough(4), at(5, 7))).toEqual({ day: 5, state: "todo", doneDays: 4, next: 5 });
  });

  it("a missed calendar day doesn't skip a plan day", () => {
    expect(planProgress(doneThrough(4), at(9))).toMatchObject({ day: 5, state: "todo" });
  });

  it("finished once day 14 is done", () => {
    expect(planProgress(doneThrough(14), at(20))).toEqual({ day: 14, state: "finished", doneDays: 14, next: null });
  });
});

describe("completeNextDay", () => {
  it("ticks off the first day not done", () => {
    const days = completeNextDay(doneThrough(2), at(3, 18));
    expect(days[2]!.completedAt).toBe(at(3, 18).toISOString());
    expect(days.filter((d) => d.completedAt)).toHaveLength(3);
  });

  it("does nothing once every day is done", () => {
    const all = doneThrough(14);
    expect(completeNextDay(all, at(30))).toEqual(all);
  });
});
