import { describe, expect, it } from "vitest";
import { detectHit, findDisc, learnDisc, type ColorFrame, type Sighting } from "./discTrack";

const W = 100, H = 60;
const RED = [220, 40, 40] as const;
const WALL = [200, 200, 190] as const;

function frame(i: number, discAt?: { x: number; y: number }, extra?: (d: Uint8Array) => void): ColorFrame {
  const data = new Uint8Array(W * H * 4);
  for (let p = 0; p < W * H; p++) data.set([...WALL, 255], p * 4);
  const paint = (cx: number, cy: number, size: number, c: readonly number[]) => {
    for (let y = Math.round(cy - size / 2); y < Math.round(cy + size / 2); y++)
      for (let x = Math.round(cx - size / 2); x < Math.round(cx + size / 2); x++) if (x >= 0 && y >= 0 && x < W && y < H) data.set([...c, 255], (y * W + x) * 4);
  };
  if (discAt) paint(discAt.x, discAt.y, 4, RED);
  extra?.(data);
  return { tMs: i * 33, w: W, h: H, data };
}

const profile = () => learnDisc(frame(0, { x: 50, y: 30 }), 0.5, 0.5, 1);

describe("learnDisc", () => {
  it("takes the colour at the tap", () => {
    expect(profile()).toEqual({ r: RED[0], g: RED[1], b: RED[2] });
  });
});

describe("findDisc", () => {
  it("finds the moving disc-coloured patch", () => {
    const at = findDisc(frame(0, { x: 20, y: 40 }), frame(1, { x: 30, y: 38 }), profile())!;
    expect(at.x).toBeCloseTo(0.3, 1);
    expect(at.y).toBeCloseTo(38 / H, 1);
  });

  it("ignores a disc-coloured thing that is not moving", () => {
    const poster = (d: Uint8Array) => { for (let y = 10; y < 14; y++) for (let x = 70; x < 74; x++) d.set([...RED, 255], (y * W + x) * 4); };
    expect(findDisc(frame(0, undefined, poster), frame(1, undefined, poster), profile())).toBeNull();
  });

  it("ignores movement of another colour", () => {
    const blue = (x: number) => (d: Uint8Array) => { for (let y = 20; y < 24; y++) for (let xx = x; xx < x + 4; xx++) d.set([30, 30, 220, 255], (y * W + xx) * 4); };
    expect(findDisc(frame(0, undefined, blue(10)), frame(1, undefined, blue(20)), profile())).toBeNull();
  });
});

const s = (tMs: number, x: number, y: number): Sighting => ({ tMs, x, y });
/** Flying 0.01 across per 33 ms (about 0.5 picture heights a second at this aspect), then maybe stopped. */
const flight = [s(0, 0.1, 0.5), s(33, 0.15, 0.48), s(66, 0.2, 0.46), s(99, 0.25, 0.44), s(132, 0.3, 0.42)];

describe("detectHit", () => {
  const o = { aspect: 16 / 9 };
  it("is not a hit while the disc is still flying", () => {
    expect(detectHit(flight, 150, o)).toBeNull();
  });

  it("calls the hit once the disc has stopped being seen moving", () => {
    const hit = detectHit(flight, 132 + 200, o)!;
    expect(hit.x).toBeCloseTo(0.3);
    expect(hit.y).toBeCloseTo(0.42);
  });

  it("calls a bounce: it turns back and the flight ends where it turned", () => {
    const bounce = [...flight, s(165, 0.25, 0.43), s(198, 0.2, 0.44)];
    const hit = detectHit(bounce, 198 + 200, o)!;
    expect(hit.x).toBeCloseTo(0.3);
  });

  it("ignores slow drift and short blips", () => {
    expect(detectHit([s(0, 0.5, 0.5), s(100, 0.501, 0.5), s(200, 0.502, 0.5), s(300, 0.503, 0.5)], 900, o)).toBeNull();
    expect(detectHit(flight.slice(0, 3), 900, o)).toBeNull();
  });

  it("only counts a hit near the target, and only once", () => {
    expect(detectHit(flight, 500, { ...o, near: { x: 0.9, y: 0.1, radius: 0.2 } })).toBeNull();
    expect(detectHit(flight, 500, { ...o, afterMs: 132 })).toBeNull();
  });
});
