import { describe, expect, it } from "vitest";
import { clampFrame, frameCountFor, frameToMs, frameToSeekTime, halfFrameMs, suggestFps, timeToFrame, timingPrecision } from "./frameMath";

describe("frame/time math", () => {
  it("seeks to the middle of a frame", () => {
    expect(frameToSeekTime(0, 30)).toBeCloseTo(0.5 / 30);
    expect(frameToSeekTime(10, 240)).toBeCloseTo(10.5 / 240);
    expect(frameToSeekTime(-3, 30)).toBeCloseTo(0.5 / 30);
  });

  it("round-trips frame → seek time → frame at common rates", () => {
    for (const fps of [24, 29.97, 30, 60, 120, 240]) {
      for (const f of [0, 1, 2, 59, 100, 479]) {
        expect(timeToFrame(frameToSeekTime(f, fps) * 1000, fps)).toBe(f);
      }
    }
  });

  it("maps frame start times exactly despite float error", () => {
    expect(timeToFrame(frameToMs(7, 30), 30)).toBe(7);
    expect(timeToFrame(1000, 240)).toBe(240);
    expect(timeToFrame(-5, 30)).toBe(0);
    expect(timeToFrame(Number.NaN, 30)).toBe(0);
  });

  it("counts frames and clamps", () => {
    expect(frameCountFor(2000, 30)).toBe(60);
    expect(frameCountFor(0, 30)).toBe(0);
    expect(frameCountFor(10, 30)).toBe(1);
    expect(clampFrame(-1, 60)).toBe(0);
    expect(clampFrame(80, 60)).toBe(59);
    expect(clampFrame(3.6, 60)).toBe(4);
  });

  it("half-frame uncertainty", () => {
    expect(halfFrameMs(30)).toBeCloseTo(16.667, 2);
    expect(halfFrameMs(240)).toBeCloseTo(2.083, 2);
  });

  it("applies the fps precision policy", () => {
    expect(timingPrecision(240).level).toBe("enabled");
    expect(timingPrecision(120).level).toBe("enabled");
    expect(timingPrecision(60).level).toBe("moderate");
    expect(timingPrecision(30).level).toBe("low");
    expect(timingPrecision(30).explanation).toContain("±33 ms");
  });

  it("snaps fps estimates to common values", () => {
    expect(suggestFps(29.97)).toBe(30);
    expect(suggestFps(239.6)).toBe(240);
    expect(suggestFps(50)).toBe(50);
    expect(suggestFps(null)).toBeNull();
  });
});
