// These tests validate SOFTWARE CORRECTNESS on synthetic data only — not biomechanical validity.
import { computeIntervals, computeIntervalsWithOptions, computeMeasurements, computeMeasurementsWithOptions, REACH_BACK_CLEARED_REASON, SIDE_VIEW_ARM_ANGLE_REASON } from "./compute";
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
    // 10 = the original 7, the two hip-fire timing intervals (reach-back → hips fire, hips fire →
    // power pocket) and plant → full reach-back.
    expect(computeIntervals([], 120)).toHaveLength(10);
    expect(ids).not.toContain("interval-reach-back-to-pelvis-start");
  });
});

describe("reach-back-wrist-distance and the full reach-back event", () => {
  const base = (c: ReturnType<typeof makeSyntheticThrow>) => [manual("plant-foot-contact", c.truth.plantFrame, c.fps), manual("release", c.truth.releaseFrame, c.fps)];

  it("without the event, searches around the plant and finds the true full reach-back (just after plant)", () => {
    const { clip, get } = measure();
    const m = get("reach-back-wrist-distance");
    expect(Math.abs(m.frameRange![0] - clip.truth.reachBackFrame)).toBeLessThanOrEqual(1);
    expect(m.frameRange![0]).toBeGreaterThanOrEqual(clip.truth.plantFrame);
    expect(m.qualityReasons.join(" ")).toMatch(/0\.25 s before plant/);
    expect(m.quality).toBe("high");
  });

  it("uses the detected (estimated) event's frame without the estimate cap", () => {
    const { clip, get } = measure({}, (c) => {
      const auto = detectEventsWithOptions(c.frames, c.setup, c.fps, { aspect: c.aspect }).find((e) => e.type === "max-reach-back")!;
      return [...base(c), auto];
    });
    const m = get("reach-back-wrist-distance");
    expect(Math.abs(m.frameRange![0] - clip.truth.reachBackFrame)).toBeLessThanOrEqual(1);
    expect(m.quality).toBe("high");
  });

  it("a hand-marked full reach-back wins over the estimate", () => {
    const { clip, get } = measure({}, (c) => {
      const auto = detectEventsWithOptions(c.frames, c.setup, c.fps, { aspect: c.aspect }).find((e) => e.type === "max-reach-back")!;
      return [...base(c), auto, manual("max-reach-back", c.truth.plantFrame - 10, c.fps)];
    });
    const m = get("reach-back-wrist-distance");
    expect(m.frameRange).toEqual([clip.truth.plantFrame - 10, clip.truth.plantFrame - 10]);
    expect(m.qualityReasons.join(" ")).toMatch(/marked as full reach-back/);
    const searched = measure().get("reach-back-wrist-distance");
    expect(m.value as number).toBeLessThan(searched.value as number);
  });

  it("caps quality and says why when the furthest point is on the search window's edge", () => {
    const { get } = measure({}, (c) => [manual("plant-foot-contact", c.truth.plantFrame - 20, c.fps), manual("release", c.truth.plantFrame - 15, c.fps)]);
    const m = get("reach-back-wrist-distance");
    expect(m.quality).toBe("moderate");
    expect(m.qualityReasons.join(" ")).toMatch(/true full reach-back may be later/);
  });
});

// ---------------------------------------------------------------------------------------------
// Upper-arm angles in the power pocket (shoulder collapse / elbow hugging). Synthetic cartoons
// only: the truth is the 2D picture angle the generator drew, which is what the app can measure.
// ---------------------------------------------------------------------------------------------
describe("upper-arm angles in the power pocket", () => {
  const POCKET_AFTER_PLANT = 5;
  function armClip(o: SyntheticOptions = {}, withRelease = true) {
    return measure(o, (c) => {
      const P = c.truth.plantFrame;
      return [
        manual("plant-foot-contact", P, c.fps),
        manual("arm-acceleration", P + POCKET_AFTER_PLANT, c.fps),
        ...(withRelease ? [manual("release", c.truth.releaseFrame, c.fps)] : []),
      ];
    });
  }
  const minMed3 = (a: number[], from: number, to: number) => {
    let best = Infinity;
    for (let i = from; i <= to; i++) best = Math.min(best, med3(a, i));
    return best;
  };
  const ARM_IDS = ["shoulder-arm-angle-power-pocket", "arm-torso-angle-power-pocket", "min-shoulder-arm-angle-pull", "min-arm-torso-angle-pull"] as const;

  const combos = [
    ["backhand", "right"],
    ["backhand", "left"],
    ["forehand", "right"],
    ["forehand", "left"],
  ] as const;

  for (const view of ["rear", "side"] as const) {
    it.each(combos)(`${view} view, %s %s-handed: known shoulder-arm and arm-torso angles`, (style, handedness) => {
      const { clip, get } = armClip({ style, handedness, view });
      const A = clip.truth.plantFrame + POCKET_AFTER_PLANT, R = clip.truth.releaseFrame;
      const sa = get("shoulder-arm-angle-power-pocket"), at = get("arm-torso-angle-power-pocket");
      expect(sa.value).toBeCloseTo(med3(clip.truth.shoulderArmDeg, A), 1);
      expect(at.value).toBeCloseTo(med3(clip.truth.armTorsoDeg, A), 1);
      expect(get("min-shoulder-arm-angle-pull").value).toBeCloseTo(minMed3(clip.truth.shoulderArmDeg, A, R), 1);
      expect(get("min-arm-torso-angle-pull").value).toBeCloseTo(minMed3(clip.truth.armTorsoDeg, A, R), 1);
      for (const m of [sa, at]) {
        expect(m.kind).toBe("estimate");
        expect(m.frameRange).toEqual([A, A]);
      }
      // Same motion carried by the opposite-side landmarks: identical values (labels are never mirrored).
      const other = armClip({ style, handedness: handedness === "right" ? "left" : "right", view });
      for (const id of ARM_IDS) expect(other.get(id).value).toBeCloseTo(get(id).value as number, 6);
      // Facing the other way in the image changes nothing either.
      const flipped = armClip({ style, handedness, view, targetDirection: "image-left" });
      for (const id of ARM_IDS) expect(flipped.get(id).value).toBeCloseTo(get(id).value as number, 6);
    });
  }

  it("rear / front-oblique views are rated moderate at best; side view is capped at low with the plain reason", () => {
    const rear = armClip({ view: "rear" });
    for (const id of ARM_IDS) {
      expect(rear.get(id).quality).toBe("moderate");
      expect(rear.get(id).qualityReasons.join(" ")).toMatch(/never rated above moderate/);
    }
    const fo = armClip({ view: "front-oblique" });
    expect(fo.get("arm-torso-angle-power-pocket").quality).toBe("moderate");
    const side = armClip({ view: "side" });
    for (const id of ARM_IDS) {
      expect(side.get(id).quality).toBe("low");
      expect(side.get(id).qualityReasons).toContain(SIDE_VIEW_ARM_ANGLE_REASON);
    }
  });

  it("side view: arm-torso may be moderate when the chest faces the camera (wide shoulder line); shoulder-arm stays low", () => {
    const { get } = armClip({ view: "side", sideShoulderWidth: 0.2 });
    const at = get("arm-torso-angle-power-pocket");
    expect(at.quality).toBe("moderate");
    expect(at.qualityReasons).not.toContain(SIDE_VIEW_ARM_ANGLE_REASON);
    expect(at.qualityReasons.join(" ")).toMatch(/chest was facing the camera fairly squarely/);
    expect(get("shoulder-arm-angle-power-pocket").quality).toBe("low");
  });

  it("caps shoulder-arm at low when the lead shoulder is poorly visible (arm-torso is unaffected)", () => {
    // Right-handed backhand: the lead (non-throwing) shoulder is the LEFT one.
    const { get } = armClip({ view: "rear", visibility: (_f, lmk) => (lmk === LM.leftShoulder ? 0.55 : 0.95) });
    const sa = get("shoulder-arm-angle-power-pocket");
    expect(sa.quality).toBe("low");
    expect(sa.qualityReasons.join(" ")).toMatch(/lead \(non-throwing\) shoulder was often hidden/);
    expect(get("arm-torso-angle-power-pocket").quality).toBe("moderate");
  });

  it("uses the setup's throwing arm: analysing a left-handed clip as right-handed gives a different angle", () => {
    const clip = makeSyntheticThrow({ handedness: "left", view: "rear" });
    const A = clip.truth.plantFrame + POCKET_AFTER_PLANT;
    const ev = [manual("plant-foot-contact", clip.truth.plantFrame, clip.fps), manual("arm-acceleration", A, clip.fps)];
    const val = (setup: typeof clip.setup) =>
      computeMeasurementsWithOptions(clip.frames, setup, clip.fps, ev, { aspect: clip.aspect }).find((m) => m.id === "arm-torso-angle-power-pocket")!.value as number;
    expect(val(clip.setup)).toBeCloseTo(med3(clip.truth.armTorsoDeg, A), 1);
    expect(Math.abs(val({ ...clip.setup, handedness: "right" }) - val(clip.setup))).toBeGreaterThan(5);
  });

  it("elbowLagDeg rotates the elbow about the shoulder and changes the shoulder-arm angle by that much", () => {
    const base = armClip({ view: "rear" }), turned = armClip({ view: "rear", elbowLagDeg: () => 40 });
    const A = base.clip.truth.plantFrame + POCKET_AFTER_PLANT;
    const b = base.get("shoulder-arm-angle-power-pocket").value as number, t = turned.get("shoulder-arm-angle-power-pocket").value as number;
    expect(t).toBeCloseTo(med3(turned.clip.truth.shoulderArmDeg, A), 1);
    // Here the elbow sits above and behind the shoulder line, so turning it 40° further round the swing opens the angle by 40°.
    expect(t - b).toBeCloseTo(40, 0);
  });

  it("falls back to elbow extension for the pocket, and to pocket + 0.15 s for the pull when release isn't marked", () => {
    const clip = makeSyntheticThrow({ view: "rear" });
    const E = clip.truth.plantFrame + 8;
    const ev = [manual("plant-foot-contact", clip.truth.plantFrame, clip.fps), manual("elbow-extension", E, clip.fps)];
    const ms = computeMeasurementsWithOptions(clip.frames, clip.setup, clip.fps, ev, { aspect: clip.aspect });
    const sa = ms.find((m) => m.id === "shoulder-arm-angle-power-pocket")!;
    expect(sa.value).toBeCloseTo(med3(clip.truth.shoulderArmDeg, E), 1);
    expect(sa.qualityReasons.join(" ")).toMatch(/placed at elbow extension/);
    const mn = ms.find((m) => m.id === "min-shoulder-arm-angle-pull")!;
    const end = E + Math.round(0.15 * clip.fps);
    let want = Infinity;
    for (let i = E; i <= end; i++) want = Math.min(want, med3(clip.truth.shoulderArmDeg, i));
    expect(mn.value).toBeCloseTo(want, 1);
    expect(mn.qualityReasons.join(" ")).toMatch(/Release isn't marked/);
  });

  it("is insufficient without a power-pocket event, and skips hidden frames in the pull", () => {
    const none = measure({ view: "rear" }); // plant + release only
    expect(none.get("shoulder-arm-angle-power-pocket")).toMatchObject({ value: null, quality: "insufficient" });
    expect(none.get("shoulder-arm-angle-power-pocket").qualityReasons.join(" ")).toMatch(/power pocket .* not marked/);
    const hidden = armClip({ view: "rear", visibility: (f, lmk) => (lmk === LM.rightElbow && f % 2 === 0 && f > 114 ? 0.1 : 0.95) });
    const mn = hidden.get("min-arm-torso-angle-pull");
    expect(mn.value).not.toBeNull();
    expect(mn.quality).toBe("low");
    expect(mn.qualityReasons.join(" ")).toMatch(/clearly visible in \d+ of \d+ frames of the pull/);
  });
});

describe("reach-back-wrist-distance when full reach-back is cleared by hand", () => {
  const notDetected = (detectorVersion: string): DetectedEvent => ({
    type: "max-reach-back", status: "not-detected", frame: null, timeMs: null, uncertaintyMs: 0, confidence: "low", note: "", detectorVersion,
  });
  const run = (extra: DetectedEvent[]) =>
    measure({}, (c) => [manual("plant-foot-contact", c.truth.plantFrame, c.fps), manual("release", c.truth.releaseFrame, c.fps), ...extra]).get("reach-back-wrist-distance");

  it("a user-cleared event gives no value and runs no search of its own", () => {
    const m = run([notDetected("manual")]);
    expect(m).toMatchObject({ value: null, quality: "insufficient", frameRange: null });
    expect(m.qualityReasons[0]).toBe(REACH_BACK_CLEARED_REASON);
  });

  it("an automatic not-detected event (or none at all) still falls back to the search", () => {
    const m = run([notDetected("reach-back-max-v1")]);
    expect(m.value).not.toBeNull();
    expect(m.qualityReasons.join(" ")).toMatch(/searched/);
    expect(run([]).value).toBeCloseTo(m.value as number, 9);
  });
});
