// SOFTWARE-CORRECTNESS tests on synthetic throws only — not biomechanical validation.
import { detectEventsRealTime, detectEventsWithOptions } from "./detect";
import { pickPowerPocketEvent } from "./powerPocket";
import type { DetectedEvent, ThrowEventType } from "./types";
import { makeSyntheticThrow, type SyntheticOptions } from "./testing/syntheticThrow";
import { sideLandmarks } from "../pose/sides";

function run(o: SyntheticOptions = {}, manualEvents: DetectedEvent[] = []) {
  const clip = makeSyntheticThrow(o);
  const events = detectEventsWithOptions(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect, manualEvents });
  const get = (t: ThrowEventType) => events.find((e) => e.type === t) as DetectedEvent;
  return { clip, events, get };
}

const manual = (type: ThrowEventType, frame: number, fps = 120): DetectedEvent => ({
  type, status: "manual", frame, timeMs: (frame * 1000) / fps, uncertaintyMs: 500 / fps, confidence: "high", note: "manual", detectorVersion: "manual",
});

describe("power pocket (power-pocket-chest-v1)", () => {
  it.each([
    ["backhand", "right", "image-right", 120],
    ["backhand", "left", "image-left", 120],
    ["forehand", "right", "image-right", 120],
    ["backhand", "right", "image-right", 240],
    ["backhand", "right", "image-right", 60],
  ] as const)("%s %s-handed (%s, %i fps): estimated within ±1 frame of the pocket, after full reach-back and before elbow extension", (style, handedness, targetDirection, fps) => {
    const { clip, get } = run({ pocketArm: true, style, handedness, targetDirection, fps });
    const pp = get("power-pocket");
    expect(pp.status).toBe("estimated");
    expect(pp.detectorVersion).toBe("power-pocket-chest-v1");
    expect(pp.confidence).toBe("moderate");
    expect(Math.abs((pp.frame as number) - (clip.truth.powerPocketFrame as number))).toBeLessThanOrEqual(1);
    expect(pp.frame as number).toBeGreaterThan(get("max-reach-back").frame as number);
    expect(pp.frame as number).toBeLessThan(get("elbow-extension").frame as number);
    expect(pp.frame as number).toBeLessThan(clip.truth.releaseFrame);
    expect(pp.uncertaintyMs).toBeGreaterThanOrEqual(Math.max(2000 / fps, 25) - 1e-9);
    expect(pp.note).toMatch(/elbow still ahead/);
  });

  it("is honest on the plain windmill cartoon (elbow never clearly leading mid-pull): low confidence, says why", () => {
    const { get } = run();
    const pp = get("power-pocket");
    expect(pp.status).toBe("estimated");
    expect(pp.confidence).toBe("low");
    expect(pp.note).toMatch(/edge of the search window/);
  });

  it("uses hand-marked full reach-back and elbow extension as the window", () => {
    const { clip } = run({ pocketArm: true });
    const P = clip.truth.powerPocketFrame as number;
    // A window ending before the true pocket can't contain it: the result sits at the window end, low confidence.
    const early = run({ pocketArm: true }, [manual("elbow-extension", P - 4)]).get("power-pocket");
    expect(early.frame as number).toBeLessThanOrEqual(P - 4);
    expect(early.confidence).toBe("low");
    // A hand-marked full reach-back after the pocket moves the whole search later.
    const late = run({ pocketArm: true }, [manual("max-reach-back", P + 2)]).get("power-pocket");
    expect(late.frame === null || (late.frame as number) > P + 2).toBe(true);
  });

  it("is not estimated without plant and reach-back", () => {
    const plant = sideLandmarks("right");
    const pp = run({ pocketArm: true, visibility: (_i, k) => (k === plant.ankle || k === plant.heel ? 0.1 : 0.95) }).get("power-pocket");
    expect(pp.status).toBe("not-detected");
    expect(pp.frame).toBeNull();
    expect(pp.note).toMatch(/reach-back/);
  });

  it("is ordered between arm acceleration and elbow extension in the event list", () => {
    const { events } = run({ pocketArm: true });
    const types = events.map((e) => e.type);
    expect(types.indexOf("power-pocket")).toBe(types.indexOf("arm-acceleration") + 1);
    expect(types.indexOf("elbow-extension")).toBe(types.indexOf("power-pocket") + 1);
  });

  it("slow-motion: a 240 fps clip saved at 30 fps gives the same frames, and real-world times", () => {
    const clip = makeSyntheticThrow({ pocketArm: true, fps: 240 });
    const direct = detectEventsWithOptions(clip.frames, clip.setup, 240, { aspect: clip.aspect });
    // The same frames as a phone would store them: 8× slower file clock, file plays at 30 fps.
    const slowFile = clip.frames.map((f) => ({ ...f, timeMs: f.timeMs * 8 }));
    const viaFile = detectEventsRealTime(slowFile, clip.setup, 30, 240, { aspect: clip.aspect });
    for (const e of direct) {
      const v = viaFile.find((x) => x.type === e.type)!;
      expect(v.frame).toBe(e.frame);
      expect(v.status).toBe(e.status);
      expect(v.confidence).toBe(e.confidence);
      if (e.timeMs !== null) expect(v.timeMs).toBeCloseTo(e.timeMs, 6);
      expect(v.uncertaintyMs).toBeCloseTo(e.uncertaintyMs, 6);
    }
    // Treating the file as if it were filmed at 30 fps would be wrong: lower confidence and 8× times.
    const naive = detectEventsWithOptions(slowFile, clip.setup, 30, { aspect: clip.aspect }).find((e) => e.type === "plant-foot-contact")!;
    const real = viaFile.find((e) => e.type === "plant-foot-contact")!;
    if (naive.timeMs !== null && real.timeMs !== null) expect(naive.timeMs).toBeGreaterThan(real.timeMs * 4);
  });
});

describe("pickPowerPocketEvent", () => {
  const ev = (type: ThrowEventType, frame: number | null, status: DetectedEvent["status"] = "estimated"): DetectedEvent => ({
    type, status: frame === null ? "not-detected" : status, frame, timeMs: frame, uncertaintyMs: 5, confidence: "moderate", note: "", detectorVersion: status === "manual" ? "manual" : "x",
  });
  it("prefers a hand-marked pocket, then a hand-marked arm acceleration, then the estimates", () => {
    expect(pickPowerPocketEvent([ev("arm-acceleration", 10, "manual"), ev("power-pocket", 12, "manual")])?.event.type).toBe("power-pocket");
    expect(pickPowerPocketEvent([ev("arm-acceleration", 10, "manual"), ev("power-pocket", 12)])).toMatchObject({ event: { type: "arm-acceleration" }, fallback: "arm-acceleration" });
    expect(pickPowerPocketEvent([ev("arm-acceleration", 10), ev("power-pocket", 12)])?.event.type).toBe("power-pocket");
    expect(pickPowerPocketEvent([ev("arm-acceleration", 10), ev("power-pocket", null)])?.fallback).toBe("arm-acceleration");
    expect(pickPowerPocketEvent([ev("elbow-extension", 14)])?.fallback).toBe("elbow-extension");
    expect(pickPowerPocketEvent([ev("power-pocket", null)])).toBeNull();
  });
});
