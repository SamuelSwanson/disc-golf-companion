import { frameCountFor, frameToSeekTime, timeToFrame } from "./frameTime";

describe("frameToSeekTime", () => {
  it("targets the middle of the frame, in seconds", () => {
    expect(frameToSeekTime(0, 30)).toBeCloseTo(1 / 60, 12);
    expect(frameToSeekTime(29, 30)).toBeCloseTo(29.5 / 30, 12);
    expect(frameToSeekTime(10, 240)).toBeCloseTo(10.5 / 240, 12);
  });
  it("clamps negative frames to 0", () => {
    expect(frameToSeekTime(-3, 60)).toBeCloseTo(0.5 / 60, 12);
  });
  it("rejects bad fps", () => {
    expect(() => frameToSeekTime(1, 0)).toThrow(RangeError);
  });
});

describe("timeToFrame", () => {
  it("is the inverse of frameToSeekTime", () => {
    for (const fps of [24, 29.97, 30, 60, 119.88, 240]) {
      for (let i = 0; i < 1000; i += 13) {
        expect(timeToFrame(frameToSeekTime(i, fps) * 1000, fps)).toBe(i);
      }
    }
  });
  it("maps frame-start times to that frame", () => {
    expect(timeToFrame(1000, 30)).toBe(30);
    expect(timeToFrame(999.9, 30)).toBe(29);
    expect(timeToFrame(0, 30)).toBe(0);
  });
});

describe("frameCountFor", () => {
  it("counts whole frames", () => {
    expect(frameCountFor(1000, 30)).toBe(30);
    expect(frameCountFor(3033.33, 30)).toBe(90);
    expect(frameCountFor(2500, 240)).toBe(600);
  });
  it("handles empty / tiny clips", () => {
    expect(frameCountFor(0, 30)).toBe(0);
    expect(frameCountFor(10, 30)).toBe(1);
  });
  it("keeps the last frame's seek time inside the clip", () => {
    const d = 2345;
    const n = frameCountFor(d, 60);
    expect(frameToSeekTime(n - 1, 60) * 1000).toBeLessThan(d);
  });
});
