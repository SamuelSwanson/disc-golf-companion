import { describe, expect, it } from "vitest";
import { makeSyntheticThrow } from "../events/testing/syntheticThrow";
import type { Landmark, PoseFrame } from "../pose/types";
import { combineGuesses, guessThrower, type ThrowerGuess } from "./throwerGuess";

const PAIRS: [number, number][] = [
  [1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22],
  [23, 24], [25, 26], [27, 28], [29, 30], [31, 32],
];
/** The pose model labelling the whole body the wrong way round (same picture, left/right swapped). */
function swapLabels(frames: PoseFrame[]): PoseFrame[] {
  return frames.map((f) => {
    if (!f.landmarks) return f;
    const l: Landmark[] = [...f.landmarks];
    for (const [a, b] of PAIRS) [l[a], l[b]] = [l[b]!, l[a]!];
    return { ...f, landmarks: l };
  });
}

describe("guessThrower (side view)", () => {
  for (const style of ["backhand", "forehand"] as const) {
    for (const handedness of ["right", "left"] as const) {
      for (const targetDirection of ["image-right", "image-left"] as const) {
        it(`${handedness}-hand ${style}, target ${targetDirection}`, () => {
          const clip = makeSyntheticThrow({ style, handedness, targetDirection, fps: 60 });
          const g = guessThrower(clip.frames, "side", clip.aspect);
          expect(g).toMatchObject({ handedness, style, targetDirection, confidence: "high" });
        });
      }
    }
  }

  it("works at 30 fps with a little tracking noise", () => {
    const clip = makeSyntheticThrow({ style: "forehand", handedness: "right", fps: 30, noiseSd: 0.003, seed: 7 });
    expect(guessThrower(clip.frames, "side", clip.aspect)).toMatchObject({ handedness: "right", style: "forehand" });
  });

  it("keeps the style when the model swaps the whole body's left and right", () => {
    const clip = makeSyntheticThrow({ style: "backhand", handedness: "right", fps: 60 });
    const g = guessThrower(swapLabels(clip.frames), "side", clip.aspect);
    expect(g?.style).toBe("backhand");
    expect(g?.handedness).toBe("left");
  });

  it("returns null when nobody was tracked", () => {
    const clip = makeSyntheticThrow({ fps: 30, dropFrame: () => true });
    expect(guessThrower(clip.frames, "side", clip.aspect)).toBeNull();
  });
});

describe("guessThrower body size", () => {
  it("still guesses when the nose is faint (seen from behind)", () => {
    const clip = makeSyntheticThrow({ fps: 60, visibility: (_i, lm) => (lm === 0 ? 0.1 : 0.95) });
    expect(guessThrower(clip.frames, "side", clip.aspect)).toMatchObject({ handedness: "right", style: "backhand" });
  });
});

describe("guessThrower (rear view)", () => {
  it("always targets away from the camera and is never sure of the foot cue", () => {
    const clip = makeSyntheticThrow({ view: "rear", targetDirection: "away-from-camera", fps: 60 });
    const g = guessThrower(clip.frames, "rear", clip.aspect);
    expect(g?.targetDirection).toBe("away-from-camera");
    expect(g?.confidence).toBe("low");
  });
});

describe("combineGuesses", () => {
  const g = (handedness: "left" | "right", style: "backhand" | "forehand", confidence: "high" | "low" = "high"): ThrowerGuess => ({
    handedness, style, targetDirection: "image-right", confidence, doubts: confidence === "low" ? ["unclear"] : [],
  });
  it("takes the majority", () => {
    expect(combineGuesses([g("right", "backhand"), g("right", "forehand"), g("right", "backhand")])).toMatchObject({ style: "backhand", confidence: "high" });
  });
  it("is unsure without a confident majority", () => {
    expect(combineGuesses([g("right", "backhand"), g("left", "forehand")])?.confidence).toBe("low");
    expect(combineGuesses([g("right", "backhand", "low"), g("right", "backhand", "low")])?.confidence).toBe("low");
  });
  it("counts unsure guesses (all of them, from behind) as half a vote", () => {
    const side = [g("right", "backhand"), g("right", "backhand"), g("right", "backhand")];
    const rear = [g("right", "forehand", "low"), g("right", "forehand", "low"), g("right", "forehand", "low")];
    expect(combineGuesses([...side, ...rear])).toMatchObject({ style: "backhand", confidence: "high" });
    // One clear throw against two unsure ones is a tie: unsure.
    expect(combineGuesses([g("right", "backhand"), g("right", "forehand", "low"), g("right", "forehand", "low")])?.confidence).toBe("low");
  });
  it("handles no guesses", () => {
    expect(combineGuesses([null])).toBeNull();
  });
});
