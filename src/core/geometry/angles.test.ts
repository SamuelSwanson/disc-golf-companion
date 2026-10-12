import { jointAngleDeg, leanFromVerticalDeg, lineAngleDeg } from "./angles";

describe("jointAngleDeg", () => {
  it("returns 90° for a right angle", () => {
    expect(jointAngleDeg({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 })).toBeCloseTo(90);
  });
  it("returns 180° for a straight limb", () => {
    expect(jointAngleDeg({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 })).toBeCloseTo(180);
  });
  it("corrects for non-square frames", () => {
    // In a 16:9 frame these normalized points form a 45° angle only after aspect correction.
    const a = { x: 0.5 + 0.1 / (16 / 9), y: 0.5 }, b = { x: 0.5, y: 0.5 }, c = { x: 0.5 + 0.1 / (16 / 9), y: 0.4 };
    expect(jointAngleDeg(a, b, c, 16 / 9)).toBeCloseTo(45);
  });
  it("returns NaN for degenerate input", () => {
    expect(jointAngleDeg({ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 2 })).toBeNaN();
  });
});

describe("lineAngleDeg / leanFromVerticalDeg", () => {
  it("treats image-up as positive", () => {
    expect(lineAngleDeg({ x: 0, y: 1 }, { x: 1, y: 0 })).toBeCloseTo(45);
  });
  it("is 0 for an upright torso and signed by side", () => {
    expect(leanFromVerticalDeg({ x: 0.5, y: 0.8 }, { x: 0.5, y: 0.4 })).toBeCloseTo(0);
    expect(leanFromVerticalDeg({ x: 0.5, y: 0.8 }, { x: 0.6, y: 0.7 })).toBeCloseTo(45);
  });
});
