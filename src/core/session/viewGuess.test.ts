import { describe, expect, it } from "vitest";
import { makeSyntheticThrow } from "../events/testing/syntheticThrow";
import { makeStance, makeStanceFrames, type StanceOptions } from "./testing/syntheticStance";
import { combineViewGuesses, guessView, guessViewFromThrow, ViewTracker, VIEW_GUESS_PARAMS, type ViewGuess } from "./viewGuess";

const ASPECT = 16 / 9;
const guess = (o: StanceOptions) => guessView(makeStanceFrames({ noiseSd: 0.002, ...o }), o.aspect ?? ASPECT);

describe("guessView: side (target across the picture, head in profile toward it)", () => {
  it("backhand at address, chest to the phone, target image-right", () => {
    expect(guess({ bodyDeg: 0, headDeg: 90 })).toMatchObject({ view: "side", confidence: "high" });
  });
  it("backhand at address, back to the phone, target image-left", () => {
    expect(guess({ bodyDeg: 180, headDeg: -90 })).toMatchObject({ view: "side", confidence: "high" });
  });
  it("forehand, body nearly edge-on, facing the target", () => {
    expect(guess({ bodyDeg: 75, headDeg: 85 })).toMatchObject({ view: "side", confidence: "high" });
  });
  it("the head turned most of the way is still side-on", () => {
    expect(guess({ bodyDeg: 0, headDeg: 65 })).toMatchObject({ view: "side", confidence: "high" });
  });
  it("on a portrait phone too", () => {
    expect(guess({ bodyDeg: 0, headDeg: 90, aspect: 9 / 16 })).toMatchObject({ view: "side", confidence: "high" });
  });
});

describe("guessView: rear (phone behind, looking away at the target)", () => {
  it("backhand at address: side-on body, back of the head to the phone", () => {
    expect(guess({ bodyDeg: 90, headDeg: 180 })).toMatchObject({ view: "rear", confidence: "high" });
    expect(guess({ bodyDeg: -90, headDeg: 175 })).toMatchObject({ view: "rear", confidence: "high" });
  });
  it("forehand: back square to the phone", () => {
    expect(guess({ bodyDeg: 170, headDeg: 180 })).toMatchObject({ view: "rear", confidence: "high" });
  });
  it("without the model's depth, the hidden face is enough", () => {
    expect(guess({ bodyDeg: 90, headDeg: 180, depth: false })).toMatchObject({ view: "rear", confidence: "high" });
  });
});

describe("guessView: front (facing the phone)", () => {
  it("standing square to the phone, face to it", () => {
    expect(guess({ bodyDeg: 0, headDeg: 0 })).toMatchObject({ view: "front", confidence: "high" });
    expect(guess({ bodyDeg: 10, headDeg: -10 })).toMatchObject({ view: "front", confidence: "high" });
  });
  it("standing side-on but looking at the phone is not sure", () => {
    const g = guess({ bodyDeg: 90, headDeg: 0 });
    expect(g?.confidence).toBe("low");
    expect(g?.doubts.join(" ")).toMatch(/looking at the phone/);
  });
});

describe("guessView: unclear cases", () => {
  it("a head turned only part-way is not sure", () => {
    expect(guess({ bodyDeg: 0, headDeg: 40 })?.confidence).toBe("low");
  });
  it("a back mistaken for a front (labels swapped, face 'seen') is not sure", () => {
    const g = guess({ bodyDeg: 180, headDeg: 180, swapLabels: true, faceVisibility: 0.9 });
    expect(g?.confidence).toBe("low");
  });
  it("labels swapped from behind, but the face hidden and the depth right: still not confident", () => {
    expect(guess({ bodyDeg: 180, headDeg: 180, swapLabels: true })).toMatchObject({ view: "rear", confidence: "low" });
  });
  it("a half-seen face and no other clue can't tell front from back", () => {
    expect(guess({ bodyDeg: 90, headDeg: 180, faceVisibility: 0.65, depth: false })?.confidence).toBe("low");
  });
  it("moving between side-on and back-to-the-phone is not sure", () => {
    const frames = [...makeStanceFrames({ bodyDeg: 0, headDeg: 90 }, 15), ...makeStanceFrames({ bodyDeg: 90, headDeg: 180 }, 15)];
    const g = guessView(frames, ASPECT);
    expect(g?.confidence).toBe("low");
    expect(g?.doubts.join(" ")).toMatch(/moved around/);
  });
  it("needs enough frames with the person in them", () => {
    expect(guessView([], ASPECT)).toBeNull();
    expect(guessView(makeStanceFrames({ bodyDeg: 0, headDeg: 90 }, 5), ASPECT)).toBeNull();
    const mostlyEmpty = [...makeStanceFrames({ bodyDeg: 0, headDeg: 90 }, 10), ...Array.from({ length: 20 }, () => null)];
    expect(guessView(mostlyEmpty, ASPECT)).toBeNull();
  });
  it("needs the head in the picture", () => {
    const frames = makeStanceFrames({ bodyDeg: 0, headDeg: 90 }).map((l) => l.map((p, i) => (i <= 10 ? { ...p, y: -0.05 } : p)));
    expect(guessView(frames, ASPECT)).toBeNull();
  });
  it("needs the torso clearly seen", () => {
    const frames = makeStanceFrames({ bodyDeg: 0, headDeg: 90 }).map((l) => l.map((p, i) => (i === 23 || i === 24 ? { ...p, visibility: 0.1 } : p)));
    expect(guessView(frames, ASPECT)).toBeNull();
  });
});

describe("guessViewFromThrow", () => {
  for (const handedness of ["right", "left"] as const) {
    for (const targetDirection of ["image-right", "image-left"] as const) {
      it(`side clip, ${handedness} hand, target ${targetDirection}`, () => {
        const clip = makeSyntheticThrow({ style: "backhand", handedness, targetDirection, fps: 60 });
        expect(guessViewFromThrow(clip.frames, clip.aspect)).toMatchObject({ view: "side", confidence: "high" });
      });
    }
  }
  it("null when nobody was tracked", () => {
    const clip = makeSyntheticThrow({ fps: 30, dropFrame: () => true });
    expect(guessViewFromThrow(clip.frames, clip.aspect)).toBeNull();
  });
});

describe("combineViewGuesses", () => {
  const g = (view: ViewGuess["view"], confidence: "high" | "low" = "high"): ViewGuess => ({ view, confidence, doubts: confidence === "low" ? ["unclear"] : [] });
  it("takes a confident majority", () => {
    expect(combineViewGuesses([g("rear"), g("side", "low"), g("rear")])).toMatchObject({ view: "rear", confidence: "high" });
  });
  it("can ask for more than one confident throw", () => {
    expect(combineViewGuesses([g("rear")], 2)?.confidence).toBe("low");
    expect(combineViewGuesses([g("rear"), g("rear")], 2)?.confidence).toBe("high");
  });
  it("is unsure without a majority, or without a confident throw", () => {
    expect(combineViewGuesses([g("rear"), g("side")])?.confidence).toBe("low");
    expect(combineViewGuesses([g("rear", "low"), g("rear", "low")])?.confidence).toBe("low");
    expect(combineViewGuesses([null])).toBeNull();
  });
});

describe("ViewTracker", () => {
  const P = VIEW_GUESS_PARAMS;
  it("reports a view once it has held steady, and drops it when the person turns", () => {
    const tr = new ViewTracker(ASPECT);
    let t = 0;
    const feed = (o: StanceOptions, ms: number) => {
      let last = tr.step(makeStance(o), t);
      for (const end = t + ms; t < end; ) last = tr.step(makeStance(o, t), (t += 33));
      return last;
    };
    expect(feed({ bodyDeg: 0, headDeg: 90 }, P.windowMs).steady).toBeNull();
    expect(feed({ bodyDeg: 0, headDeg: 90 }, P.steadyMs + 100).steady).toBe("side");
    // Turning round: unsure while the window holds both, then the new view after it holds.
    expect(feed({ bodyDeg: 90, headDeg: 180 }, 400).steady).toBeNull();
    expect(feed({ bodyDeg: 90, headDeg: 180 }, P.windowMs + P.steadyMs).steady).toBe("rear");
    tr.reset();
    expect(tr.step(makeStance({ bodyDeg: 90, headDeg: 180 }), t + 33)).toEqual({ guess: null, steady: null });
  });
});
