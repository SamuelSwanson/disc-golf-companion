// Angles at the key positions (issue #61). SOFTWARE CORRECTNESS on synthetic throws only — the
// generator draws known hip/shoulder turns, elbow and knee angles; nothing here checks biomechanics.
import { describe, expect, it } from "vitest";
import { detectEventsWithOptions } from "../events/detect";
import { makeSyntheticThrow, type SyntheticOptions } from "../events/testing/syntheticThrow";
import type { DetectedEvent, ThrowEventType } from "../events/types";
import { leanFromVerticalDeg } from "../geometry/angles";
import { setupLandmarks } from "../pose/sides";
import { LM } from "../pose/types";
import { proposedItems, scoreThrow } from "../session/score";
import type { MeasurementId } from "./catalog";
import { computeMeasurementsWithOptions } from "./compute";
import { IDEAL_RANGES, type IdealRange } from "./idealRanges";
import { KEY_ANGLE_PARAMS, seriesAround } from "./keyAngles";
import type { Measurement } from "./types";

const NEW_IDS: MeasurementId[] = [
  "elbow-angle-at-reach-back",
  "shoulder-turn-at-reach-back",
  "hip-turn-at-reach-back",
  "hip-shoulder-separation-at-plant",
  "plant-knee-angle-at-finish",
  "hips-over-plant-foot-at-finish",
];

function manual(type: ThrowEventType, frame: number, fps: number): DetectedEvent {
  return { type, status: "manual", frame, timeMs: (frame * 1000) / fps, uncertaintyMs: 1000 / fps / 2, confidence: "high", note: "", detectorVersion: "manual" };
}

function run(o: SyntheticOptions, events: (c: ReturnType<typeof makeSyntheticThrow>) => DetectedEvent[]) {
  const clip = makeSyntheticThrow({ fps: 120, ...o });
  const ms = computeMeasurementsWithOptions(clip.frames, clip.setup, clip.fps, events(clip), { aspect: clip.aspect });
  const get = (id: MeasurementId) => ms.find((m) => m.id === id);
  return { clip, ms, get };
}

/** Plant and release marked by hand (as in Video Analysis). */
const plantRelease = (c: ReturnType<typeof makeSyntheticThrow>) => [manual("plant-foot-contact", c.truth.plantFrame, c.fps), manual("release", c.truth.releaseFrame, c.fps)];
/** The app's own automatic events (as in a guided session: release never marked). */
const auto = (c: ReturnType<typeof makeSyntheticThrow>) => detectEventsWithOptions(c.frames, c.setup, c.fps, { aspect: c.aspect });

describe("seriesAround", () => {
  it("is the median of the frame and its neighbours, and needs two of them", () => {
    expect(seriesAround([1, 5, 3, 9], 1)).toBe(3);
    expect(seriesAround([null, 5, null], 1)).toBeNull();
    expect(seriesAround([4, 6], 0)).toBe(5);
  });
});

describe("turns at full reach-back and plant (rear view)", () => {
  for (const [style, handedness] of [["backhand", "right"], ["backhand", "left"], ["forehand", "right"]] as const)
    it(`${style} ${handedness}-handed: a marked full reach-back reads the drawn hip and shoulder turn there`, () => {
      const { clip, get } = run({ view: "rear", style, handedness, targetDirection: "away-from-camera" }, (c) => [...plantRelease(c), manual("max-reach-back", c.truth.reachBackFrame, c.fps)]);
      const f = clip.truth.reachBackFrame;
      const sh = get("shoulder-turn-at-reach-back")!, hip = get("hip-turn-at-reach-back")!;
      expect(sh.value as number).toBeCloseTo(clip.truth.torsoOpenDeg[f] as number, -0.5); // within ~3°
      expect(hip.value as number).toBeCloseTo(clip.truth.pelvisOpenDeg[f] as number, -0.5);
      expect(sh.frameRange).toEqual([f, f]);
      expect(sh).toMatchObject({ kind: "estimate", quality: "moderate", methodId: "body-turn-at-moment-v1" });
    });

  it("without a full reach-back (never estimated from behind): the most-coiled moment near plant", () => {
    const { clip, get } = run({ view: "rear", targetDirection: "away-from-camera" }, auto);
    expect(clip.frames.length).toBeGreaterThan(0);
    const sh = get("shoulder-turn-at-reach-back")!, hip = get("hip-turn-at-reach-back")!, elbow = get("elbow-angle-at-reach-back")!;
    const f = sh.frameRange![0];
    // The smallest drawn shoulder turn in the window around the plant.
    const P = clip.truth.plantFrame, before = Math.round(0.25 * clip.fps), after = Math.round(0.35 * clip.fps);
    const minDrawn = Math.min(...clip.truth.torsoOpenDeg.slice(P - before, P + after + 1));
    expect(sh.value as number).toBeCloseTo(minDrawn, -0.5);
    expect(hip.value as number).toBeCloseTo(clip.truth.pelvisOpenDeg[f] as number, -0.5);
    expect(sh.qualityReasons.join(" ")).toMatch(/most coiled/);
    // The shoulder value IS the coil, so only the hips and the elbow pay for the stand-in moment.
    expect(sh.quality).not.toBe("insufficient");
    expect(hip.quality).toBe("low");
    expect(elbow.quality).toBe("low");
    expect(elbow.frameRange).toEqual([f, f]);
  });

  it("hips vs shoulders at plant = hip turn − shoulder turn there", () => {
    const { clip, get } = run({ view: "rear", targetDirection: "away-from-camera" }, plantRelease);
    const P = clip.truth.plantFrame;
    const sep = get("hip-shoulder-separation-at-plant")!;
    expect(sep.value as number).toBeCloseTo((clip.truth.pelvisOpenDeg[P] as number) - (clip.truth.torsoOpenDeg[P] as number), -0.5);
    expect(sep).toMatchObject({ quality: "moderate", frameRange: [P, P] });
  });

  it("a cleared full reach-back is respected; no depth at all gives no turn", () => {
    const cleared: DetectedEvent = { type: "max-reach-back", status: "not-detected", frame: null, timeMs: null, uncertaintyMs: 0, confidence: "low", note: "", detectorVersion: "manual" };
    const a = run({ view: "rear", targetDirection: "away-from-camera" }, (c) => [...plantRelease(c), cleared]);
    for (const id of ["shoulder-turn-at-reach-back", "hip-turn-at-reach-back", "elbow-angle-at-reach-back"] as const)
      expect(a.get(id)).toMatchObject({ value: null, quality: "insufficient" });
    const flat = run({ view: "rear", targetDirection: "away-from-camera", zScale: 0 }, plantRelease);
    for (const id of ["shoulder-turn-at-reach-back", "hip-turn-at-reach-back", "hip-shoulder-separation-at-plant"] as const)
      expect(flat.get(id)).toMatchObject({ value: null, quality: "insufficient" });
  });

  it("from the side a turn is only a rough hint (low)", () => {
    const { get } = run({ view: "side", sideHipTurn: true }, plantRelease);
    expect(get("hip-shoulder-separation-at-plant")!.quality).toBe("low");
  });
});

describe("arm at full reach-back and the front leg at the finish (side view)", () => {
  it("elbow at the full reach-back event = the drawn elbow angle", () => {
    const { clip, get } = run({}, (c) => [...plantRelease(c), manual("max-reach-back", c.truth.reachBackFrame, c.fps)]);
    const f = clip.truth.reachBackFrame;
    const m = get("elbow-angle-at-reach-back")!;
    expect(m.value as number).toBeCloseTo(clip.truth.elbowDeg[f] as number, -0.5);
    expect(m).toMatchObject({ methodId: "elbow-angle-2d-v1", frameRange: [f, f], quality: "high" });
  });

  it("the finish: a marked follow-through, else 0.25 s after release, else 0.25 s after the arm's fastest moment", () => {
    const n = Math.round(KEY_ANGLE_PARAMS.finishAfterS * 120);
    const fromRelease = run({ durationS: 1.6 }, plantRelease);
    const R = fromRelease.clip.truth.releaseFrame;
    const knee = fromRelease.get("plant-knee-angle-at-finish")!;
    expect(knee.frameRange).toEqual([R + n, R + n]);
    expect(knee.value as number).toBeCloseTo(fromRelease.clip.truth.plantKneeDeg[R + n] as number, -0.5);
    expect(knee.quality).toBe("high");

    const marked = run({ durationS: 1.6 }, (c) => [...plantRelease(c), manual("follow-through", c.truth.releaseFrame + 10, c.fps)]);
    expect(marked.get("plant-knee-angle-at-finish")!.frameRange).toEqual([R + 10, R + 10]);

    const guessed = run({ durationS: 1.6 }, (c) => [manual("plant-foot-contact", c.truth.plantFrame, c.fps)]);
    const g = guessed.get("plant-knee-angle-at-finish")!;
    expect(g.value).not.toBeNull();
    expect(g.quality).toBe("low");
    expect(g.qualityReasons.join(" ")).toMatch(/fastest moment/);

    const short = run({ durationS: 1.15 }, plantRelease);
    expect(short.get("plant-knee-angle-at-finish")).toMatchObject({ value: null, quality: "insufficient" });
  });

  it("hips over the plant foot: the plant ankle → hip midpoint lean, + toward the target, the same mirrored", () => {
    const right = run({ durationS: 1.6 }, plantRelease);
    const m = right.get("hips-over-plant-foot-at-finish")!;
    const f = m.frameRange![0];
    const lm = setupLandmarks(right.clip.setup);
    const lean = (i: number) => {
      const l = right.clip.frames[i]!.landmarks!;
      const hip = { x: (l[LM.leftHip]!.x + l[LM.rightHip]!.x) / 2, y: (l[LM.leftHip]!.y + l[LM.rightHip]!.y) / 2 };
      return leanFromVerticalDeg(l[lm.plant.ankle]!, hip, right.clip.aspect);
    };
    const expected = [lean(f - 1), lean(f), lean(f + 1)].sort((a, b) => a - b)[1]!;
    expect(m.value as number).toBeCloseTo(expected, 6);
    const left = run({ durationS: 1.6, targetDirection: "image-left" }, plantRelease);
    expect(left.get("hips-over-plant-foot-at-finish")!.value as number).toBeCloseTo(m.value as number, 3);
  });
});

describe("proposed ranges stay out of the score", () => {
  it("every new measurement is judged only by proposed ranges, and scoreThrow ignores them", () => {
    const ranges = Object.values(IDEAL_RANGES) as IdealRange[];
    for (const id of NEW_IDS) {
      const judging = ranges.filter((r) => (r.measurementIds as readonly string[]).includes(id));
      expect(judging.length, id).toBeGreaterThan(0);
      for (const r of judging) expect(r.proposed, r.key).toBe(true);
    }
    for (const view of ["side", "rear"] as const) {
      const { clip, ms } = run({ view, targetDirection: view === "side" ? "image-right" : "away-from-camera", durationS: 1.6, sideHipTurn: true }, (c) => [...plantRelease(c), manual("max-reach-back", c.truth.reachBackFrame, c.fps)]);
      const without: Measurement[] = ms.filter((m) => !NEW_IDS.includes(m.id as MeasurementId));
      expect(scoreThrow(ms, clip.setup)).toEqual(scoreThrow(without, clip.setup));
      const shown = proposedItems(ms, clip.setup);
      expect(shown.length).toBeGreaterThan(0);
      for (const i of shown) expect((IDEAL_RANGES as Record<string, IdealRange>)[i.key]!.proposed).toBe(true);
    }
  });
});
