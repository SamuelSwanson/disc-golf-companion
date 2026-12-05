import { describe, expect, it } from "vitest";
import { cellAt, cellCenter, cellName, missWords, newGame, pickCell, playThrow, scoreHit, summarise, driftWords, zoneFromCorners, isOver } from "./index";

/** A 1 ft square 0.2 picture-heights wide at the middle of a 16:9 picture. */
const single = () => zoneFromCorners({ x: 0.5 - 0.1 / (16 / 9), y: 0.4 }, { x: 0.5 + 0.1 / (16 / 9), y: 0.6 }, { aspect: 16 / 9 })!;
/** A 3 × 3 zone of 1 ft cells, 0.1 picture-heights each. */
const grid = () => zoneFromCorners({ x: 0.5 - 0.15 / (16 / 9), y: 0.35 }, { x: 0.5 + 0.15 / (16 / 9), y: 0.65 }, { aspect: 16 / 9, cols: 3, rows: 3 })!;

describe("zoneFromCorners", () => {
  it("finds the middle and cell size from two taps", () => {
    const z = single();
    expect(z.center.x).toBeCloseTo(0.5);
    expect(z.center.y).toBeCloseTo(0.5);
    expect(z.cell).toBeCloseTo(0.2);
  });
  it("works whichever corners are tapped first", () => {
    const a = zoneFromCorners({ x: 0.6, y: 0.6 }, { x: 0.4, y: 0.4 })!;
    const b = zoneFromCorners({ x: 0.4, y: 0.4 }, { x: 0.6, y: 0.6 })!;
    expect(a).toEqual(b);
  });
  it("ignores a stray tap", () => {
    expect(zoneFromCorners({ x: 0.5, y: 0.5 }, { x: 0.501, y: 0.502 })).toBeNull();
  });
  it("splits the area into the asked cells", () => {
    const z = grid();
    expect(z.cell).toBeCloseTo(0.1);
    expect(cellCenter(z, 1, 1)).toEqual(z.center);
    expect(cellCenter(z, 0, 0).y).toBeCloseTo(0.4);
    expect(cellCenter(z, 2, 2).y).toBeCloseTo(0.6);
    expect(cellCenter(z, 0, 1).x).toBeLessThan(z.center.x);
  });
});

describe("scoreHit", () => {
  it("hits in the middle", () => {
    const h = scoreHit(single(), 0, 0, { x: 0.5, y: 0.5 });
    expect(h).toMatchObject({ hit: true });
    expect(h.distFt).toBeCloseTo(0);
  });
  it("measures feet left and high, as the thrower sees it", () => {
    const z = single();
    // Half a cell left would be 0.5 ft; this is 0.3 ft left and 0.2 ft up (smaller y is higher).
    const h = scoreHit(z, 0, 0, { x: 0.5 - (0.3 * 0.2) / (16 / 9), y: 0.5 - 0.2 * 0.2 });
    expect(h.dxFt).toBeCloseTo(-0.3);
    expect(h.dyFt).toBeCloseTo(0.2);
    expect(h.hit).toBe(true);
  });
  it("misses outside the half-cell", () => {
    const h = scoreHit(single(), 0, 0, { x: 0.5, y: 0.5 + 0.2 * 0.6 });
    expect(h.hit).toBe(false);
    expect(h.dyFt).toBeCloseTo(-0.6);
  });
  it("scores against the cell that was called", () => {
    const z = grid();
    const p = cellCenter(z, 2, 0);
    expect(scoreHit(z, 2, 0, p).hit).toBe(true);
    expect(scoreHit(z, 0, 2, p).hit).toBe(false);
  });
});

describe("cellAt", () => {
  it("maps a tap to its cell, or null outside the zone", () => {
    const z = grid();
    expect(cellAt(z, cellCenter(z, 2, 1))).toEqual({ col: 2, row: 1 });
    expect(cellAt(z, cellCenter(z, 0, 0))).toEqual({ col: 0, row: 0 });
    expect(cellAt(z, { x: 0.05, y: 0.5 })).toBeNull();
  });
});

describe("words", () => {
  it("describes a miss in inches", () => {
    expect(missWords({ hit: false, dxFt: -0.5, dyFt: 0.25, distFt: 0.56 })).toBe("6 in left, 3 in high");
    expect(missWords({ hit: true, dxFt: 0, dyFt: 0, distFt: 0 })).toBe("dead centre");
  });
  it("names cells for the voice", () => {
    expect(cellName({ cols: 1, rows: 1 }, 0, 0)).toBe("the target");
    expect(cellName({ cols: 3, rows: 3 }, 0, 0)).toBe("top left");
    expect(cellName({ cols: 3, rows: 3 }, 1, 1)).toBe("centre");
    expect(cellName({ cols: 3, rows: 3 }, 2, 2)).toBe("bottom right");
    expect(cellName({ cols: 3, rows: 3 }, 1, 0)).toBe("top centre");
    expect(cellName({ cols: 3, rows: 1 }, 2, 0)).toBe("right");
  });
});

describe("summarise and driftWords", () => {
  const h = (dxFt: number, dyFt: number, hit = true) => ({ hit, dxFt, dyFt, distFt: Math.hypot(dxFt, dyFt) });
  it("counts hits and the average miss", () => {
    const s = summarise([h(0.1, 0), h(0.3, 0.1), h(0.6, 0, false), h(0.2, -0.1)]);
    expect(s.throws).toBe(4);
    expect(s.hits).toBe(3);
    expect(s.hitRate).toBeCloseTo(0.75);
    expect(s.meanDxFt).toBeCloseTo(0.3);
  });
  it("handles no throws", () => {
    expect(summarise([])).toMatchObject({ throws: 0, hitRate: 0 });
  });
  it("reports a drift only when there are enough throws and it is big enough", () => {
    expect(driftWords(summarise([h(0.3, 0), h(0.3, 0), h(0.3, 0)]))).toBeNull();
    expect(driftWords(summarise([h(0.3, 0), h(0.4, 0), h(0.3, 0), h(0.4, 0)]))).toBe("Your throws drift right by about 4 in.");
    expect(driftWords(summarise([h(-0.3, 0), h(-0.3, 0), h(-0.3, -0.4, false), h(-0.3, -0.4, false)]))).toBe("Your throws drift left by about 4 in and low by about 2 in.");
    expect(driftWords(summarise([h(0.01, 0), h(-0.01, 0), h(0, 0.01), h(0, -0.01)]))).toBeNull();
  });
  it("a tight group has a small spread", () => {
    expect(summarise([h(0.3, 0), h(0.3, 0), h(0.3, 0)]).spreadFt).toBeCloseTo(0);
    expect(summarise([h(0.3, 0), h(-0.3, 0)]).spreadFt).toBeCloseTo(0.3);
  });
});

describe("game", () => {
  const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]!; };
  const z = { cols: 3, rows: 3 };
  it("never calls the same cell twice in a row", () => {
    for (let i = 0; i < 50; i++) {
      const last = { col: 1, row: 1 };
      const c = pickCell(z, last, Math.random);
      expect(c.col === 1 && c.row === 1).toBe(false);
    }
  });
  it("allows the only cell of a 1 × 1 zone", () => {
    expect(pickCell({ cols: 1, rows: 1 }, { col: 0, row: 0 }, () => 0.9)).toEqual({ col: 0, row: 0 });
  });
  it("scores hits, streaks and the bonus, then ends", () => {
    const r = seq(0);
    let g = newGame(z, r, 5);
    expect(g.call).not.toBeNull();
    for (const hit of [true, true, true, false, true]) g = playThrow(g, z, { hit }, r);
    // 1 + 1 + (1+1 bonus at the third in a row) + 0 + 1
    expect(g.points).toBe(5);
    expect(g.hits).toBe(4);
    expect(g.bestStreak).toBe(3);
    expect(g.streak).toBe(1);
    expect(isOver(g)).toBe(true);
    expect(g.call).toBeNull();
    // Throws after the end change nothing.
    expect(playThrow(g, z, { hit: true }, r)).toEqual(g);
  });
});
