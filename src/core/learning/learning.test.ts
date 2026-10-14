import { describe, expect, it } from "vitest";
import { benchmarkGuesser, benchmarkThrows, type ReferenceThrowInput } from "../benchmark";
import { makeSyntheticThrow } from "../events/testing/syntheticThrow";
import { KEY_LABEL_EVENTS } from "../events/types";
import { currentDetectorsGuesser, describeTrainingSet, summarizeTrainingSet, type EventGuesser } from "./index";

const clip = makeSyntheticThrow({ fps: 120, pocketArm: true });
const input = { frames: clip.frames, setup: clip.setup, playbackFps: 120, captureFps: 120, aspect: clip.aspect };

describe("currentDetectorsGuesser", () => {
  it("returns one guess per key moment, in the owner's order, with confidence 0–1", () => {
    const g = currentDetectorsGuesser.guess(input);
    expect(g.map((x) => x.type)).toEqual([...KEY_LABEL_EVENTS]);
    for (const x of g) {
      expect(x.confidence).toBeGreaterThanOrEqual(0);
      expect(x.confidence).toBeLessThanOrEqual(1);
      if (x.frame === null) expect(x.confidence).toBe(0);
    }
    const plant = g.find((x) => x.type === "plant-foot-contact")!;
    expect(Math.abs((plant.frame as number) - clip.truth.plantFrame)).toBeLessThanOrEqual(2);
  });

  it("release is only a hint near the fastest hand movement; follow-through comes after the release", () => {
    const g = currentDetectorsGuesser.guess(input);
    const rel = g.find((x) => x.type === "release")!;
    expect(rel.kind).toBe("hint");
    const ft = currentDetectorsGuesser.guess({ ...input, known: { release: clip.truth.releaseFrame } }).find((x) => x.type === "follow-through")!;
    expect(ft.frame).toBe(clip.truth.releaseFrame + Math.round(120 * 0.15));
  });

  it("works on a trimmed section that doesn't start at frame 0", () => {
    const section = clip.frames.filter((f) => f.frameIndex >= 60);
    const g = currentDetectorsGuesser.guess({ ...input, frames: section });
    const plant = g.find((x) => x.type === "plant-foot-contact")!;
    expect(Math.abs((plant.frame as number) - clip.truth.plantFrame)).toBeLessThanOrEqual(2);
    for (const x of g) if (x.frame !== null) expect(x.frame).toBeGreaterThanOrEqual(60);
  });

  it("no pose data → no guesses, never invented", () => {
    for (const x of currentDetectorsGuesser.guess({ ...input, frames: [] })) expect(x.frame).toBeNull();
  });
});

describe("benchmarkGuesser — the plug-in point for a future matcher/model", () => {
  const ref: ReferenceThrowInput = {
    id: "t1", title: "T", thrower: "Me", setup: clip.setup, playbackFps: 120, captureFps: 120, aspect: clip.aspect, frames: clip.frames,
    labels: { "plant-foot-contact": clip.truth.plantFrame, "max-reach-back": clip.truth.reachBackFrame, release: clip.truth.releaseFrame },
  };

  it("scores the current detectors exactly like benchmarkThrows (release hint counts as missed)", () => {
    const a = benchmarkGuesser(currentDetectorsGuesser, [ref])[0]!;
    const b = benchmarkThrows([ref])[0]!;
    expect(a.events.map((e) => [e.type, e.errorFrames])).toEqual(b.events.map((e) => [e.type, e.errorFrames]));
  });

  it("scores any guesser implementing the interface", () => {
    const perfect: EventGuesser = {
      id: "oracle",
      description: "test",
      guess: () => KEY_LABEL_EVENTS.map((type) => ({ type, frame: ref.labels[type] ?? null, confidence: 1, kind: "estimate" as const, note: "" })),
    };
    const s = benchmarkGuesser(perfect, [ref])[0]!;
    expect(s.events.every((e) => e.errorFrames === 0)).toBe(true);
    expect(s.events[0]!.detectorVersion).toBe("oracle");
  });
});

describe("training set summary", () => {
  it("counts throws per view in plain words", () => {
    const s = summarizeTrainingSet([...Array(15).fill({ view: "side" }), ...Array(8).fill({ view: "rear" })]);
    expect(s).toEqual({ total: 23, byView: { side: 15, rear: 8 } });
    expect(describeTrainingSet(s)).toBe("23 throws — side view 15, rear 8");
    expect(describeTrainingSet(summarizeTrainingSet([]))).toBe("0 throws");
  });
});
