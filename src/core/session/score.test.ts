import { describe, expect, it } from "vitest";
import { detectEvents } from "../events/detect";
import { makeSyntheticThrow } from "../events/testing/syntheticThrow";
import { computeIntervals, computeMeasurements } from "../measurements/compute";
import { IDEAL_RANGES } from "../measurements/idealRanges";
import type { Measurement, Quality } from "../measurements/types";
import type { CameraView, ThrowSetup } from "../pose/types";
import { compareScores, SCORE_PARAMS, scoreThrow, sessionScore } from "./score";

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
