import { estimateFpsFromMediaTimes, median, snapToCommonFps } from "./fps";

const seq = (fps: number, n: number) => Array.from({ length: n }, (_, i) => i / fps);

describe("median", () => {
  it("handles odd and even lengths", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNaN();
  });
});

describe("snapToCommonFps", () => {
  it("snaps near-common rates", () => {
    expect(snapToCommonFps(29.95)).toBe(29.97);
    expect(snapToCommonFps(60.4)).toBe(60);
    expect(snapToCommonFps(239)).toBe(240);
  });
  it("leaves unusual rates (rounded to 0.01)", () => {
    expect(snapToCommonFps(37.123)).toBe(37.12);
  });
});

describe("estimateFpsFromMediaTimes", () => {
  it("returns the median rate for clean sequences", () => {
    expect(estimateFpsFromMediaTimes(seq(30, 20))).toBe(30);
    expect(estimateFpsFromMediaTimes(seq(29.97, 20))).toBe(29.97);
    expect(estimateFpsFromMediaTimes(seq(60, 30))).toBe(60);
  });
  it("finds the true interval when frames are skipped (high fps on a 60 Hz display)", () => {
    const t: number[] = [];
    let f = 0;
    for (let i = 0; i < 30; i++) {
      t.push(f / 240);
      f += i % 3 === 0 ? 1 : 2;
    }
    expect(estimateFpsFromMediaTimes(t)).toBe(240);
  });
  it("ignores duplicate callbacks and small jitter", () => {
    const t = seq(30, 20).flatMap((x, i) => (i % 5 === 0 ? [x, x] : [x + (i % 2 ? 0.0003 : -0.0003)]));
    expect(estimateFpsFromMediaTimes(t)).toBe(30);
  });
  it("returns null with too few samples", () => {
    expect(estimateFpsFromMediaTimes([])).toBeNull();
    expect(estimateFpsFromMediaTimes(seq(30, 4))).toBeNull();
  });
  it("returns null for wildly irregular timing", () => {
    expect(estimateFpsFromMediaTimes([0, 0.01, 0.02, 0.0349, 0.05, 0.07, 0.08, 0.1, 0.11])).toBeNull();
  });
});
