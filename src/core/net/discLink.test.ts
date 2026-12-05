import { describe, expect, it } from "vitest";
import { discInsights, MIN_PAIRS, pairByTime, type Pairing } from "./discLink";

const hit = (dxFt: number, dyFt = 0) => ({ hit: Math.abs(dxFt) <= 0.5 && Math.abs(dyFt) <= 0.5, dxFt, dyFt, distFt: Math.hypot(dxFt, dyFt) });

describe("pairByTime", () => {
  it("pairs each net throw with the nearest disc throw, once", () => {
    const hits = [{ atMs: 1000, hit: hit(0) }, { atMs: 6000, hit: hit(0.2) }];
    const discs = [{ atMs: 5000, numbers: { speedMps: 20 } }, { atMs: 900, numbers: { speedMps: 25 } }];
    const p = pairByTime(hits, discs);
    expect(p.map((x) => x.numbers.speedMps)).toEqual([25, 20]);
  });
  it("does not pair across a long gap, and does not reuse a disc throw", () => {
    const hits = [{ atMs: 1000, hit: hit(0) }, { atMs: 1500, hit: hit(0) }];
    expect(pairByTime(hits, [{ atMs: 1200, numbers: {} }])).toHaveLength(1);
    expect(pairByTime([{ atMs: 0, hit: hit(0) }], [{ atMs: 120_000, numbers: {} }])).toHaveLength(0);
  });
});

describe("discInsights", () => {
  const pairs = (rows: [number, number][]): Pairing[] => rows.map(([hyzer, dx]) => ({ hit: hit(dx), numbers: { hyzerDeg: hyzer } }));

  it("says nothing for a handful of throws", () => {
    expect(discInsights(pairs([[5, 0.1], [10, 0.3]]))).toEqual([]);
    expect(MIN_PAIRS).toBeGreaterThan(2);
  });

  it("finds that more hyzer went right", () => {
    const ins = discInsights(pairs([[2, -0.3], [4, -0.1], [6, 0.0], [8, 0.2], [10, 0.35], [12, 0.5]]));
    expect(ins).toHaveLength(1);
    expect(ins[0]).toMatchObject({ metric: "hyzerDeg", axis: "sideways" });
    expect(ins[0]!.correlation).toBeGreaterThan(0.9);
    expect(ins[0]!.text).toContain("hyzer angle");
    expect(ins[0]!.text).toContain("went right");
  });

  it("finds the other direction too", () => {
    const ins = discInsights(pairs([[2, 0.4], [4, 0.2], [6, 0.1], [8, -0.1], [10, -0.3], [12, -0.4]]));
    expect(ins[0]!.text).toContain("went left");
  });

  it("ignores a number that doesn't line up with the misses", () => {
    expect(discInsights(pairs([[2, 0.1], [4, -0.1], [6, 0.1], [8, -0.1], [10, 0.1], [12, -0.1]]))).toEqual([]);
  });

  it("skips numbers the source didn't give", () => {
    const rows: Pairing[] = [1, 2, 3, 4, 5, 6].map((i) => ({ hit: hit(i * 0.1), numbers: {} }));
    expect(discInsights(rows)).toEqual([]);
  });
});
