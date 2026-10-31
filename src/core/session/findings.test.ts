import { describe, expect, it } from "vitest";
import type { CoachingResult, Observation } from "../coaching/types";
import { combineFindings, focusDrills } from "./findings";

function obs(ruleId: string, n = 0): Observation {
  return { id: `${ruleId}#${n}`, ruleId, title: `Title ${ruleId}`, explanation: `Why ${ruleId} ${n}`, confidence: "possible", evidence: [] };
}

function result(...items: [ruleId: string, drills: string[]][]): CoachingResult {
  return {
    observations: items.map(([r]) => obs(r)),
    recommendations: items.flatMap(([r, drills]) => drills.map((drillId) => ({ observationId: `${r}#0`, drillId, why: "", followUpCheck: "" }))),
    limitations: [],
  };
}

describe("combineFindings", () => {
  it("ranks what showed up in more throws first", () => {
    const f = combineFindings([result(["a", ["d1"]], ["b", ["d2"]]), result(["b", ["d2"]]), result(["b", ["d3"]], ["a", ["d1"]]), result(["c", []])], 3);
    expect(f.map((x) => [x.ruleId, x.seenIn])).toEqual([["b", 3], ["a", 2], ["c", 1]]);
    expect(f[0]!.throws).toBe(4);
    expect(f[0]!.drillIds).toEqual(["d2", "d3"]);
  });

  it("keeps the coaching engine's order on ties", () => {
    const f = combineFindings([result(["x", []], ["y", []]), result(["y", []], ["x", []])]);
    expect(f.map((x) => x.ruleId)).toEqual(["x", "y"]);
  });

  it("leaves out filming-quality observations and missing throws", () => {
    const f = combineFindings([result(["low-pose-detection", ["filming-setup"]], ["a", ["d1"]]), null]);
    expect(f.map((x) => x.ruleId)).toEqual(["a"]);
    expect(f[0]!.throws).toBe(1);
  });

  it("with two views, ranks by the share of throws from the view it was seen from most", () => {
    // "r" shows only from behind, in every rear throw; "s" in two of three side throws.
    const results = [result(["s", []]), result(["s", []]), result(["x", []]), result(["r", []]), result(["r", []]), result(["r", []])];
    const views = ["side", "side", "side", "rear", "rear", "rear"] as const;
    const f = combineFindings(results, 2, views);
    expect(f.map((x) => [x.ruleId, x.seenIn, x.throws, x.view])).toEqual([["r", 3, 3, "rear"], ["s", 2, 3, "side"]]);
    // Without the views, the same throws simply count.
    expect(combineFindings(results, 2).map((x) => [x.ruleId, x.seenIn, x.throws])).toEqual([["r", 3, 6], ["s", 2, 6]]);
  });

  it("returns at most `max`", () => {
    expect(combineFindings([result(["a", []], ["b", []], ["c", []])], 2)).toHaveLength(2);
    expect(combineFindings([])).toEqual([]);
  });
});

describe("focusDrills", () => {
  it("takes turns between focuses and drops repeats", () => {
    const f = combineFindings([result(["a", ["d1", "d2"]], ["b", ["d1", "d3"]])]);
    expect(focusDrills(f)).toEqual(["d1", "d2", "d3"]);
    expect(focusDrills(f, 2)).toEqual(["d1", "d2"]);
  });
});
