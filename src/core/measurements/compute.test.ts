// These tests validate SOFTWARE CORRECTNESS on synthetic data only — not biomechanical validity.
import { computeIntervals, computeIntervalsWithOptions, computeMeasurements, computeMeasurementsWithOptions } from "./compute";
import { MEASUREMENT_CATALOG, type MeasurementId } from "./catalog";
import type { Measurement } from "./types";
import type { DetectedEvent, ThrowEventType } from "../events/types";
import { detectEventsWithOptions } from "../events/detect";
import { makeSyntheticThrow, type SyntheticOptions } from "../events/testing/syntheticThrow";
import { bodyHeightScale } from "../signal/bodyScale";
import { LM } from "../pose/types";

function med3(a: number[], i: number): number {
  return [a[i - 1], a[i], a[i + 1]].map((v) => v as number).sort((x, y) => x - y)[1] as number;
}

function manual(type: ThrowEventType, frame: number, fps: number): DetectedEvent {
  return { type, status: "manual", frame, timeMs: (frame * 1000) / fps, uncertaintyMs: 1000 / fps / 2, confidence: "high", note: "", detectorVersion: "manual" };
}

function measure(o: SyntheticOptions = {}, eventsOverride?: (c: ReturnType<typeof makeSyntheticThrow>) => DetectedEvent[]) {
  const clip = makeSyntheticThrow(o);
  const events = eventsOverride
    ? eventsOverride(clip)
    : [manual("plant-foot-contact", clip.truth.plantFrame, clip.fps), manual("release", clip.truth.releaseFrame, clip.fps)];
  const ms = computeMeasurementsWithOptions(clip.frames, clip.setup, clip.fps, events, { aspect: clip.aspect });
  const get = (id: MeasurementId) => ms.find((m) => m.id === id) as Measurement;
  return { clip, ms, get };
}

describe("computeMeasurements — values on synthetic throws", () => {
  it("only emits catalog ids, with catalog units", () => {
    const { ms } = measure();
    for (const m of ms) {
      expect(Object.keys(MEASUREMENT_CATALOG)).toContain(m.id);
      expect(m.unit).toBe(MEASUREMENT_CATALOG[m.id as MeasurementId].unit);
      expect(m.qualityReasons.length).toBeGreaterThan(0);
    }
  });

  it.each([
    ["backhand", "right"],
    ["backhand", "left"],
    ["forehand", "right"],
    ["forehand", "left"],
  ] as const)("%s %s-handed: known elbow, knee and lean angles", (style, handedness) => {
    const { clip, get } = measure({ style, handedness });
    const { plantFrame: P, releaseFrame: R } = clip.truth;
    expect(get("elbow-angle-at-release").value).toBeCloseTo(med3(clip.truth.elbowDeg, R), 1);
    expect(get("elbow-angle-at-release").quality).toBe("high");
    expect(get("elbow-angle-at-release").kind).toBe("measured-2d");
    expect(get("max-elbow-extension").value).toBeCloseTo(med3(clip.truth.elbowDeg, R), 1);
    expect(get("plant-knee-angle-at-plant").value).toBeCloseTo(med3(clip.truth.plantKneeDeg, P), 1);
    expect(get("plant-knee-angle-at-release").value).toBeCloseTo(med3(clip.truth.plantKneeDeg, R), 1);
    expect(get("plant-knee-flex-change").value).toBeCloseTo((med3(clip.truth.plantKneeDeg, R)) - (med3(clip.truth.plantKneeDeg, P)), 1);
    expect(get("torso-lean-at-plant").value).toBeCloseTo(med3(clip.truth.torsoLeanDeg, P), 1);
    expect(get("torso-lean-at-release").value).toBeCloseTo(med3(clip.truth.torsoLeanDeg, R), 1);
    expect(get("plant-foot-drift").value).toBeCloseTo(0, 3);
  });

  it("left- and right-handed versions give identical values", () => {
    const r = measure({ handedness: "right" }).ms, l = measure({ handedness: "left" }).ms;
    for (const m of r) {
      const o = l.find((x) => x.id === m.id) as Measurement;
      if (m.value === null) expect(o.value).toBeNull();
      else expect(o.value).toBeCloseTo(m.value, 6);
    }
  });

  it("uses the throwing arm from the setup: analysing a left-handed clip as right-handed gives a different elbow angle", () => {
    const clip = makeSyntheticThrow({ handedness: "left" });
    const ev = [manual("release", clip.truth.releaseFrame, 120)];
    const wrong = computeMeasurementsWithOptions(clip.frames, { ...clip.setup, handedness: "right" }, 120, ev, { aspect: clip.aspect });
    const right = computeMeasurementsWithOptions(clip.frames, clip.setup, 120, ev, { aspect: clip.aspect });
    const w = wrong.find((m) => m.id === "elbow-angle-at-release")!.value as number;
    const r = right.find((m) => m.id === "elbow-angle-at-release")!.value as number;
    expect(r).toBeCloseTo(med3(clip.truth.elbowDeg, clip.truth.releaseFrame), 1);
    expect(Math.abs(w - r)).toBeGreaterThan(5);
  });

  it("torso lean and head drift are throw-relative (same sign whichever way the thrower faces)", () => {
    const a = measure({ targetDirection: "image-right" }), b = measure({ targetDirection: "image-left" });
    for (const id of ["torso-lean-at-plant", "torso-lean-at-release", "head-drift", "reach-back-wrist-distance"] as const) {
      expect(b.get(id).value).toBeCloseTo(a.get(id).value as number, 6);
    }
    expect(a.get("torso-lean-at-plant").value as number).toBeLessThan(0); // leaning back at plant
    expect(a.get("head-drift").value as number).toBeGreaterThan(0); // head moves toward target
    expect(a.get("reach-back-wrist-distance").value as number).toBeGreaterThan(0);
  });

  it("stride length uses both ankles divided by the body-height proxy", () => {
    const { clip, get } = measure();
    const f = clip.frames[clip.truth.plantFrame]!.landmarks!;
    const body = bodyHeightScale(clip.frames, clip.aspect)!.value;
    const expected = (Math.abs(f[LM.leftAnkle]!.x - f[LM.rightAnkle]!.x) * clip.aspect) / body;
    const s = get("stride-length");
    expect(s.value).toBeCloseTo(expected, 2);
    expect(s.kind).toBe("estimate");
    expect(s.unit).toBe("bodyHeights");
  });

  it("always includes pose-detection-rate", () => {
    const { get } = measure({ dropFrame: (i) => i % 10 === 0 });
    const r = get("pose-detection-rate");
    expect(r.value).toBeCloseTo(162 / 181, 3);
    expect(r.quality).toBe("moderate");
    const empty = computeMeasurements([], makeSyntheticThrow().setup, 120, []);
    expect(empty).toHaveLength(1);
    expect(empty[0]).toMatchObject({ id: "pose-detection-rate", value: null, quality: "insufficient" });
  });
});

describe("computeMeasurements — quality and honesty", () => {
  it("downgrades release measurements at 30 and 60 fps", () => {
    expect(measure({ fps: 30 }).get("elbow-angle-at-release").quality).toBe("low");
    expect(measure({ fps: 60 }).get("elbow-angle-at-release").quality).toBe("moderate");
    expect(measure({ fps: 240 }).get("elbow-angle-at-release").quality).toBe("high");
  });

  it("caps geometry at low and explains when the aspect ratio is not supplied", () => {
    const clip = makeSyntheticThrow();
    const ms = computeMeasurements(clip.frames, clip.setup, clip.fps, [manual("release", clip.truth.releaseFrame, 120)]);
    const e = ms.find((m) => m.id === "elbow-angle-at-release")!;
    expect(e.quality).toBe("low");
    expect(e.qualityReasons.join(" ")).toMatch(/aspect ratio/);
  });

  it("returns value null + insufficient (with a reason) when release is not marked", () => {
    const { get } = measure({}, (c) => [manual("plant-foot-contact", c.truth.plantFrame, 120), { ...manual("release", 0, 120), status: "not-detected", frame: null, timeMs: null }]);
    const e = get("elbow-angle-at-release");
    expect(e.value).toBeNull();
    expect(e.quality).toBe("insufficient");
    expect(e.qualityReasons.join(" ")).toMatch(/Release is not marked/);
    expect(get("plant-knee-angle-at-plant").value).not.toBeNull();
  });

  it("does not report values when the landmarks are hidden around the event", () => {
    const { get } = measure({ visibility: (_i, k, t) => (k === LM.rightWrist && t > 1.0 && t < 1.1 ? 0.2 : 0.95) });
    const e = get("elbow-angle-at-release");
    expect(e.value).toBeNull();
    expect(e.quality).toBe("insufficient");
  });

  it("lowers quality for moderately visible landmarks", () => {
    const { get } = measure({ visibility: (_i, k) => (k === LM.rightElbow ? 0.7 : 0.95) });
    expect(get("elbow-angle-at-release").quality).toBe("moderate");
  });

  it("omits measurements whose view does not apply; rear view gets the width-ratio estimate", () => {
    const { clip, ms, get } = measure({ view: "rear" });
    const ids = ms.map((m) => m.id);
    expect(ids).not.toContain("torso-lean-at-plant");
    expect(ids).not.toContain("stride-length");
    expect(ids).toContain("plant-foot-drift");
    const w = get("shoulder-width-ratio-at-plant");
    expect(w.kind).toBe("estimate");
    const P = clip.truth.plantFrame;
    expect(w.value as number).toBeCloseTo((clip.truth.shoulderWidth[P] as number) / (clip.truth.hipWidth[P] as number), 1);
    // elbow angle is allowed in rear view but not the best view
    expect(get("elbow-angle-at-release").quality).toBe("moderate");
    expect(measure().ms.map((m) => m.id)).not.toContain("shoulder-width-ratio-at-plant");
  });

  it("uses automatic events, with quality limited by their confidence", () => {
    const { get } = measure({ fps: 60 }, (c) => detectEventsWithOptions(c.frames, c.setup, c.fps, { aspect: c.aspect }));
    const k = get("plant-knee-angle-at-plant");
    expect(k.value).not.toBeNull();
    expect(k.quality).toBe("moderate");
    expect(k.qualityReasons.join(" ")).toMatch(/automatically/);
    expect(get("elbow-angle-at-release").value).toBeNull(); // release is never auto
  });

  it("prefers a manual event over an automatic one of the same type", () => {
    const { clip, get } = measure({}, (c) => [
      { ...manual("plant-foot-contact", c.truth.plantFrame + 20, 120), status: "auto", confidence: "low" },
      manual("plant-foot-contact", c.truth.plantFrame, 120),
    ]);
    expect(get("plant-knee-angle-at-plant").frameRange).toEqual([clip.truth.plantFrame, clip.truth.plantFrame]);
  });
});

describe("computeIntervals", () => {
  const ev = (type: ThrowEventType, frame: number, fps: number, extra: Partial<DetectedEvent> = {}) => ({ ...manual(type, frame, fps), ...extra });

  it("computes the difference in ms with uncertainty in quadrature", () => {
    const fps = 120;
    const out = computeIntervals([ev("plant-foot-contact", 108, fps, { uncertaintyMs: 6 }), ev("release", 126, fps, { uncertaintyMs: 8 })], fps);
    const i = out.find((m) => m.id === "interval-plant-to-release")!;
    expect(i.value).toBeCloseTo(150);
    expect(i.unit).toBe("ms");
    expect(i.quality).toBe("high");
    expect(i.qualityReasons.join(" ")).toContain("±10 ms");
    expect(i.frameRange).toEqual([108, 126]);
  });

  it("caps quality by fps policy", () => {
    const q = (fps: number) =>
      computeIntervals([ev("plant-foot-contact", Math.round(0.9 * fps), fps), ev("release", Math.round(1.2 * fps), fps)], fps).find((m) => m.id === "interval-plant-to-release")!;
    expect(q(240).quality).toBe("high");
    expect(q(120).quality).toBe("high");
    expect(q(60).quality).toBe("moderate");
    const low = q(30);
    expect(low.quality).toBe("low");
    expect(low.qualityReasons.join(" ")).toMatch(/30 fps/);
    expect(low.qualityReasons.join(" ")).toContain("±24 ms");
  });

  it("is insufficient (value null) when an endpoint is missing or not detected", () => {
    const out = computeIntervals([ev("plant-foot-contact", 100, 120), { ...ev("release", 0, 120), status: "not-detected", frame: null, timeMs: null }], 120);
    const i = out.find((m) => m.id === "interval-plant-to-release")!;
    expect(i.value).toBeNull();
    expect(i.quality).toBe("insufficient");
    expect(out.find((m) => m.id === "interval-plant-to-brace")!.qualityReasons.join(" ")).toMatch(/Brace established is not marked/);
  });

  it("flags negative (out-of-order) intervals instead of hiding them", () => {
    const i = computeIntervals([ev("plant-foot-contact", 130, 120), ev("release", 110, 120)], 120).find((m) => m.id === "interval-plant-to-release")!;
    expect(i.value).toBeCloseTo(-166.67, 1);
    expect(i.quality).toBe("low");
    expect(i.qualityReasons.join(" ")).toMatch(/negative/);
  });

  it("lowers quality for estimated and low-confidence auto events", () => {
    const i = computeIntervals(
      [ev("elbow-extension", 120, 120, { status: "estimated", confidence: "moderate", uncertaintyMs: 20 }), ev("release", 126, 120)],
      120,
    ).find((m) => m.id === "interval-elbow-to-release")!;
    expect(i.quality).toBe("low");
    expect(i.kind).toBe("estimate");
    const j = computeIntervals([ev("plant-foot-contact", 100, 120, { status: "auto", confidence: "moderate" }), ev("release", 130, 120)], 120).find(
      (m) => m.id === "interval-plant-to-release",
    )!;
    expect(j.quality).toBe("moderate");
  });

  it("works end to end with detected plant + manual release", () => {
    const clip = makeSyntheticThrow();
    const auto = detectEventsWithOptions(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect }).filter((e) => e.type !== "release");
    const out = computeIntervals([...auto, manual("release", clip.truth.releaseFrame, 120)], 120);
    const i = out.find((m) => m.id === "interval-plant-to-release")!;
    expect(Math.abs((i.value as number) - 150)).toBeLessThanOrEqual(1000 / 120 + 1e-9);
  });

  it("filters by view when one is given", () => {
    const ids = computeIntervalsWithOptions([], 120, { view: "other" }).map((m) => m.id);
    expect(ids).not.toContain("interval-plant-to-pelvis-start");
    expect(ids).toContain("interval-plant-to-release");
    expect(computeIntervals([], 120)).toHaveLength(7);
  });
});
