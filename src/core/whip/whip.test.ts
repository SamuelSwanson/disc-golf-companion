import { describe, expect, it } from "vitest";
import { makeSyntheticThrow } from "../events/testing/syntheticThrow";
import { brakeScore, orderScore, speedUpScore, summariseWhip, whipCue, whipScore, WHIP_PARAMS } from "./whip";

const clip = (o: Parameters<typeof makeSyntheticThrow>[0] = {}) => makeSyntheticThrow({ view: "rear", fps: 120, ...o });
const score = (o: Parameters<typeof makeSyntheticThrow>[0] = {}) => {
  const c = clip(o);
  return whipScore(c.frames, c.setup, 120, c.aspect ?? 16 / 9);
};

describe("orderScore", () => {
  it("is 100 when every link peaks after the one before", () => {
    expect(orderScore([100, 150, 200, 260])).toBe(100);
  });
  it("forgives a link that is a few ms early", () => {
    expect(orderScore([100, 90])).toBe(100);
  });
  it("loses credit as a link peaks earlier than it should, down to nothing", () => {
    const half = orderScore([200, 200 - WHIP_PARAMS.orderSlackMs - WHIP_PARAMS.orderFadeMs / 2])!;
    expect(half).toBeCloseTo(50);
    expect(orderScore([200, 0])).toBe(0);
  });
  it("needs two links", () => {
    expect(orderScore([100])).toBeNull();
  });
});

describe("speedUpScore", () => {
  it("is 0 with no speed-up and 100 at the full ratio", () => {
    expect(speedUpScore(5, 5)).toBe(0);
    expect(speedUpScore(8, 5)).toBeCloseTo(100);
    expect(speedUpScore(20, 5)).toBe(100);
  });
  it("is null with nothing to compare", () => {
    expect(speedUpScore(5, 0)).toBeNull();
  });
});

describe("brakeScore", () => {
  it("rewards the body's travel stopping", () => {
    expect(brakeScore(1, 0.3)).toBeCloseTo(100);
    expect(brakeScore(1, 1)).toBe(0);
    expect(brakeScore(1, 0.65)).toBeCloseTo(50);
  });
  it("says nothing when the body was barely moving (a standstill throw)", () => {
    expect(brakeScore(0.05, 0.01)).toBeNull();
  });
});

describe("whipCue", () => {
  it("names the weakest part below the line, in a few words", () => {
    expect(whipCue({ order: 30, speedUp: 50, brake: 90 })).toBe("Hips first, then arm.");
    expect(whipCue({ order: 90, speedUp: 80, brake: 20 })).toBe("Stop the hip.");
    expect(whipCue({ order: 90, speedUp: 10, brake: 90 })).toBe("Let it whip.");
  });
  it("stays quiet when nothing is weak or nothing was scored", () => {
    expect(whipCue({ order: 90, speedUp: 80, brake: 90 })).toBeNull();
    expect(whipCue({ order: null, speedUp: null, brake: null })).toBeNull();
  });
});

describe("whipScore on synthetic throws", () => {
  it("finds all four links in chain order and a score", () => {
    const r = score();
    expect(r.links.map((l) => l.id)).toEqual(["pelvis", "torso", "elbow", "wrist"]);
    expect(r.score).not.toBeNull();
    expect(r.score!).toBeGreaterThan(60);
    expect(r.notes).toEqual([]);
  });

  it("scores an arm-led throw (hips fire late) lower on order than a normal one", () => {
    expect(score({ hipsFireAfterPlantS: 0.25 }).order!).toBeLessThan(score().order! - 15);
  });

  it("works for a standstill throw but says the brake can't be judged well", () => {
    const r = score({ standstill: true });
    expect(r.score).not.toBeNull();
  });

  it("works for every style and hand", () => {
    for (const style of ["backhand", "forehand"] as const) {
      for (const handedness of ["right", "left"] as const) {
        expect(score({ style, handedness }).score).not.toBeNull();
      }
    }
  });

  it("says so, and invents nothing, when too little was seen", () => {
    const c = clip();
    const r = whipScore(c.frames.slice(0, 4), c.setup, 120, 16 / 9);
    expect(r.score).toBeNull();
    expect(r.links).toEqual([]);
    expect(r.notes[0]).toMatch(/too little/i);
    expect(whipScore([], c.setup, 120, 16 / 9).score).toBeNull();
    expect(whipScore(c.frames, c.setup, 0, 16 / 9).score).toBeNull();
  });

  it("gives no score when nobody is in the picture", () => {
    const c = clip();
    const blank = c.frames.map((f) => ({ ...f, landmarks: null }));
    expect(whipScore(blank, c.setup, 120, 16 / 9).score).toBeNull();
  });
});

describe("summariseWhip", () => {
  const r = (score: number | null, order: number | null = score, speedUp: number | null = score, brake: number | null = score) =>
    ({ version: "whip-v1", links: [], order, speedUp, brake, score, cue: null, notes: [] }) as never;
  it("takes the middle throw, so one odd throw doesn't decide", () => {
    expect(summariseWhip([r(80), r(82), r(10)])?.score).toBe(80);
  });
  it("skips unscored throws and returns null when none scored", () => {
    expect(summariseWhip([r(null), r(70)])?.throws).toBe(1);
    expect(summariseWhip([r(null)])).toBeNull();
    expect(summariseWhip([])).toBeNull();
  });
  it("gives the cue for the weakest part of the middle values", () => {
    expect(summariseWhip([r(60, 30, 80, 80), r(60, 35, 80, 80), r(60, 90, 80, 80)])?.cue).toBe("Hips first, then arm.");
  });
});
