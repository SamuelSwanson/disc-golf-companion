import { describe, expect, it } from "vitest";
import { detectEvents } from "../events/detect";
import { makeSyntheticThrow } from "../events/testing/syntheticThrow";
import { computeIntervals, computeMeasurements } from "../measurements/compute";
import { IDEAL_RANGES } from "../measurements/idealRanges";
import type { Measurement, Quality } from "../measurements/types";
import type { CameraView, ThrowSetup } from "../pose/types";
import { bestRangeView, compareScores, compareSets, SCORE_PARAMS, scoreThrow, sessionScore, setScore, type ScoreItem, type ViewThrow } from "./score";

const SIDE: ThrowSetup = { style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" };

function m(id: string, value: number | null, quality: Quality = "high", view: CameraView = "side"): Measurement {
  return { id, label: id, value, unit: "deg", kind: "measured-2d", quality, qualityReasons: [], methodId: id, view, frameRange: null };
}

// Side-view backhand ranges with "best" visibility (weight 1).
const ON_TARGET = [
  m("stride-length", 0.5),
  m("plant-knee-angle-at-plant", 160),
  m("torso-lean-at-plant", -5),
  m("reach-back-wrist-distance", 0.3),
];

describe("scoreThrow", () => {
  it("scores 100 when every judged value is on target", () => {
    const s = scoreThrow(ON_TARGET, SIDE);
    expect(s.items).toHaveLength(4);
    expect(s.score).toBe(100);
  });

  it("gives half points in the watch band and none outside it", () => {
    // Knee 125° is in watch (120–180) but not target (130–175); torso lean +40° is a fault.
    const s = scoreThrow([m("stride-length", 0.5), m("plant-knee-angle-at-plant", 125), m("torso-lean-at-plant", 40), m("reach-back-wrist-distance", 0.3)], SIDE);
    expect(s.items.find((i) => i.key === "plant-knee-at-plant")!.verdict).toBe("watch");
    expect(s.items.find((i) => i.key === "torso-lean-at-plant")!.verdict).toBe("fault");
    expect(s.score).toBe(Math.round((100 * (1 + 0.5 + 0 + 1)) / 4));
  });

  it("returns no score when too little was judged", () => {
    const s = scoreThrow(ON_TARGET.slice(0, SCORE_PARAMS.minItems - 1), SIDE);
    expect(s.score).toBeNull();
    expect(s.items).toHaveLength(SCORE_PARAMS.minItems - 1);
  });

  it("skips unusable measurements: missing value, insufficient quality, other view", () => {
    const s = scoreThrow([...ON_TARGET, m("elbow-angle-at-release", null), m("torso-lean-at-release", 60, "insufficient"), m("head-drift", 1, "high", "rear")], SIDE);
    expect(s.items.map((i) => i.key).sort()).toEqual(["plant-knee-at-plant", "reach-back-distance", "stride-length", "torso-lean-at-plant"]);
    expect(s.score).toBe(100);
  });

  it("counts rough-view and low-quality values for less", () => {
    // shoulder-arm-angle is "rough" from the side; a fault there costs less than a "best" fault.
    const rough = scoreThrow([...ON_TARGET, m("shoulder-arm-angle-power-pocket", 40)], SIDE);
    const best = scoreThrow([...ON_TARGET, m("torso-lean-at-release", 60)], SIDE);
    expect(rough.score!).toBeGreaterThan(best.score!);
    const low = scoreThrow([...ON_TARGET, m("torso-lean-at-release", 60, "low")], SIDE);
    expect(low.score!).toBeGreaterThan(best.score!);
  });

  it("leaves out filming-quality and other-style ranges", () => {
    const s = scoreThrow([...ON_TARGET, m("pose-detection-rate", 0.1)], SIDE);
    expect(s.items.some((i) => i.phase === "clip")).toBe(false);
    const fh = scoreThrow([...ON_TARGET, m("elbow-angle-at-release", 120)], { ...SIDE, style: "forehand" });
    // stride-length and reach-back distance are backhand-only; forehand elbow range applies instead.
    expect(fh.items.map((i) => i.key)).toContain("elbow-at-release-forehand");
    expect(fh.items.map((i) => i.key)).not.toContain("stride-length");
  });

  it("uses a window version when the single-frame value is missing", () => {
    const s = scoreThrow([m("shoulder-arm-angle-pull-median", 100, "high", "rear")], { ...SIDE, view: "rear", targetDirection: "away-from-camera" });
    expect(s.items[0]!.measurementId).toBe("shoulder-arm-angle-pull-median");
    expect(IDEAL_RANGES["shoulder-arm-angle"].measurementIds).toContain("shoulder-arm-angle-pull-median");
  });

  it("scores a synthetic side-view throw end to end", () => {
    const clip = makeSyntheticThrow({ fps: 60, durationS: 1.5 });
    const events = detectEvents(clip.frames, clip.setup, clip.fps);
    const ms = [...computeMeasurements(clip.frames, clip.setup, clip.fps, events), ...computeIntervals(events, clip.fps)];
    const s = scoreThrow(ms, clip.setup);
    expect(s.items.length).toBeGreaterThanOrEqual(SCORE_PARAMS.minItems);
    expect(s.score).not.toBeNull();
    expect(s.score!).toBeGreaterThanOrEqual(0);
    expect(s.score!).toBeLessThanOrEqual(100);
  });
});

describe("sessionScore", () => {
  it("takes the median so one odd throw doesn't swing it", () => {
    expect(sessionScore([60, 20, 64])).toEqual({ score: 60, n: 3, spread: 44 });
  });
  it("ignores throws without a score", () => {
    expect(sessionScore([null, 70, null])).toEqual({ score: 70, n: 1, spread: null });
    expect(sessionScore([null, null])).toEqual({ score: null, n: 0, spread: null });
  });
});

describe("setScore (side + rear throws)", () => {
  const item = (key: string, view: CameraView, points: number, weight = 1): ScoreItem => ({
    key, view, label: key, phase: "plant", measurementId: key, value: 0, unit: "deg", verdict: points === 1 ? "target" : points ? "watch" : "fault", points, weight,
  });
  const thr = (view: CameraView, score: number | null, items: ScoreItem[]): ViewThrow => ({ view, score: { score, items } });
  // Side sees stride and knee best and hips-fire timing only roughly; rear sees hips fire and the shoulder best.
  const side = (score: number, hips = 0) => thr("side", score, [item("stride-length", "side", 1), item("plant-knee-at-plant", "side", 1), item("plant-to-hips-fire", "side", hips, 0.5)]);
  const rear = (score: number, shoulder = 1) => thr("rear", score, [item("plant-to-hips-fire", "rear", 1), item("shoulder-arm-angle", "rear", shoulder)]);

  it("scores each view by its median and counts every range once, from the view that sees it best", () => {
    const s = setScore([side(60), side(70), side(80), rear(50), rear(55), rear(90)]);
    expect(s.views).toEqual({ side: { score: 70, n: 3, spread: 20 }, rear: { score: 55, n: 3, spread: 40 } });
    // Hips fire comes from behind (best) rather than the side (rough), where it was off target.
    expect(s.ranges.map((r) => [r.key, r.view]).sort()).toEqual([
      ["plant-knee-at-plant", "side"], ["plant-to-hips-fire", "rear"], ["shoulder-arm-angle", "rear"], ["stride-length", "side"],
    ]);
    expect(s.overall).toEqual({ score: 100, n: 6, spread: 40 });
  });

  it("takes the median of a range's points over that view's throws, weighted like one throw", () => {
    const s = setScore([side(60), side(70), side(80), rear(50, 0), rear(55, 0.5), rear(90, 1)]);
    expect(s.ranges.find((r) => r.key === "shoulder-arm-angle")).toMatchObject({ points: 0.5, weight: 1, throws: 3 });
    expect(s.overall.score).toBe(Math.round((100 * (1 + 1 + 1 + 0.5)) / 4));
  });

  it("leaves out unscored throws, so a view without any doesn't contribute", () => {
    const s = setScore([side(60), side(70), thr("rear", null, [item("shoulder-arm-angle", "rear", 0)])]);
    expect(Object.keys(s.views)).toEqual(["side"]);
    expect(s.ranges.find((r) => r.key === "plant-to-hips-fire")).toMatchObject({ view: "side", points: 0, weight: 0.5 });
    // Three ranges is too few for a score.
    expect(s.overall.score).toBeNull();
    expect(setScore([]).overall).toEqual({ score: null, n: 0, spread: null });
  });

  it("breaks a visibility tie by the number of throws, then side first", () => {
    expect(bestRangeView("hips-fire-to-pocket", [{ view: "side", n: 1 }, { view: "rear", n: 2 }])).toBe("rear");
    expect(bestRangeView("hips-fire-to-pocket", [{ view: "rear", n: 2 }, { view: "side", n: 2 }])).toBe("side");
    expect(bestRangeView("shoulder-arm-angle", [{ view: "side", n: 3 }, { view: "rear", n: 1 }])).toBe("rear");
    expect(bestRangeView("shoulder-arm-angle", [])).toBeNull();
  });
});

describe("compareSets", () => {
  const item = (key: string, view: CameraView, points: number): ScoreItem => ({
    key, view, label: key, phase: "plant", measurementId: key, value: 0, unit: "deg", verdict: points === 1 ? "target" : points ? "watch" : "fault", points, weight: 1,
  });
  const keys = { side: ["stride-length", "plant-knee-at-plant", "torso-lean-at-plant", "reach-back-distance"], rear: ["shoulder-arm-angle", "arm-torso-angle", "plant-foot-angle", "plant-to-hips-fire"] };
  const thr = (view: "side" | "rear", score: number, points: number): ViewThrow => ({ view, score: { score, items: keys[view].map((k) => item(k, view, points)) } });

  it("compares the combined scores and each view", () => {
    const c = compareSets([thr("side", 60, 0.5), thr("side", 62, 0.5), thr("rear", 40, 0), thr("rear", 42, 0)], [thr("side", 80, 1), thr("side", 82, 1), thr("rear", 41, 0), thr("rear", 43, 0)]);
    expect(c.sharedViews).toEqual(["side", "rear"]);
    expect(c.before.overall.score).toBe(25);
    expect(c.after.overall.score).toBe(50);
    expect(c.overall).toEqual({ delta: 25, clear: true });
    expect(c.views).toEqual({ side: { delta: 20, clear: true }, rear: { delta: 1, clear: false } });
  });

  it("stays like-for-like when the retest has only one of the views", () => {
    const c = compareSets([thr("side", 60, 0.5), thr("rear", 40, 0)], [thr("side", 80, 1)]);
    expect(c.sharedViews).toEqual(["side"]);
    // The rear throws are left out of the combined score before, but still have their own score.
    expect(c.before.overall).toEqual({ score: 50, n: 1, spread: null });
    expect(c.before.views.rear!.score).toBe(40);
    expect(c.overall).toEqual({ delta: 50, clear: true });
    expect(Object.keys(c.views)).toEqual(["side"]);
  });

  it("can't compare sets from different views", () => {
    const c = compareSets([thr("side", 60, 0.5)], [thr("rear", 80, 1)]);
    expect(c.overall).toBeNull();
    expect(c.views).toEqual({});
  });
});

describe("compareScores", () => {
  it("calls a big, consistent change clear", () => {
    expect(compareScores({ score: 55, n: 3, spread: 6 }, { score: 68, n: 3, spread: 4 })).toEqual({ delta: 13, clear: true });
  });
  it("calls a small change noise", () => {
    expect(compareScores({ score: 55, n: 3, spread: 6 }, { score: 60, n: 3, spread: 4 })).toEqual({ delta: 5, clear: false });
  });
  it("calls a change inside the throw-to-throw wobble noise", () => {
    // 10 points up, but the throws themselves varied by 30.
    expect(compareScores({ score: 50, n: 3, spread: 30 }, { score: 60, n: 3, spread: 10 })!.clear).toBe(false);
  });
  it("can't compare without both scores", () => {
    expect(compareScores({ score: null, n: 0, spread: null }, { score: 60, n: 3, spread: 4 })).toBeNull();
  });
});
