// SOFTWARE-CORRECTNESS tests on synthetic data: plant-foot angle (plant-foot-angle-v1) and
// reach-back hold time (reach-back-hold-v1). They say nothing about biomechanical validity.
import { describe, expect, it } from "vitest";
import type { DetectedEvent, ThrowEventType } from "../events/types";
import { makeSyntheticThrow, type SyntheticOptions } from "../events/testing/syntheticThrow";
import { catalogEntry, isSpanMeasurement, type MeasurementId } from "./catalog";
import { computeMeasurementsWithOptions, METHOD_IDS } from "./compute";
import { footAngleFrame, rearToeSide } from "./footAngle";
import { nearPeakSpan, spanDurationMs } from "./span";
import type { Measurement } from "./types";

function manual(type: ThrowEventType, frame: number, fps: number): DetectedEvent {
  return { type, status: "manual", frame, timeMs: (frame * 1000) / fps, uncertaintyMs: 1000 / fps / 2, confidence: "high", note: "", detectorVersion: "manual" };
}

function run(o: SyntheticOptions, extra: (c: ReturnType<typeof makeSyntheticThrow>) => DetectedEvent[] = () => []) {
  const clip = makeSyntheticThrow(o);
  const events = [manual("plant-foot-contact", clip.truth.plantFrame, clip.fps), manual("release", clip.truth.releaseFrame, clip.fps), ...extra(clip)];
  const ms = computeMeasurementsWithOptions(clip.frames, clip.setup, clip.fps, events, { aspect: clip.aspect });
  const get = (id: MeasurementId) => ms.find((m) => m.id === id) as Measurement | undefined;
  return { clip, ms, get };
}

const COMBOS = [
  ["backhand", "right"],
  ["backhand", "left"],
  ["forehand", "right"],
  ["forehand", "left"],
] as const;

describe("plant-foot-angle-at-plant", () => {
  describe.each(COMBOS)("%s %s-handed", (style, handedness) => {
    it.each([90, 100, 45])("rear view: recovers a %s° foot", (deg) => {
      const { get } = run({ style, handedness, view: "rear", targetDirection: "away-from-camera", plantFootAngleDeg: deg });
      const m = get("plant-foot-angle-at-plant")!;
      expect(m.value).toBeCloseTo(deg, 4);
      expect(m.kind).toBe("estimate");
      expect(m.quality).toBe("moderate");
      expect(m.methodId).toBe(METHOD_IDS.footAngle);
    });

    it.each([
      [90, "image-right"],
      [100, "image-left"],
      [45, "image-right"],
      [45, "image-left"],
    ] as const)("side view: recovers a %s° foot (target %s), capped at low", (deg, targetDirection) => {
      const { get } = run({ style, handedness, view: "side", targetDirection, plantFootAngleDeg: deg });
      const m = get("plant-foot-angle-at-plant")!;
      expect(m.value).toBeCloseTo(deg, 4);
      expect(m.quality).toBe("low");
      expect(m.qualityReasons.join(" ")).toMatch(/how long it looks/);
    });

    it("front-oblique view (target toward the camera): recovers a closed 100° foot", () => {
      const { get } = run({ style, handedness, view: "front-oblique", targetDirection: "toward-camera", plantFootAngleDeg: 100 });
      expect(get("plant-foot-angle-at-plant")!.value).toBeCloseTo(100, 4);
    });
  });

  it("closed and open are told apart in the rear view (sign from the toe's depth)", () => {
    const closed = run({ view: "rear", targetDirection: "away-from-camera", plantFootAngleDeg: 110 }).get("plant-foot-angle-at-plant")!.value!;
    const open = run({ view: "rear", targetDirection: "away-from-camera", plantFootAngleDeg: 70 }).get("plant-foot-angle-at-plant")!.value!;
    expect(closed).toBeGreaterThan(90);
    expect(open).toBeLessThan(90);
  });

  it("uses the plant foot from the setup (analysing as the other hand reads the other foot)", () => {
    const clip = makeSyntheticThrow({ view: "rear", targetDirection: "away-from-camera", plantFootAngleDeg: 45 });
    const ev = [manual("plant-foot-contact", clip.truth.plantFrame, clip.fps)];
    const wrong = computeMeasurementsWithOptions(clip.frames, { ...clip.setup, handedness: "left" }, clip.fps, ev, { aspect: clip.aspect });
    expect(Math.abs((wrong.find((m) => m.id === "plant-foot-angle-at-plant")!.value ?? 0) - 45)).toBeGreaterThan(10);
  });

  it("reports the brace-window median and its frame range; notes the at-plant value", () => {
    const { clip, get } = run({ view: "rear", targetDirection: "away-from-camera", plantFootAngleDeg: 95 });
    const m = get("plant-foot-angle-at-plant")!;
    expect(m.frameRange).toEqual([clip.truth.plantFrame, clip.truth.plantFrame + Math.round(0.1 * clip.fps)]);
    expect(m.qualityReasons.join(" ")).toMatch(/at plant \(±1 frame\) it was about 95°/);
  });

  it("is insufficient without a plant event, and absent in 'other' views", () => {
    const clip = makeSyntheticThrow({ view: "rear", targetDirection: "away-from-camera", plantFootAngleDeg: 90 });
    const ms = computeMeasurementsWithOptions(clip.frames, clip.setup, clip.fps, [], { aspect: clip.aspect });
    expect(ms.find((m) => m.id === "plant-foot-angle-at-plant")!.quality).toBe("insufficient");
    const other = computeMeasurementsWithOptions(clip.frames, { ...clip.setup, view: "other" }, clip.fps, [], { aspect: clip.aspect });
    expect(other.find((m) => m.id === "plant-foot-angle-at-plant")).toBeUndefined();
  });

  it("caps at low when the heel and toe are hidden during part of the brace", () => {
    const { get } = run({
      view: "rear",
      targetDirection: "away-from-camera",
      plantFootAngleDeg: 90,
      visibility: (_i, k) => (k === 30 || k === 32 ? 0.55 : 0.95),
    });
    expect(get("plant-foot-angle-at-plant")!.quality).toBe("low");
  });
});

describe("plant-foot-rotation-after-plant", () => {
  it("measures a foot that spins open after plant (rear only)", () => {
    const { clip, get } = run({
      view: "rear",
      targetDirection: "away-from-camera",
      plantFootAngleDeg: (t) => (t <= 0.9 ? 95 : 95 - 40 * Math.min(1, (t - 0.9) / 0.15)),
    });
    const m = get("plant-foot-rotation-after-plant")!;
    const P = clip.truth.plantFrame, R = clip.truth.releaseFrame;
    const med = (i: number) => [clip.truth.plantFootDeg[i - 1]!, clip.truth.plantFootDeg[i]!, clip.truth.plantFootDeg[i + 1]!].sort((a, b) => a - b)[1]!;
    expect(m.value).toBeCloseTo(med(P) - med(R), 3);
    expect(m.value!).toBeGreaterThan(30);
    expect(m.frameRange).toEqual([P, R]);
    expect(run({ view: "side", plantFootAngleDeg: 90 }).get("plant-foot-rotation-after-plant")).toBeUndefined();
  });
});

describe("footAngleFrame geometry", () => {
  it("rear view: perpendicular, open and closed feet", () => {
    const g = { view: "rear" as const, dir: null, depthUp: 1 as const, toeSide: rearToeSide("backhand", "right"), aspect: 1, footLength: 0.1 };
    expect(footAngleFrame({ x: 0.5, y: 0.9 }, { x: 0.4, y: 0.9 }, g)!.value).toBeCloseTo(90, 4);
    expect(footAngleFrame({ x: 0.5, y: 0.9 }, { x: 0.5, y: 0.87 }, g)!.value).toBeCloseTo(0, 4);
    expect(footAngleFrame({ x: 0.5, y: 0.9 }, { x: 0.5, y: 0.93 }, g)!.value).toBeCloseTo(180, 4);
    // toe the "wrong" way sideways is flagged
    expect(footAngleFrame({ x: 0.5, y: 0.9 }, { x: 0.6, y: 0.9 }, g)!.wrongSide).toBe(true);
  });

  it("side view: a perpendicular foot looks short, an open foot long with the toe ahead", () => {
    const g = { view: "side" as const, dir: 1 as const, depthUp: 1 as const, toeSide: 1 as const, aspect: 1, footLength: 0.1 };
    expect(footAngleFrame({ x: 0.5, y: 0.9 }, { x: 0.5, y: 0.88 }, g)!.value).toBeCloseTo(90, 4);
    expect(footAngleFrame({ x: 0.5, y: 0.9 }, { x: 0.6, y: 0.9 }, g)!.value).toBeCloseTo(0, 4);
    // toward or away from the camera (y) makes no difference
    expect(footAngleFrame({ x: 0.5, y: 0.9 }, { x: 0.55, y: 0.95 }, g)!.value).toBeCloseTo(footAngleFrame({ x: 0.5, y: 0.9 }, { x: 0.55, y: 0.85 }, g)!.value, 9);
  });
});

describe("nearPeakSpan / spanDurationMs", () => {
  it("finds the contiguous run within 95% of the peak", () => {
    const s = [0, 0.5, 0.96, 0.98, 1, 0.97, 0.9, 0.5];
    expect(nearPeakSpan(s, 4)).toMatchObject({ start: 2, end: 5, bridged: [] });
  });

  it("bridges single-frame dips and gaps, but not two in a row", () => {
    expect(nearPeakSpan([0.2, 0.96, null, 1, 0.9, 0.97, 0.5], 3)).toMatchObject({ start: 1, end: 5, bridged: [2, 4] });
    expect(nearPeakSpan([0.97, 0.9, 0.9, 1, 0.2], 3)).toMatchObject({ start: 3, end: 3 });
  });

  it("flags spans that touch the clip edge and rejects a non-positive peak", () => {
    expect(nearPeakSpan([1, 0.99, 0.5], 0)).toMatchObject({ touchesStart: true, touchesEnd: false });
    expect(nearPeakSpan([-0.1, -0.05], 1)).toBeNull();
    expect(nearPeakSpan([null, 1], 0)).toBeNull();
  });

  it.each([
    [30, 4, 133.3, 47.1],
    [60, 4, 66.7, 23.6],
    [120, 4, 33.3, 11.8],
  ])("at %i fps a %i-frame span lasts %s ms ± %s", (fps, frames, ms, u) => {
    const d = spanDurationMs(10, 10 + frames - 1, fps);
    expect(d.ms).toBeCloseTo(ms, 1);
    expect(d.uncertaintyMs).toBeCloseTo(u, 1);
  });
});

describe("reach-back-hold-time", () => {
  /** Truth: raw frames within 95% of the full reach-back value (a 3-frame median at that frame, like the app). */
  function truthSpan(c: ReturnType<typeof makeSyntheticThrow>, at: number) {
    const w = c.truth.wristBehind;
    const peak = [w[at - 1]!, w[at]!, w[at + 1]!].sort((a, b) => a - b)[1]!;
    return nearPeakSpan(w, at, 0.95, 1, peak)!;
  }

  it.each([30, 60, 120])("at %i fps: matches the known span, frameRange = span, fps-capped quality", (fps) => {
    const { clip, get } = run({ fps, reachBackHoldS: 0.15 }, (c) => [manual("max-reach-back", c.truth.reachBackFrame, c.fps)]);
    const m = get("reach-back-hold-time")!;
    const t = truthSpan(clip, clip.truth.reachBackFrame);
    expect(m.frameRange).toEqual([t.start, t.end]);
    expect(m.value).toBeCloseTo(((t.end - t.start + 1) * 1000) / fps, 6);
    expect(m.quality).toBe(fps >= 120 ? "high" : fps >= 60 ? "moderate" : "low");
    expect(m.kind).toBe("measured-2d");
    expect(m.qualityReasons.join(" ")).toMatch(new RegExp(`±${Math.round(Math.hypot(1000 / fps, 1000 / fps))} ms`));
    expect(isSpanMeasurement(m)).toBe(t.end !== t.start);
  });

  it("a held reach-back measures longer than the default springy one", () => {
    const quick = run({ fps: 120 }, (c) => [manual("max-reach-back", c.truth.reachBackFrame, c.fps)]).get("reach-back-hold-time")!.value!;
    const held = run({ fps: 120, reachBackHoldS: 0.2 }, (c) => [manual("max-reach-back", c.truth.reachBackFrame, c.fps)]).get("reach-back-hold-time")!.value!;
    // (The cartoon's default peak is broad, so its own hold is not tiny; only the difference is checked.)
    expect(held).toBeGreaterThan(120);
    expect(held - quick).toBeGreaterThan(50);
  });

  it("bridges a one-frame tracking gap inside the span but not a longer one", () => {
    const base = run({ fps: 120, reachBackHoldS: 0.1 }, (c) => [manual("max-reach-back", c.truth.reachBackFrame, c.fps)]);
    const [a, z] = base.get("reach-back-hold-time")!.frameRange!;
    const mid = a + 2; // inside the span, away from the full reach-back frame
    // Wrist hidden for one frame inside the span → bridged; for two frames → the span stops there.
    const gap = run({ fps: 120, reachBackHoldS: 0.1, visibility: (i, k) => (k === 16 && i === mid ? 0.1 : 0.95) }, (c) => [
      manual("max-reach-back", c.truth.reachBackFrame, c.fps),
    ]).get("reach-back-hold-time")!;
    expect(gap.frameRange).toEqual([a, z]);
    expect(gap.qualityReasons.join(" ")).toMatch(/bridged/);
    const long = run({ fps: 120, reachBackHoldS: 0.1, visibility: (i, k) => (k === 16 && i >= mid && i <= mid + 1 ? 0.1 : 0.95) }, (c) => [
      manual("max-reach-back", c.truth.reachBackFrame, c.fps),
    ]).get("reach-back-hold-time")!;
    expect(long.frameRange![0]).toBeGreaterThan(a);
    expect(long.frameRange![1]).toBe(z);
  });

  it("is insufficient when full reach-back is cleared, and only exists for side views", () => {
    const { get } = run({}, (c) => [{ ...manual("max-reach-back", c.truth.reachBackFrame, c.fps), status: "not-detected", frame: null, timeMs: null }]);
    expect(get("reach-back-hold-time")!.quality).toBe("insufficient");
    expect(run({ view: "rear", targetDirection: "away-from-camera" }).get("reach-back-hold-time")).toBeUndefined();
  });

  it("is marked as a span in the catalog, like plant-foot drift", () => {
    expect(catalogEntry("reach-back-hold-time")?.span).toBe(true);
    expect(catalogEntry("plant-foot-drift")?.span).toBe(true);
    expect(catalogEntry("interval-plant-to-release")?.span).toBeFalsy();
    expect(isSpanMeasurement({ id: "interval-plant-to-release", value: 100, quality: "high", frameRange: [1, 9] })).toBe(false);
    expect(isSpanMeasurement({ id: "plant-foot-drift", value: 0.01, quality: "insufficient", frameRange: [1, 9] })).toBe(false);
    expect(isSpanMeasurement({ id: "plant-foot-drift", value: 0.01, quality: "low", frameRange: [5, 5] })).toBe(false);
    expect(isSpanMeasurement({ id: "plant-foot-drift", value: 0.01, quality: "low", frameRange: [5, 9] })).toBe(true);
  });
});
