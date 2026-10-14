import { describe, expect, it } from "vitest";
import { checkTrends } from "./trend";
import type { CheckSummary } from "./summary";

const check = (id: string, passRate: number | null): CheckSummary => ({
  id,
  label: id.toUpperCase(),
  judged: passRate === null ? 0 : 10,
  passed: passRate === null ? 0 : Math.round(passRate * 10),
  close: 0,
  failed: 0,
  unknown: passRate === null ? 4 : 0,
  passRate,
});
const session = (day: number, checks: CheckSummary[]) => ({ endedAt: `2026-10-${String(day).padStart(2, "0")}T10:00:00.000Z`, checks });

describe("checkTrends", () => {
  it("lists pass rates oldest → newest and says whether the latest is better than before", () => {
    const t = checkTrends([session(3, [check("a", 0.9), check("b", 0.4)]), session(1, [check("a", 0.5), check("b", 0.6)]), session(2, [check("a", 0.6), check("b", 0.6)])]);
    expect(t.map((x) => x.id)).toEqual(["a", "b"]);
    expect(t[0]).toMatchObject({ rates: [0.5, 0.6, 0.9], latest: 0.9, trend: "improving" });
    expect(t[1]).toMatchObject({ rates: [0.6, 0.6, 0.4], latest: 0.4, trend: "slipping" });
  });

  it("is steady for small changes, and has no trend with one judged session", () => {
    const t = checkTrends([session(1, [check("a", 0.7), check("b", null)]), session(2, [check("a", 0.75), check("b", 0.5)])]);
    expect(t.find((x) => x.id === "a")!.trend).toBe("steady");
    expect(t.find((x) => x.id === "b")).toMatchObject({ rates: [null, 0.5], latest: 0.5, trend: null });
  });

  it("only looks at the last few sessions", () => {
    const many = Array.from({ length: 8 }, (_, i) => session(i + 1, [check("a", i / 10)]));
    expect(checkTrends(many, 3)[0]!.rates).toEqual([0.5, 0.6, 0.7]);
  });

  it("handles checks that only appear in some sessions", () => {
    const t = checkTrends([session(1, [check("old", 0.5)]), session(2, [check("new", 1)])]);
    expect(t.map((x) => x.id)).toEqual(["new", "old"]);
    expect(t[1]!.rates).toEqual([0.5, null]);
    expect(checkTrends([])).toEqual([]);
  });
});
