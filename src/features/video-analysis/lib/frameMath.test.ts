import { describe, expect, it } from "vitest";
import { clampFrame, frameCountFor, frameToMs, frameToSeekTime, halfFrameMs, presentedTimeToFrame, suggestFps, timeToFrame, timingPrecision } from "./frameMath";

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

describe("presented time → frame (start offsets)", () => {
  // The picture shown after seeking to frame f is the last one with PTS <= (f + 0.5) / fps.
  const shownPts = (f: number, fps: number, offsetMs: number) => {
    const k = Math.floor(((f + 0.5) / fps) * 1000 * (fps / 1000) - (offsetMs * fps) / 1000 + 1e-9);
    return offsetMs + (Math.max(0, k) * 1000) / fps;
  };

  it("matches the mid-frame seek formula for any first-frame offset", () => {
    for (const fps of [30, 60, 120, 240]) {
      for (const offsetFrac of [0, 0.2, 0.5, 0.7, 0.95]) {
        const offsetMs = (offsetFrac * 1000) / fps;
        for (const f of [1, 2, 10, 59, 200]) {
          const pts = shownPts(f, fps, offsetMs);
          expect(presentedTimeToFrame(pts, fps)).toBe(f);
        }
      }
    }
  });

  it("is what the old floor mapping got wrong with a > half-frame offset", () => {
    // 60 fps, first frame at 12 ms (0.72 frame): frame 10's seek (175 ms) shows PTS 162 ms.
    const pts = 12 + (9 * 1000) / 60;
    expect(presentedTimeToFrame(pts, 60)).toBe(10);
    expect(timeToFrame(pts, 60)).toBe(9);
  });

  it("handles zero offset, negatives and bad input", () => {
    expect(presentedTimeToFrame(0, 60)).toBe(0);
    expect(presentedTimeToFrame((5 * 1000) / 60, 60)).toBe(5);
    expect(presentedTimeToFrame(-20, 60)).toBe(0);
    expect(presentedTimeToFrame(Number.NaN, 60)).toBe(0);
    expect(presentedTimeToFrame(100, 0)).toBe(0);
  });
});
