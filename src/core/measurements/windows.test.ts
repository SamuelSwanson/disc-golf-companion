// Pure window maths (windows.ts). Software correctness only.
import { describe, expect, it } from "vitest";
import { bestLag, braceWindowBounds, eventSlackFrames, groupMedian, latePullBounds, longestRun, quantile, rollingMedian3, WINDOW_PARAMS, windowStats } from "./windows";

describe("quantile (type 7)", () => {
  it("interpolates between sorted values like a spreadsheet", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([10, 20, 30, 40, 50], 0.1)).toBeCloseTo(14, 10);
    expect(quantile([7], 0.9)).toBe(7);
    expect(quantile([], 0.5)).toBeNaN();
  });
});

describe("windowStats", () => {
  const v = [null, 1, 2, null, 4, 5, 100];
  it("skips gaps, counts usable frames and gives robust percentiles", () => {
    const s = windowStats(v, 0, 5)!;
    expect(s.total).toBe(6);
    expect(s.usable).toBe(4);
    expect(s.median).toBe(3);
    expect(s.min).toBe(1);
    expect(s.max).toBe(5);
    expect(s.p10).toBeCloseTo(1.3, 10);
  });
  it("share of usable frames inside a band", () => {
    expect(windowStats(v, 0, 6, (x) => x >= 4)!.share).toBeCloseTo(3 / 5, 10);
  });
  it("clips to the series and returns null for an empty range", () => {
    expect(windowStats(v, -5, 2)!.total).toBe(3);
    expect(windowStats(v, 5, 2)).toBeNull();
  });
  it("never invents values: a window of gaps has 0 usable frames", () => {
    const s = windowStats([null, null], 0, 1)!;
    expect(s.usable).toBe(0);
    expect(s.median).toBeNaN();
  });
});

describe("rollingMedian3", () => {
  it("removes a one-frame spike, needs 2 of 3 usable frames and never fills a gap", () => {
    expect(rollingMedian3([1, 1, 9, 1, 1])).toEqual([1, 1, 1, 1, 1]);
    expect(rollingMedian3([1, null, null, 4])).toEqual([null, null, null, null]);
    expect(rollingMedian3([2, 4, null])).toEqual([3, 3, null]);
    expect(rollingMedian3([1, null, 3])).toEqual([null, null, null]);
  });
});

describe("groupMedian and longestRun", () => {
  it("groupMedian respects the minimum usable count", () => {
    expect(groupMedian([1, null, 3], 0, 2, 2)).toBe(2);
    expect(groupMedian([1, null, null], 0, 2, 2)).toBeNull();
  });
  it("longestRun counts consecutive frames; gaps break runs", () => {
    const v = [-1, -1, null, -1, -1, -1, 2, -1];
    expect(longestRun(v, 0, 7, (x) => x < 0)).toBe(3);
    expect(longestRun(v, 0, 1, (x) => x < 0)).toBe(2);
  });
});

describe("bestLag", () => {
  const bump = (n: number, c: number, w: number) => Array.from({ length: n }, (_, i) => Math.exp(-(((i - c) / w) ** 2)));
  it("finds a whole-frame delay between two bumps (+ = second after first)", () => {
    const a = bump(80, 30, 5), b = bump(80, 36, 5);
    const r = bestLag(a, b, 0, 79, 15)!;
    expect(r.lag).toBeCloseTo(6, 1);
    expect(r.correlation).toBeGreaterThan(0.99);
    expect(bestLag(b, a, 0, 79, 15)!.lag).toBeCloseTo(-6, 1);
  });
  it("refines to a fraction of a frame", () => {
    const r = bestLag(bump(80, 30, 6), bump(80, 33.5, 6), 0, 79, 15)!;
    expect(Math.abs(r.lag - 3.5)).toBeLessThan(0.15);
  });
  it("does not depend on where the window starts (±2 frames)", () => {
    const a = bump(100, 45, 5), b = bump(100, 51, 5);
    const lags = [-2, -1, 0, 1, 2].map((d) => bestLag(a, b, 20 + d, 80 + d, 15)!.lag);
    for (const l of lags) expect(Math.abs(l - lags[2]!)).toBeLessThan(0.05);
  });
  it("tolerates gaps and refuses when too little is usable", () => {
    const a: (number | null)[] = bump(80, 30, 5), b: (number | null)[] = bump(80, 36, 5);
    a[29] = null; b[37] = null;
    expect(bestLag(a, b, 0, 79, 15)!.lag).toBeCloseTo(6, 0);
    expect(bestLag(new Array(80).fill(null), b, 0, 79, 15)).toBeNull();
  });
});

describe("window anchoring", () => {
  it("event slack is max(2 frames, 20 ms)", () => {
    expect(eventSlackFrames(30)).toBe(2);
    expect(eventSlackFrames(120)).toBe(2);
    expect(eventSlackFrames(240)).toBe(5);
  });
  it("late pull starts halfway: an error of k frames at one end moves the start by about k/2", () => {
    expect(latePullBounds(100, 120)).toEqual({ from: 110, to: 120 });
    expect(latePullBounds(102, 120).from - 110).toBe(1);
    expect(WINDOW_PARAMS.latePullStartFraction).toBe(0.5);
  });
  it("brace window starts after the slack and keeps the compared groups apart", () => {
    expect(braceWindowBounds(100, 400, 120)).toEqual({ from: 102, to: 118, group: 3 });
    expect(braceWindowBounds(100, 400, 30)).toEqual({ from: 102, to: 105, group: 2 });
    expect(braceWindowBounds(100, 103, 120)).toBeNull(); // clip ends right after plant
  });
});
