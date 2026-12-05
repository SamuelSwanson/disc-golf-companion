import { describe, expect, it } from "vitest";
import { drawPatch, suggestImpact, type GreyFrame } from "./impact";

const W = 100, H = 60, BG = 100;
const blank = () => new Uint8Array(W * H).fill(BG);
const frame = (i: number, draw?: (d: Uint8Array) => void): GreyFrame => {
  const data = blank();
  draw?.(data);
  return { tMs: i * 33, data };
};

/** A 4 px disc flying from (10, 45) to (70, 25) over 8 pictures, then still. */
function flight(extra?: (i: number, d: Uint8Array) => void): GreyFrame[] {
  const out: GreyFrame[] = [];
  for (let i = 0; i < 12; i++) {
    const k = Math.min(i, 7) / 7;
    out.push(frame(i, (d) => {
      if (i <= 7) drawPatch(d, W, 10 + 60 * k, 45 - 20 * k, 4, 230);
      extra?.(i, d);
    }));
  }
  return out;
}

describe("suggestImpact", () => {
  it("finds where the disc was last seen moving", () => {
    const s = suggestImpact(flight(), W, H, W / H)!;
    expect(s).not.toBeNull();
    expect(s.x).toBeCloseTo(70 / W, 1);
    expect(s.y).toBeCloseTo(25 / H, 1);
    expect(s.trackLength).toBeGreaterThanOrEqual(3);
  });

  it("returns nothing when nothing moves", () => {
    expect(suggestImpact(Array.from({ length: 8 }, (_, i) => frame(i)), W, H, W / H)).toBeNull();
  });

  it("ignores a big change (an arm, the net swinging) and keeps the disc", () => {
    const s = suggestImpact(flight((i, d) => { if (i >= 8) for (let y = 5; y < 45; y++) for (let x = 20 + i; x < 50 + i; x++) d[y * W + x] = i % 2 ? 250 : 20; }), W, H, W / H)!;
    expect(s.x).toBeCloseTo(70 / W, 1);
  });

  it("does not call a single blink a disc", () => {
    const frames = Array.from({ length: 8 }, (_, i) => frame(i, (d) => { if (i === 3) drawPatch(d, W, 50, 30, 4, 240); }));
    expect(suggestImpact(frames, W, H, W / H)).toBeNull();
  });

  it("needs a few pictures", () => {
    expect(suggestImpact([frame(0), frame(1)], W, H, 1)).toBeNull();
  });
});
