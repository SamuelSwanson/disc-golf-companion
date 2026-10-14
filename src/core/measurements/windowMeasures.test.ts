// SOFTWARE-CORRECTNESS tests on synthetic throws for the WINDOW (multi-frame) measurements, and the
// ±2-frame robustness the windows are designed for. They say nothing about biomechanical validity.
import { describe, expect, it } from "vitest";
import type { DetectedEvent, ThrowEventType } from "../events/types";
import { makeSyntheticThrow, type SyntheticClip, type SyntheticOptions } from "../events/testing/syntheticThrow";
import { setupLandmarks } from "../pose/sides";
import { LM, type PoseFrame } from "../pose/types";
import { bodyHeightScale } from "../signal/bodyScale";
import { catalogEntry, isSpanMeasurement, type MeasurementId } from "./catalog";
import { computeMeasurementsWithOptions, METHOD_IDS, SIDE_VIEW_ARM_ANGLE_REASON } from "./compute";
import type { Measurement } from "./types";
import { braceWindowBounds, latePullBounds, rollingMedian3, WINDOW_PARAMS, windowStats } from "./windows";

type Shift = Partial<Record<ThrowEventType, number>>;

function ev(type: ThrowEventType, frame: number, fps: number, status: "manual" | "estimated" = "manual", uncertaintyMs = 500 / fps): DetectedEvent {
  return {
    type,
    status,
    frame,
    timeMs: (frame * 1000) / fps,
    uncertaintyMs,
    confidence: status === "manual" ? "high" : "moderate",
    note: "",
    detectorVersion: status === "manual" ? "manual" : "test",
  };
}

/** Plant, release and full reach-back marked by hand at their true frames (+ optional shifts). */
function standardEvents(c: SyntheticClip, shift: Shift = {}, extra: DetectedEvent[] = []): DetectedEvent[] {
  const at = (t: ThrowEventType, f: number) => ev(t, f + (shift[t] ?? 0), c.fps);
  const out = [at("plant-foot-contact", c.truth.plantFrame), at("release", c.truth.releaseFrame), at("max-reach-back", c.truth.reachBackFrame)];
  if (c.truth.powerPocketFrame !== null) out.push(at("power-pocket", c.truth.powerPocketFrame));
  return [...out, ...extra];
}

function measure(c: SyntheticClip, events: DetectedEvent[]) {
  const ms = computeMeasurementsWithOptions(c.frames, c.setup, c.fps, events, { aspect: c.aspect });
  return (id: MeasurementId) => ms.find((m) => m.id === id) as Measurement | undefined;
}

function run(o: SyntheticOptions, shift: Shift = {}) {
  const clip = makeSyntheticThrow(o);
  return { clip, get: measure(clip, standardEvents(clip, shift)) };
}

const value = (m: Measurement | undefined) => m?.value as number;
const reasons = (m: Measurement | undefined) => m?.qualityReasons.join(" ") ?? "";
const SHIFTS = [-2, -1, 1, 2];

const COMBOS = [
  ["backhand", "right"],
  ["backhand", "left"],
  ["forehand", "right"],
  ["forehand", "left"],
] as const;

/** Square-unit helpers for post-processing synthetic frames. */
const sq = (c: SyntheticClip, l: { x: number; y: number }) => ({ X: l.x * c.aspect, Y: l.y });

describe("catalog", () => {
  it("every window measurement is a documented span with a method id", () => {
    const ids: MeasurementId[] = [
      "shoulder-arm-angle-pull-median",
      "shoulder-arm-angle-pull-in-range",
      "arm-torso-angle-pull-median",
      "elbow-ahead-share-pull",
      "plant-foot-slide-early",
      "plant-foot-turn-early",
      "plant-knee-give-early",
      "head-sway-throw",
      "follow-through-sway",
      "hip-shoulder-separation-lag",
    ];
    for (const id of ids) {
      expect(catalogEntry(id)?.span, id).toBe(true);
      expect(catalogEntry(id)?.shortLabel, id).toBeTruthy();
    }
    const { get } = run({ view: "side", pocketArm: true });
    expect(isSpanMeasurement(get("plant-knee-give-early")!)).toBe(true);
    expect(Object.values(METHOD_IDS)).toContain("pull-window-v1");
  });
});

// ------------------------------------------------------------------------------------------------
describe("hip-shoulder-separation-lag (rear / front-oblique)", () => {
  describe.each(COMBOS)("%s %s-handed", (style, handedness) => {
    it.each(["rear", "front-oblique"] as const)("%s view: recovers the 50 ms delay the synthetic throw was built with", (view) => {
      const { clip, get } = run({ style, handedness, view, targetDirection: view === "rear" ? "away-from-camera" : "toward-camera" });
      const m = get("hip-shoulder-separation-lag")!;
      // Synthetic hips turn fastest at plant + 30 ms, shoulders at plant + 80 ms.
      expect(Math.abs(value(m) - 50)).toBeLessThan(1000 / clip.fps);
      expect(m.kind).toBe("estimate");
      expect(m.quality).toBe("moderate"); // a 2D rotation proxy is never above moderate
      expect(m.uncertaintyMs).toBeCloseTo(1000 / clip.fps, 6);
      expect(m.methodId).toBe("rotation-lag-window-v1");
    });
  });

  it("±2 frames of plant error don't change it (the lag comes from the whole curves)", () => {
    const o: SyntheticOptions = { view: "rear", targetDirection: "away-from-camera" };
    const base = value(run(o).get("hip-shoulder-separation-lag"));
    for (const d of SHIFTS) expect(Math.abs(value(run(o, { "plant-foot-contact": d }).get("hip-shoulder-separation-lag")) - base)).toBeLessThan(0.5);
  });

  it("is not computed from the side view", () => {
    expect(run({ view: "side" }).get("hip-shoulder-separation-lag")).toBeUndefined();
  });

  it("is insufficient without a plant", () => {
    const clip = makeSyntheticThrow({ view: "rear", targetDirection: "away-from-camera" });
    const m = measure(clip, [ev("release", clip.truth.releaseFrame, clip.fps)])("hip-shoulder-separation-lag")!;
    expect(m.value).toBeNull();
    expect(reasons(m)).toMatch(/Plant-foot contact is not marked/);
  });
});

// ------------------------------------------------------------------------------------------------
describe("late-pull arm angles", () => {
  const rear: SyntheticOptions = { view: "rear", targetDirection: "away-from-camera", pocketArm: true };

  it("median and in-range share equal the drawn angles over the late pull (halfway from full reach-back to release)", () => {
    const { clip, get } = run(rear);
    const w = latePullBounds(clip.truth.reachBackFrame, clip.truth.releaseFrame);
    const sa = windowStats(clip.truth.shoulderArmDeg, w.from, w.to, (v) => v >= 90)!;
    const at = windowStats(clip.truth.armTorsoDeg, w.from, w.to)!;
    expect(value(get("shoulder-arm-angle-pull-median"))).toBeCloseTo(sa.median, 6);
    expect(value(get("shoulder-arm-angle-pull-in-range"))).toBeCloseTo(sa.share!, 6);
    expect(value(get("arm-torso-angle-pull-median"))).toBeCloseTo(at.median, 6);
    expect(get("shoulder-arm-angle-pull-median")!.frameRange).toEqual([w.from, w.to]);
    expect(get("shoulder-arm-angle-pull-median")!.kind).toBe("estimate");
    expect(get("shoulder-arm-angle-pull-median")!.quality).toBe("moderate");
  });

  it("doesn't use the power pocket at all when release is marked (an estimated pocket off by ±3 frames changes nothing)", () => {
    const clip = makeSyntheticThrow(rear);
    const base = value(measure(clip, standardEvents(clip))("shoulder-arm-angle-pull-median"));
    for (const d of [-3, 3]) {
      const events = standardEvents(clip).filter((e) => e.type !== "power-pocket");
      events.push(ev("power-pocket", clip.truth.powerPocketFrame! + d, clip.fps, "estimated", 25));
      const get = measure(clip, events);
      expect(value(get("shoulder-arm-angle-pull-median"))).toBe(base);
      // …while the single-frame pocket value moves a lot and is capped at low.
      expect(get("shoulder-arm-angle-power-pocket")!.quality).toBe("low");
    }
  });

  it("an ESTIMATED full reach-back caps the window at moderate (not low): its error shifts the window only a little", () => {
    const clip = makeSyntheticThrow(rear);
    const events = standardEvents(clip).filter((e) => e.type !== "max-reach-back");
    events.push(ev("max-reach-back", clip.truth.reachBackFrame, clip.fps, "estimated", 25));
    const m = measure(clip, events)("shoulder-arm-angle-pull-median")!;
    expect(m.quality).toBe("moderate");
    expect(reasons(m)).toMatch(/changes a whole-window figure only a little/);
  });

  it("an estimated anchor with a large uncertainty compared with the window caps it at low", () => {
    const clip = makeSyntheticThrow(rear);
    const events = standardEvents(clip).filter((e) => e.type !== "max-reach-back");
    events.push(ev("max-reach-back", clip.truth.reachBackFrame, clip.fps, "estimated", 200));
    expect(measure(clip, events)("shoulder-arm-angle-pull-median")!.quality).toBe("low");
  });

  it("without release it ends 0.15 s after the power pocket; without either it is insufficient", () => {
    const clip = makeSyntheticThrow(rear);
    const noRelease = standardEvents(clip).filter((e) => e.type !== "release");
    const m = measure(clip, noRelease)("shoulder-arm-angle-pull-median")!;
    expect(m.frameRange![1]).toBe(clip.truth.powerPocketFrame! + Math.round(WINDOW_PARAMS.pullAfterPocketS * clip.fps));
    expect(reasons(m)).toMatch(/after the power pocket \(release isn't marked\)/);
    const none = measure(clip, noRelease.filter((e) => e.type !== "power-pocket"))("shoulder-arm-angle-pull-median")!;
    expect(none.value).toBeNull();
    expect(reasons(none)).toMatch(/mark release/);
  });

  it("side view: capped at low with the side-view reason", () => {
    const m = run({ view: "side", pocketArm: true }).get("shoulder-arm-angle-pull-median")!;
    expect(m.quality).toBe("low");
    expect(reasons(m)).toContain(SIDE_VIEW_ARM_ANGLE_REASON);
  });

  it("hidden frames are skipped, never filled; too many hidden → insufficient", () => {
    const clip = makeSyntheticThrow({ ...rear, visibility: (i, k) => (k === LM.rightElbow && i % 2 === 0 ? 0.3 : 0.95) });
    const m = measure(clip, standardEvents(clip))("shoulder-arm-angle-pull-median")!;
    expect(m.quality).toBe("low");
    expect(reasons(m)).toMatch(/usable in only \d+ of \d+ frames/);
    const gone = makeSyntheticThrow({ ...rear, visibility: (_i, k) => (k === LM.rightElbow ? 0.3 : 0.95) });
    expect(measure(gone, standardEvents(gone))("shoulder-arm-angle-pull-median")!.value).toBeNull();
  });

  /** Redraw the throwing elbow so the shoulder–arm angle follows `deg(i)` exactly (square units). */
  function setShoulderArmAngle(c: SyntheticClip, deg: (i: number) => number) {
    const lm = setupLandmarks(c.setup);
    c.frames.forEach((f, i) => {
      const l = f.landmarks;
      if (!l) return;
      const A = sq(c, l[lm.arm.shoulder]!), O = sq(c, l[lm.offArm.shoulder]!);
      const len = Math.hypot(O.X - A.X, O.Y - A.Y);
      const ux = (O.X - A.X) / len, uy = (O.Y - A.Y) / len;
      const th = (deg(i) * Math.PI) / 180;
      const cand = [1, -1].map((sgn) => ({ X: A.X + 0.15 * (ux * Math.cos(sgn * th) - uy * Math.sin(sgn * th)), Y: A.Y + 0.15 * (ux * Math.sin(sgn * th) + uy * Math.cos(sgn * th)) }));
      const e = cand[0]!.Y >= cand[1]!.Y ? cand[0]! : cand[1]!;
      l[lm.arm.elbow] = { ...l[lm.arm.elbow]!, x: e.X / c.aspect, y: e.Y };
    });
  }

  it("±2 frames of full reach-back or release error barely change a plateau-shaped pull (as the owner's model says it should look)", () => {
    const clip = makeSyntheticThrow({ view: "rear", targetDirection: "away-from-camera" });
    setShoulderArmAngle(clip, (i) => 100 + 4 * Math.sin(i / 2));
    const median = (s: Shift) => value(measure(clip, standardEvents(clip, s))("shoulder-arm-angle-pull-median"));
    const share = (s: Shift) => value(measure(clip, standardEvents(clip, s))("shoulder-arm-angle-pull-in-range"));
    const m0 = median({});
    expect(Math.abs(m0 - 100)).toBeLessThan(4);
    expect(share({})).toBe(1);
    for (const t of ["max-reach-back", "release"] as const)
      for (const d of SHIFTS) {
        expect(Math.abs(median({ [t]: d }) - m0)).toBeLessThan(2);
        expect(share({ [t]: d })).toBe(1);
      }
  });

  it("even on the cartoon's fast-sweeping arm, the window moves less than half as much as the single-frame value", () => {
    const o: SyntheticOptions = { view: "side", pocketArm: true };
    const win0 = value(run(o).get("shoulder-arm-angle-pull-median"));
    const one0 = value(run(o).get("shoulder-arm-angle-power-pocket"));
    let win = 0, one = 0;
    for (const d of SHIFTS) {
      for (const t of ["max-reach-back", "release"] as const) win = Math.max(win, Math.abs(value(run(o, { [t]: d }).get("shoulder-arm-angle-pull-median")) - win0));
      one = Math.max(one, Math.abs(value(run(o, { "power-pocket": d }).get("shoulder-arm-angle-power-pocket")) - one0));
    }
    expect(win).toBeLessThan(one / 2);
    // The share of frames past 90° doesn't move at all here.
    for (const d of SHIFTS) expect(value(run(o, { release: d }).get("shoulder-arm-angle-pull-in-range"))).toBe(value(run(o).get("shoulder-arm-angle-pull-in-range")));
  });
});

// ------------------------------------------------------------------------------------------------
describe("elbow-ahead-share-pull (side)", () => {
  /** Move the throwing elbow `back` square units behind the shoulder midpoint in frames where pred(i). */
  function elbowBehind(c: SyntheticClip, pred: (i: number) => boolean, back = 0.05) {
    const lm = setupLandmarks(c.setup);
    const dir = c.setup.targetDirection === "image-left" ? -1 : 1;
    c.frames.forEach((f, i) => {
      const l = f.landmarks;
      if (!l || !pred(i)) return;
      const cx = (l[LM.leftShoulder]!.x + l[LM.rightShoulder]!.x) / 2;
      l[lm.arm.elbow] = { ...l[lm.arm.elbow]!, x: cx - (dir * back) / c.aspect };
    });
  }

  it.each(["image-right", "image-left"] as const)("pocket arm: the elbow leads the chest in the whole late pull (target %s)", (targetDirection) => {
    const m = run({ view: "side", pocketArm: true, targetDirection }).get("elbow-ahead-share-pull")!;
    expect(m.value).toBe(1);
    expect(m.kind).toBe("measured-2d");
  });

  it("an elbow drawn behind the chest is counted, with the longest stretch behind", () => {
    const clip = makeSyntheticThrow({ view: "side", pocketArm: true });
    const w = latePullBounds(clip.truth.reachBackFrame, clip.truth.releaseFrame);
    elbowBehind(clip, (i) => i >= w.from && i < w.from + 6);
    const m = measure(clip, standardEvents(clip))("elbow-ahead-share-pull")!;
    expect(value(m)).toBeCloseTo(1 - 6 / (w.to - w.from + 1), 6);
    expect(reasons(m)).toMatch(/longest stretch behind lasted 6 frames/);
  });

  it("needs a left/right target direction", () => {
    const clip = makeSyntheticThrow({ view: "side", pocketArm: true });
    const get = (s: typeof clip.setup) => computeMeasurementsWithOptions(clip.frames, s, clip.fps, standardEvents(clip), { aspect: clip.aspect }).find((m) => m.id === "elbow-ahead-share-pull")!;
    expect(get({ ...clip.setup, targetDirection: "away-from-camera" }).value).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------------
describe("brace window (plant → 150 ms)", () => {
  /** Slide the plant ankle (and heel/toe) forward by `rate` square units per second from plant on. */
  function slidePlant(c: SyntheticClip, rate: number) {
    const lm = setupLandmarks(c.setup);
    c.frames.forEach((f, i) => {
      const l = f.landmarks;
      if (!l || i < c.truth.plantFrame) return;
      const dx = (rate * (i - c.truth.plantFrame)) / c.fps / c.aspect;
      for (const k of [lm.plant.ankle, lm.plant.heel, lm.plant.toe]) l[k] = { ...l[k]!, x: l[k]!.x + dx };
    });
  }

  it("a planted foot doesn't slide; a sliding one gives the distance between the first and last frames of the window", () => {
    expect(value(run({ view: "side" }).get("plant-foot-slide-early"))).toBeCloseTo(0, 6);
    const clip = makeSyntheticThrow({ view: "side" });
    slidePlant(clip, 0.4);
    const m = measure(clip, standardEvents(clip))("plant-foot-slide-early")!;
    const w = braceWindowBounds(clip.truth.plantFrame, clip.frames.length, clip.fps)!;
    const mid = (a: number) => a + (w.group - 1) / 2; // median of a linear run = its middle frame
    const expected = (0.4 * (mid(w.to - w.group + 1) - mid(w.from))) / clip.fps / bodyHeightScale(clip.frames, clip.aspect)!.value;
    expect(value(m)).toBeCloseTo(expected, 6);
    expect(m.frameRange).toEqual([w.from, w.to]);
  });

  it("±2 frames of plant error: a still foot stays at zero and a steadily sliding foot gives the same value", () => {
    for (const d of SHIFTS) expect(value(run({ view: "side" }, { "plant-foot-contact": d }).get("plant-foot-slide-early"))).toBeCloseTo(0, 6);
    const clip = makeSyntheticThrow({ view: "side" });
    slidePlant(clip, 0.4);
    const base = value(measure(clip, standardEvents(clip))("plant-foot-slide-early"));
    for (const d of [1, 2]) expect(value(measure(clip, standardEvents(clip, { "plant-foot-contact": d }))("plant-foot-slide-early"))).toBeCloseTo(base, 6);
  });

  it.each([
    [-100, -1],
    [100, 1],
  ])("plant-foot-turn-early (rear): a foot turning %s°/s gives the right sign (+ = toe toward the target)", (rate, sign) => {
    const P = 0.9;
    const o: SyntheticOptions = { view: "rear", targetDirection: "away-from-camera", plantFootAngleDeg: (t) => (t < P ? 95 : 95 - rate * (t - P)) };
    const { clip, get } = run(o);
    const w = braceWindowBounds(clip.truth.plantFrame, clip.frames.length, clip.fps)!;
    const mid = (a: number) => a + (w.group - 1) / 2;
    const expected = (rate * (mid(w.to - w.group + 1) - mid(w.from))) / clip.fps;
    const m = get("plant-foot-turn-early")!;
    expect(value(m)).toBeCloseTo(expected, 4);
    expect(Math.sign(value(m))).toBe(sign);
    expect(m.kind).toBe("estimate");
    expect(m.quality).toBe("moderate");
    // A steady turn: ±2 frames of plant error give the same value.
    for (const d of [1, 2]) expect(value(run(o, { "plant-foot-contact": d }).get("plant-foot-turn-early"))).toBeCloseTo(expected, 4);
  });

  it("plant-knee-give-early matches the drawn knee and barely moves with ±2 frames of plant error (unlike the single-frame change)", () => {
    const { clip, get } = run({ view: "side" });
    const w = braceWindowBounds(clip.truth.plantFrame, clip.frames.length, clip.fps)!;
    const ref = windowStats(clip.truth.plantKneeDeg, w.from, w.from + w.group - 1)!.median;
    const low = windowStats(rollingMedian3(clip.truth.plantKneeDeg), w.from, w.to)!.min;
    expect(value(get("plant-knee-give-early"))).toBeCloseTo(low - ref, 3);
    let win = 0, single = 0;
    const w0 = value(get("plant-knee-give-early")), s0 = value(get("plant-knee-flex-change"));
    for (const d of SHIFTS) {
      const g = run({ view: "side" }, { "plant-foot-contact": d }).get;
      win = Math.max(win, Math.abs(value(g("plant-knee-give-early")) - w0));
      single = Math.max(single, Math.abs(value(g("plant-knee-flex-change")) - s0));
    }
    expect(win).toBeLessThan(2.5);
    expect(single).toBeGreaterThan(3 * win);
  });

  it("works at 30 fps (two-frame groups) and needs a plant", () => {
    expect(run({ view: "side", fps: 30 }).get("plant-knee-give-early")!.value).not.toBeNull();
    const clip = makeSyntheticThrow({ view: "side" });
    expect(measure(clip, [ev("release", clip.truth.releaseFrame, clip.fps)])("plant-foot-slide-early")!.value).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------------
describe("head-sway-throw", () => {
  it("is the range of the head's position plant → release: at least the plant→release drift, and close to it for a steady drift", () => {
    const { get } = run({ view: "side" });
    const sway = value(get("head-sway-throw")), drift = Math.abs(value(get("head-drift")));
    expect(sway).toBeGreaterThanOrEqual(drift - 1e-9);
    expect(sway / drift).toBeLessThan(1.1);
  });

  it("±2 frames of plant or release error change it by under 15% even though the head moves fastest at those edges", () => {
    const base = value(run({ view: "side" }).get("head-sway-throw"));
    for (const t of ["plant-foot-contact", "release"] as const)
      for (const d of SHIFTS) expect(Math.abs(value(run({ view: "side" }, { [t]: d }).get("head-sway-throw")) - base) / base).toBeLessThan(0.15);
  });

  it("without release it uses plant → plant + 0.35 s and says so", () => {
    const clip = makeSyntheticThrow({ view: "side" });
    const m = measure(clip, [ev("plant-foot-contact", clip.truth.plantFrame, clip.fps)])("head-sway-throw")!;
    expect(m.frameRange).toEqual([clip.truth.plantFrame, clip.truth.plantFrame + Math.round(0.35 * clip.fps)]);
    expect(reasons(m)).toMatch(/Release isn't marked/);
  });

  it("a mostly hidden head gives no value (gaps are not filled)", () => {
    const clip = makeSyntheticThrow({ view: "side", visibility: (_i, k, t) => (k === LM.nose && t > 0.85 ? 0.2 : 0.95) });
    expect(measure(clip, standardEvents(clip))("head-sway-throw")!.value).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------------
describe("follow-through-sway", () => {
  /** Add a sideways sine sway of amplitude A (square units, period 0.2 s) to the head after release. */
  function swayHead(c: SyntheticClip, A: number) {
    c.frames.forEach((f: PoseFrame, i) => {
      const l = f.landmarks;
      if (!l || i <= c.truth.releaseFrame) return;
      const t = (i - c.truth.releaseFrame) / c.fps;
      l[LM.nose] = { ...l[LM.nose]!, x: l[LM.nose]!.x + (A * Math.sin((2 * Math.PI * t) / 0.2)) / c.aspect };
    });
  }

  it("a still finish reads near zero; a swaying head reads its full range", () => {
    expect(value(run({ view: "side", durationS: 1.8 }).get("follow-through-sway"))).toBeLessThan(0.01);
    const clip = makeSyntheticThrow({ view: "side", durationS: 1.8 });
    swayHead(clip, 0.03);
    const m = measure(clip, standardEvents(clip))("follow-through-sway")!;
    const bh = bodyHeightScale(clip.frames, clip.aspect)!.value;
    expect(Math.abs(value(m) - 0.06 / bh) / (0.06 / bh)).toBeLessThan(0.1);
    expect(m.frameRange![0]).toBe(clip.truth.releaseFrame + Math.round(WINDOW_PARAMS.followStartS * clip.fps));
    // ±2 frames of release error barely change it.
    for (const d of SHIFTS) expect(Math.abs(value(measure(clip, standardEvents(clip, { release: d }))("follow-through-sway")) - value(m)) / value(m)).toBeLessThan(0.05);
  });

  it("starts at a hand-marked follow-through when there is one", () => {
    const clip = makeSyntheticThrow({ view: "side", durationS: 1.8 });
    const f = clip.truth.releaseFrame + 10;
    const m = measure(clip, standardEvents(clip, {}, [ev("follow-through", f, clip.fps)]))("follow-through-sway")!;
    expect(m.frameRange![0]).toBe(f);
    expect(reasons(m)).toMatch(/marked follow-through/);
  });

  it("is insufficient when the clip ends too soon after release", () => {
    const m = run({ view: "side", durationS: 1.3 }).get("follow-through-sway")!;
    expect(m.value).toBeNull();
    expect(reasons(m)).toMatch(/ends too soon after release/);
  });
});

// ------------------------------------------------------------------------------------------------
describe("reach-back-hold-time is anchored on the local peak", () => {
  it.each([0, 0.1])("±2 frames of full reach-back error change the hold (held %s s) by at most one frame", (reachBackHoldS) => {
    const o: SyntheticOptions = { view: "side", reachBackHoldS };
    const { clip, get } = run(o);
    const base = value(get("reach-back-hold-time"));
    for (const d of SHIFTS) expect(Math.abs(value(run(o, { "max-reach-back": d }).get("reach-back-hold-time")) - base)).toBeLessThanOrEqual(1000 / clip.fps + 1e-9);
  });
});
