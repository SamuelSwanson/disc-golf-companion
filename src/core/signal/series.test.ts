import { averageAvailable, derivative, extractLandmarkSeries, fillShortGaps, movingAverage, smoothingHalfWidth, smoothSeries, speedSeries } from "./series";
import { bodyHeightScale } from "./bodyScale";
import { LM, type Landmark, type PoseFrame } from "../pose/types";

function frame(i: number, fps: number, at: (k: number) => Partial<Landmark> | null): PoseFrame {
  const landmarks: Landmark[] = [];
  for (let k = 0; k < 33; k++) {
    const p = at(k);
    landmarks.push({ x: 0.5, y: 0.5, z: 0, visibility: 0.9, presence: 1, ...(p ?? {}) });
  }
  return { frameIndex: i, timeMs: (i * 1000) / fps, landmarks };
}

describe("extractLandmarkSeries", () => {
  it("turns low-visibility and missing frames into gaps, never values", () => {
    const frames: PoseFrame[] = [
      frame(0, 30, () => ({ x: 0.1 })),
      frame(1, 30, () => ({ x: 0.2, visibility: 0.3 })),
      { frameIndex: 2, timeMs: 66.7, landmarks: null },
      frame(3, 30, () => ({ x: 0.4 })),
    ];
    const s = extractLandmarkSeries(frames, LM.nose);
    expect(s.x).toEqual([0.1, null, null, 0.4]);
    expect(s.visibility).toEqual([0.9, 0.3, null, 0.9]);
  });
});

describe("fillShortGaps", () => {
  const base = { landmark: 0, frameIndex: [0, 1, 2, 3, 4, 5, 6, 7], timeMs: [0, 1, 2, 3, 4, 5, 6, 7], visibility: [] as (number | null)[], interpolated: new Array(8).fill(false) };
  it("bridges gaps of ≤ 2 frames linearly and marks them interpolated", () => {
    const s = fillShortGaps({ ...base, x: [0, null, null, 3, 4, 5, 6, 7], y: [0, null, null, 3, 4, 5, 6, 7] });
    expect(s.x).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(s.interpolated.slice(0, 4)).toEqual([false, true, true, false]);
  });
  it("leaves longer gaps and edge gaps empty", () => {
    const s = fillShortGaps({ ...base, x: [null, 1, null, null, null, 5, 6, null], y: [null, 1, null, null, null, 5, 6, null] });
    expect(s.x).toEqual([null, 1, null, null, null, 5, 6, null]);
  });
});

describe("smoothing", () => {
  it("scales the window with fps (~40 ms)", () => {
    expect(smoothingHalfWidth(30)).toBe(1);
    expect(smoothingHalfWidth(60)).toBe(1);
    expect(smoothingHalfWidth(120)).toBe(2);
    expect(smoothingHalfWidth(240)).toBe(5);
  });
  it("preserves constant and linear signals and does not cross gaps", () => {
    expect(movingAverage([2, 2, 2, 2, 2], 2)).toEqual([2, 2, 2, 2, 2]);
    const lin = movingAverage([0, 1, 2, 3, 4, 5], 2);
    lin.forEach((v, i) => expect(v).toBeCloseTo(i));
    expect(movingAverage([0, 0, 0, null, 9, 9, 9], 1)).toEqual([0, 0, 0, null, 9, 9, 9]);
  });
});

describe("speed and derivative", () => {
  it("computes aspect-corrected speed in image-height units per second", () => {
    // x moves 0.01 (normalized width) per frame at 100 fps in a 2:1 video → 0.02 heights/frame → 2 heights/s
    const x = [0, 0.01, 0.02, 0.03], y = [0.5, 0.5, 0.5, 0.5], timeMs = [0, 10, 20, 30];
    const v = speedSeries({ x, y, timeMs }, 100, 2);
    v.forEach((s) => expect(s).toBeCloseTo(2));
  });
  it("returns null next to gaps instead of guessing", () => {
    const v = speedSeries({ x: [0, null, 0.02, 0.03], y: [0, null, 0, 0], timeMs: [0, 10, 20, 30] }, 100, 1);
    expect(v[0]).toBeNull();
    expect(v[1]).toBeNull();
    expect(v[2]).toBeCloseTo(1);
  });
  it("derivative of a ramp", () => {
    derivative([0, 10, 20, 30], [0, 100, 200, 300], 10).forEach((d) => expect(d).toBeCloseTo(100));
  });
  it("averageAvailable ignores gaps", () => {
    expect(averageAvailable([[1, null, null], [3, 4, null]])).toEqual([2, 4, null]);
  });
  it("smoothSeries keeps long gaps", () => {
    const frames = Array.from({ length: 10 }, (_, i) => frame(i, 120, () => ({ x: i / 100, visibility: i >= 3 && i <= 6 ? 0.1 : 0.9 })));
    const s = smoothSeries(extractLandmarkSeries(frames, LM.nose), 120);
    expect(s.x.slice(3, 7)).toEqual([null, null, null, null]);
  });
  it("carries depth (z) through: gaps where x is, short gaps bridged, non-finite z dropped, smoothed like x", () => {
    const frames = Array.from({ length: 8 }, (_, i) => frame(i, 30, () => ({ x: i / 10, z: i === 5 ? Number.NaN : i / 100, visibility: i === 2 ? 0.1 : 0.9 })));
    const raw = extractLandmarkSeries(frames, LM.nose);
    expect(raw.z?.[2]).toBeNull();
    expect(raw.z?.[5]).toBeNull();
    const s = smoothSeries(raw, 30);
    expect(s.z?.[2]).toBeCloseTo(0.02, 9); // bridged
    expect(s.z?.[3]).toBeCloseTo(0.03, 9); // a straight line stays straight
  });
});

describe("bodyHeightScale", () => {
  it("is the median nose-to-ankle-midpoint distance over reliable frames", () => {
    const frames = Array.from({ length: 5 }, (_, i) =>
      frame(i, 30, (k) => (k === LM.nose ? { x: 0.5, y: 0.2 } : k === LM.leftAnkle ? { x: 0.45, y: 0.9 } : k === LM.rightAnkle ? { x: 0.55, y: 0.9 } : null)),
    );
    expect(bodyHeightScale(frames, 16 / 9)?.value).toBeCloseTo(0.7);
  });
  it("returns null when too few reliable frames", () => {
    const frames = Array.from({ length: 5 }, (_, i) => frame(i, 30, (k) => (k === LM.nose ? { visibility: 0.1 } : null)));
    expect(bodyHeightScale(frames, 1)).toBeNull();
  });
});
