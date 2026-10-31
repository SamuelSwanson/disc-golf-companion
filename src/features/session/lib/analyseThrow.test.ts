// Synthetic clips only: checks the pipeline wiring, not biomechanical validity.
import { makeSyntheticThrow } from "../../../core/events/testing/syntheticThrow";
import { SCORE_PARAMS } from "../../../core/session";
import { measureThrow } from "./analyseThrow";

function measure(standstill: boolean) {
  const clip = makeSyntheticThrow({ fps: 30, standstill, pocketArm: true });
  return measureThrow({ frames: clip.frames, fps: clip.fps, detectionRate: 1 }, clip.setup, clip.aspect);
}

describe("measureThrow", () => {
  it("scores a stepping throw", () => {
    expect(measure(false).score.score).not.toBeNull();
  });

  it("scores a standstill throw too, without the plant-timed ranges", () => {
    const m = measure(true);
    expect(m.score.score).not.toBeNull();
    expect(m.score.items.length).toBeGreaterThanOrEqual(SCORE_PARAMS.minItems);
    const keys = m.score.items.map((i) => i.key);
    expect(keys).toContain("reach-back-distance");
    expect(keys).not.toContain("plant-knee-at-plant");
  });
});
