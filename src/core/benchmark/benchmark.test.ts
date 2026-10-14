import { describe, expect, it } from "vitest";
import { accuracyTable, benchmarkThrows, formatAccuracyTable, scoreThrow, type ReferenceThrowInput, type ThrowScore } from "./index";
import type { DetectedEvent, KeyLabelEvent } from "../events/types";
import { makeSyntheticThrow } from "../events/testing/syntheticThrow";

function score(id: string, view: ThrowScore["view"], fps: number, errs: Partial<Record<KeyLabelEvent, number | null>>): ThrowScore {
  return {
    id, title: id, thrower: "Me", view, captureFps: fps,
    events: (Object.entries(errs) as [KeyLabelEvent, number | null][]).map(([type, e]) => ({
      type, labelFrame: 100, detectedFrame: e === null ? null : 100 + e, detectedStatus: e === null ? "not-detected" : "estimated", detectorVersion: "x",
      errorFrames: e, errorMs: e === null ? null : (e * 1000) / fps,
    })),
  };
}

describe("accuracy math", () => {
  const scores = [
    score("a", "side", 120, { "plant-foot-contact": 0, release: null }),
    score("b", "side", 120, { "plant-foot-contact": 2 }),
    score("c", "side", 240, { "plant-foot-contact": -1 }),
    score("d", "rear", 60, { "plant-foot-contact": 4 }),
  ];
  const rows = accuracyTable(scores);
  const row = (event: KeyLabelEvent, view: string) => rows.find((r) => r.event === event && r.view === view)!;

  it("per event and view: counts, median/worst in frames and real ms, ±1/±2 shares, bias, worst throw", () => {
    const side = row("plant-foot-contact", "side");
    expect(side).toMatchObject({ labelled: 3, detected: 3, medianAbsFrames: 1, worstAbsFrames: 2, worstThrowId: "b" });
    expect(side.medianAbsMs).toBeCloseTo(1000 / 240, 6); // |0|, |2|@120, |−1|@240 → 0, 16.7, 4.2 ms → median 4.2
    expect(side.worstAbsMs).toBeCloseTo(2000 / 120, 6);
    expect(side.within1).toBeCloseTo(2 / 3);
    expect(side.within2).toBe(1);
    expect(side.medianSignedMs).toBeCloseTo(0, 6);
    const all = row("plant-foot-contact", "all");
    expect(all).toMatchObject({ labelled: 4, detected: 4, worstThrowId: "d", worstAbsFrames: 4 });
    expect(all.worstAbsMs).toBeCloseTo(4000 / 60, 6);
  });

  it("a missed detection counts as outside ±1/±2 and is the worst throw", () => {
    expect(row("release", "all")).toMatchObject({ labelled: 1, detected: 0, within1: 0, within2: 0, medianAbsFrames: null, worstThrowId: "a" });
  });

  it("leaves out events nobody labelled and formats a text table", () => {
    expect(rows.some((r) => r.event === "power-pocket")).toBe(false);
    const text = formatAccuracyTable(rows);
    expect(text).toMatch(/Plant-foot contact\s+all views\s+4\s+4/);
    expect(text).toMatch(/Release/);
  });
});

describe("benchmark on synthetic labelled throws", () => {
  function reference(o: Parameters<typeof makeSyntheticThrow>[0], slowMo = 1): ReferenceThrowInput {
    const clip = makeSyntheticThrow(o);
    return {
      id: "t", title: "t", thrower: "Me", setup: clip.setup,
      playbackFps: clip.fps / slowMo, captureFps: clip.fps, aspect: clip.aspect,
      frames: clip.frames.map((f) => ({ ...f, timeMs: f.timeMs * slowMo })),
      labels: { "plant-foot-contact": clip.truth.plantFrame, "max-reach-back": clip.truth.reachBackFrame, "power-pocket": clip.truth.powerPocketFrame as number, release: clip.truth.releaseFrame },
    };
  }

  it("scores only confirmed labels, and slow-motion files give the same errors in real-world ms", () => {
    const normal = benchmarkThrows([reference({ pocketArm: true, fps: 240 })])[0]!;
    const slow = benchmarkThrows([reference({ pocketArm: true, fps: 240 }, 8)])[0]!; // filmed 240, plays at 30
    expect(normal.events.map((e) => e.type)).toEqual(["plant-foot-contact", "max-reach-back", "power-pocket", "release"]);
    expect(slow.events).toEqual(normal.events);
    const plant = normal.events.find((e) => e.type === "plant-foot-contact")!;
    expect(Math.abs(plant.errorFrames as number)).toBeLessThanOrEqual(1);
    expect(plant.errorMs).toBeCloseTo(((plant.errorFrames as number) * 1000) / 240, 9);
    expect(normal.events.find((e) => e.type === "release")!.errorFrames).toBeNull(); // never auto-detected
  });

  it("anchored mode gives the detectors the confirmed plant", () => {
    const ref = reference({ pocketArm: true });
    ref.labels["plant-foot-contact"] = ref.labels["plant-foot-contact"]! - 6; // a plant the detector wouldn't pick
    const blind = benchmarkThrows([ref], "blind")[0]!.events.find((e) => e.type === "max-reach-back")!;
    const anchored = benchmarkThrows([ref], "anchored")[0]!.events.find((e) => e.type === "max-reach-back")!;
    expect(anchored.detectedFrame).not.toBeNull();
    expect(blind.detectedFrame).not.toBeNull();
  });

  it("scoreThrow treats a not-detected event as missed", () => {
    const ref = reference({});
    const nd: DetectedEvent = { type: "plant-foot-contact", status: "not-detected", frame: null, timeMs: null, uncertaintyMs: 4, confidence: "low", note: "", detectorVersion: "x" };
    expect(scoreThrow(ref, [nd]).events[0]).toMatchObject({ type: "plant-foot-contact", errorFrames: null, detectedStatus: "not-detected" });
  });
});
