import { describe, expect, it } from "vitest";
import { getDrill } from "../../content/drills";
import type { LiveScript } from "../live/types";
import type { CameraView } from "../pose/types";
import type { ScoreItem } from "./score";
import type { SessionFocus } from "./findings";
import { compareItems, FALLBACK_DRILLS, pickDrillView, planDrills, tempoLadder, turnLine } from "./plan";

const focus = (ruleId: string, drillIds: string[]): SessionFocus => ({ ruleId, title: ruleId, explanation: "", seenIn: 2, throws: 3, drillIds });

describe("planDrills", () => {
  it("takes live drills for the style, alternating between focuses", () => {
    const f = [focus("short-reach-back", ["reach-back-line-check"]), focus("slow-brace", ["one-step-brace", "plant-and-freeze"])];
    expect(planDrills(f, "backhand", getDrill)).toEqual(["reach-back-line-check", "one-step-brace"]);
  });

  it("skips drills without a live script or for the other style", () => {
    const f = [focus("x", ["filming-setup", "reach-back-line-check", "forehand-elbow-lead", "plant-and-freeze"])];
    expect(planDrills(f, "backhand", getDrill)).toEqual(["reach-back-line-check", "plant-and-freeze"]);
  });

  it("falls back to an all-round drill when nothing stood out", () => {
    expect(planDrills([], "backhand", getDrill)).toEqual([FALLBACK_DRILLS.backhand]);
    expect(planDrills([], "forehand", getDrill)).toEqual([FALLBACK_DRILLS.forehand]);
  });

  it("has fallback drills that exist and have live scripts", () => {
    for (const style of ["backhand", "forehand"] as const) {
      const d = getDrill(FALLBACK_DRILLS[style]);
      expect(d?.live).toBeTruthy();
      expect(d?.styles).toContain(style);
    }
  });
});

describe("pickDrillView", () => {
  const script = { views: [{ view: "rear" }, { view: "side" }] } as unknown as LiveScript;
  it("keeps the current view when the drill has it", () => {
    expect(pickDrillView(script, "side")).toBe(1);
  });
  it("otherwise uses the drill's first view", () => {
    expect(pickDrillView(script, "front")).toBe(0);
  });
});

describe("turnLine", () => {
  it("says nothing when no turn is needed", () => {
    expect(turnLine("side", "side")).toBeNull();
  });
  it("tells the person how to turn", () => {
    expect(turnLine("side", "rear")).toEqual({ say: "Turn your back to me.", show: expect.stringMatching(/back to the phone/) });
    expect(turnLine("rear", "side")).toEqual({ say: "Turn side-on to me.", show: expect.stringMatching(/side-on/) });
    expect(turnLine("side", "front")).toEqual({ say: "Face me. Dry reps only.", show: expect.stringMatching(/face the phone/) });
  });
});

describe("tempoLadder", () => {
  it("splits sequence reps slow → medium → game", () => {
    expect(tempoLadder("sequence", 8).map((s) => [s.tempo, s.untilRep])).toEqual([["slow", 3], ["medium", 6], ["game", 8]]);
    expect(tempoLadder("sequence", 10).map((s) => s.untilRep)).toEqual([4, 7, 10]);
    expect(tempoLadder("sequence", 3).map((s) => s.untilRep)).toEqual([1, 2, 3]);
  });
  it("is one stage for other drills", () => {
    expect(tempoLadder("hold", 8)).toEqual([{ tempo: null, untilRep: 8, say: null }]);
    expect(tempoLadder("sequence", 2)).toHaveLength(1);
  });
});

describe("compareItems", () => {
  const it_ = (key: string, points: number, view: CameraView = "side"): ScoreItem => ({ key, view, label: key, phase: "plant", measurementId: key, value: 0, unit: "deg", verdict: points === 1 ? "target" : points ? "watch" : "fault", points, weight: 1 });
  it("averages each range over the throws and sorts by the biggest change", () => {
    const before = [[it_("a", 0), it_("b", 1)], [it_("a", 0.5), it_("b", 1)]];
    const after = [[it_("a", 1), it_("b", 0.5), it_("c", 1)], [it_("a", 1)]];
    expect(compareItems(before, after)).toEqual([
      { key: "a", label: "a", view: "side", before: 0.25, after: 1, delta: 0.75 },
      { key: "b", label: "b", view: "side", before: 1, after: 0.5, delta: -0.5 },
    ]);
  });

  it("compares a range seen from both views once, from the view that sees it best", () => {
    // Hips-fire timing: best from behind, rough from the side.
    const before = [[it_("plant-to-hips-fire", 1, "side")], [it_("plant-to-hips-fire", 0, "rear")]];
    const after = [[it_("plant-to-hips-fire", 0, "side")], [it_("plant-to-hips-fire", 1, "rear")]];
    expect(compareItems(before, after)).toEqual([{ key: "plant-to-hips-fire", label: "plant-to-hips-fire", view: "rear", before: 0, after: 1, delta: 1 }]);
    // Measured from behind only before the drills: compared from the side, the view both have.
    expect(compareItems(before, [[it_("plant-to-hips-fire", 1, "side")]])[0]).toMatchObject({ view: "side", delta: 0 });
  });
});
