import { describe, expect, it } from "vitest";
import { completionLines, retestLegs } from "./results";
import type { SessionResults, SetPart, TestThrow } from "./types";

const score = (n: number | null) => ({ score: n }) as never;
const part = (n: number | null, views: SetPart["views"] = {}): SetPart => ({ score: score(n), views, focus: [] });
const change = (delta: number, clear: boolean) => ({ delta, clear }) as never;
const thrown = (view: "side" | "rear", scored: boolean) => ({ view, measured: { score: { score: scored ? 60 : null } } }) as unknown as TestThrow;

describe("completionLines", () => {
  it("says the change when it is clear", () => {
    const r: SessionResults = { before: part(50), after: part(59), change: change(9, true), viewChanges: {}, items: [] };
    const { said, shown } = completionLines(r);
    expect(said).toBe("Up 9. Check your phone.");
    expect(shown).toContain("Before, 50. After, 59.");
    expect(shown).toContain("That's up 9 points");
  });

  it("says Down for a clear drop and keeps the encouragement", () => {
    const r: SessionResults = { before: part(60), after: part(55), change: change(-5, true), viewChanges: {}, items: [] };
    expect(completionLines(r).said).toBe("Down 5. Check your phone.");
    expect(completionLines(r).shown).toContain("worse before they get better");
  });

  it("stays quiet about a change inside the normal wobble", () => {
    const r: SessionResults = { before: part(60), after: part(62), change: change(2, false), viewChanges: {}, items: [] };
    expect(completionLines(r).said).toBe("Done. Check your phone.");
    expect(completionLines(r).shown).toContain("normal throw-to-throw wobble");
  });

  it("explains when the two sets were filmed from different sides", () => {
    const r: SessionResults = { before: part(60), after: part(62), change: null, viewChanges: {}, items: [] };
    expect(completionLines(r).shown).toContain("different sides");
  });

  it("with no retest, gives the score and what to work on", () => {
    const r: SessionResults = { before: part(61), after: null, change: null, viewChanges: {}, items: [] };
    expect(completionLines(r).shown).toContain("Your score is 61");
  });

  it("with nothing scored, says so", () => {
    const r: SessionResults = { before: part(null), after: null, change: null, viewChanges: {}, items: [] };
    expect(completionLines(r).shown).toContain("couldn't score any throws");
  });
});

describe("retestLegs", () => {
  it("repeats the views that were scored, starting with the one the person stands in", () => {
    const before = [thrown("side", true), thrown("rear", true)];
    expect(retestLegs(["side", "rear"], before, "rear")).toEqual(["rear", "side"]);
    expect(retestLegs(["side", "rear"], before, "side")).toEqual(["side", "rear"]);
  });

  it("drops a view that had no scored throw", () => {
    const before = [thrown("side", true), thrown("rear", false)];
    expect(retestLegs(["side", "rear"], before, "side")).toEqual(["side"]);
  });

  it("falls back to every view when nothing was scored", () => {
    expect(retestLegs(["side", "rear"], [thrown("side", false)], "side")).toEqual(["side", "rear"]);
  });
});
