import { coefficientOfVariation, compareSamples, iqr, mean, median, quantile, sd, summarize } from "./stats";

describe("basic statistics", () => {
  it("median / mean / sd / iqr / cv", () => {
    const v = [2, 4, 4, 4, 5, 5, 7, 9];
    expect(mean(v)).toBe(5);
    expect(median(v)).toBe(4.5);
    expect(sd(v)).toBeCloseTo(2.138, 3);
    expect(quantile(v, 0.25)).toBe(4);
    expect(quantile(v, 0.75)).toBe(5.5);
    expect(iqr(v)).toBe(1.5);
    expect(coefficientOfVariation(v)).toBeCloseTo(2.138 / 5, 3);
    expect(median([3, 1, 2])).toBe(2);
  });
  it("returns null instead of inventing values", () => {
    expect(mean([])).toBeNull();
    expect(median([])).toBeNull();
    expect(sd([1])).toBeNull();
    expect(iqr([1])).toBeNull();
    expect(coefficientOfVariation([-1, 1])).toBeNull();
  });
  it("ignores non-finite values", () => {
    expect(mean([1, NaN, 3, Infinity])).toBe(2);
  });
});

describe("summarize", () => {
  it("flags small samples (n < 5)", () => {
    expect(summarize([1, 2, 3, 4]).smallSample).toBe(true);
    const s = summarize([1, 2, 3, 4, 5]);
    expect(s.smallSample).toBe(false);
    expect(s).toMatchObject({ n: 5, median: 3, min: 1, max: 5, q1: 2, q3: 4, iqr: 2 });
  });
});

describe("compareSamples", () => {
  it("reports median difference and counts", () => {
    const c = compareSamples([100, 110, 120, 130, 140], [150, 160, 170, 180, 190]);
    expect(c.medianDifference).toBe(50);
    expect(c.nBaseline).toBe(5);
    expect(c.nFollowUp).toBe(5);
    expect(c.iqrOverlap).toBe(false);
    expect(c.warnings).toEqual([]);
  });
  it("warns about small samples and overlapping spread", () => {
    const c = compareSamples([1, 2, 3], [2, 3, 4]);
    expect(c.warnings.join(" ")).toMatch(/Too few throws/);
    expect(c.iqrOverlap).toBe(true);
    expect(c.warnings.join(" ")).toMatch(/overlap/);
  });
  it("handles an empty side", () => {
    const c = compareSamples([], [1, 2]);
    expect(c.medianDifference).toBeNull();
    expect(c.warnings[0]).toMatch(/baseline has no throws/);
  });
});
