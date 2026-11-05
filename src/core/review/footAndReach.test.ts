import { describe, expect, it } from "vitest";
import { runCoaching } from "../coaching/engine";
import { THROW_EVENT_TYPES, type DetectedEvent, type ThrowEventType } from "../events/types";
import { MEASUREMENT_CATALOG, type MeasurementId } from "../measurements/catalog";
import type { Measurement, Quality } from "../measurements/types";
import { setupLandmarks } from "../pose/sides";
import type { CameraView, ThrowSetup } from "../pose/types";
import { annotationsAtFrame, buildReviewMoments, footAngleWords, REACH_BACK_SPLIT_SECOND_MS, reachBackHoldWords } from "./build";
import { IDEAL_RANGES } from "../measurements/idealRanges";
import type { ReviewInput } from "./types";

const VERDICT = /\b(good|bad|perfect|correct form)\b/i;

function m(id: MeasurementId, value: number, view: CameraView, frameRange: [number, number], quality: Quality = "moderate"): Measurement {
  const c = MEASUREMENT_CATALOG[id];
  return { id, label: c.label, value, unit: c.unit, kind: "estimate", quality, qualityReasons: ["test"], methodId: "test", view, frameRange };
}

function events(): DetectedEvent[] {
  const at: Partial<Record<ThrowEventType, number>> = { "plant-foot-contact": 40, "max-reach-back": 45, release: 70 };
  return THROW_EVENT_TYPES.map((type) => {
    const f = at[type];
    return f === undefined
      ? { type, status: "not-detected", frame: null, timeMs: null, uncertaintyMs: 0, confidence: "low", note: "", detectorVersion: "t" }
      : { type, status: "manual", frame: f, timeMs: (f * 1000) / 120, uncertaintyMs: 4, confidence: "high", note: "", detectorVersion: "manual" };
  });
}

function input(view: CameraView, measurements: Measurement[]): ReviewInput {
  const setup: ThrowSetup = { style: "backhand", handedness: "right", view, targetDirection: view === "side" ? "image-right" : "away-from-camera" };
  const ev = events();
  return {
    setup,
    fps: 120,
    frames: Array.from({ length: 120 }, (_, i) => ({ frameIndex: i, timeMs: (i * 1000) / 120, landmarks: null })),
    events: ev,
    measurements,
    coaching: runCoaching({ setup, fps: 120, events: ev, measurements }),
  };
}

const lm = setupLandmarks({ style: "backhand", handedness: "right", view: "rear", targetDirection: "away-from-camera" });

describe("plant card: foot angle", () => {
  it("states the angle in plain words and draws heel → toe plus a dashed perpendicular guide (rear view)", () => {
    const moments = buildReviewMoments(input("rear", [m("plant-foot-angle-at-plant", 85, "rear", [40, 52])]));
    const plant = moments.find((x) => x.phase === "plant")!;
    expect(plant.details).toContain(
      "Plant foot about 85° to the target line — roughly perpendicular (as seen by the camera). App target 80° to 115° — within the app's target range. Medium confidence.",
    );
    expect(plant.flag).toBe("nothing-flagged");
    expect(plant.annotations).toContainEqual({ kind: "segment", from: lm.plant.heel, to: lm.plant.toe, label: "85°", tone: "nothing-flagged" });
    expect(plant.annotations.find((a) => a.kind === "guide-line")).toMatchObject({ through: lm.plant.heel, angleDeg: 0 });
    expect([plant.headline, ...plant.details, plant.narration].join(" ")).not.toMatch(VERDICT);
  });

  it("flags an open foot with a 'Foot open' marker", () => {
    const plant = buildReviewMoments(input("rear", [m("plant-foot-angle-at-plant", 55, "rear", [40, 52])])).find((x) => x.phase === "plant")!;
    expect(plant.flag).toBe("worth-a-look");
    expect(plant.observationIds).toContain("plant-foot-open");
    expect(plant.annotations).toContainEqual({ kind: "marker", landmark: lm.plant.toe, text: "Foot open", tone: "worth-a-look" });
    expect(plant.details.join(" ")).toMatch(/toe turned toward the target \(open\)/);
    expect(plant.drillIds).toContain("closed-plant-step-throughs");
  });

  it("side view: no direction lines, just the foot highlighted", () => {
    const plant = buildReviewMoments(input("side", [m("plant-foot-angle-at-plant", 85, "side", [40, 52], "low")])).find((x) => x.phase === "plant")!;
    expect(plant.annotations.some((a) => a.kind === "segment" || a.kind === "guide-line")).toBe(false);
    expect(plant.annotations).toContainEqual({ kind: "highlight", landmarks: [lm.plant.ankle, lm.plant.heel, lm.plant.toe], tone: plant.flag });
  });

  it("plain words for the angle ranges", () => {
    // From the plant-foot-angle range: target 80–115°, watch 70–130°.
    expect(footAngleWords(105)).toBe("toe turned slightly away from the target (slightly closed)");
    expect(footAngleWords(90)).toBe("roughly perpendicular");
    expect(footAngleWords(80)).toBe("roughly perpendicular");
    expect(footAngleWords(75)).toBe("toe turned a little toward the target (slightly open)");
    expect(footAngleWords(60)).toBe("toe turned toward the target (open)");
    expect(footAngleWords(120)).toBe("toe turned away from the target (closed)");
    expect(footAngleWords(140)).toBe("toe turned well away from the target (very closed)");
  });

  it("the split-second hold limit comes from the ideal-positions table", () => {
    expect(REACH_BACK_SPLIT_SECOND_MS).toBe(IDEAL_RANGES["reach-back-hold"].target.max);
  });

  it("hold words follow the same bands as the target sentence", () => {
    const r = IDEAL_RANGES["reach-back-hold"];
    expect(reachBackHoldWords(r.target.max!)).toBe(" — a split second");
    expect(reachBackHoldWords(r.target.max! + 1)).toBe(" — a touch long");
    expect(reachBackHoldWords(r.watch.max!)).toBe(" — a touch long");
    expect(reachBackHoldWords(r.watch.max! + 1)).toBe(" — held too long");
  });
});

describe("window (multi-frame) values on the cards", () => {
  it("power pocket: shares as % of the late pull, with the target and band", () => {
    const inp = input("side", [m("shoulder-arm-angle-pull-in-range", 0.82, "side", [50, 70]), m("elbow-ahead-share-pull", 0.4, "side", [50, 70])]);
    const withPocket: ReviewInput = {
      ...inp,
      events: inp.events.map((e) => (e.type === "power-pocket" ? { ...e, status: "manual", frame: 62, timeMs: (62 * 1000) / 120, confidence: "high" } : e)),
    };
    const card = buildReviewMoments(withPocket).find((x) => x.phase === "power-pocket")!;
    expect(card.measurementIds).toEqual(expect.arrayContaining(["shoulder-arm-angle-pull-in-range", "elbow-ahead-share-pull"]));
    expect(card.details).toContain(
      "Upper arm at or past 90° to the chest line for 82% of the late pull (as seen by the camera). App target 80% or more — within the app's target range. Medium confidence.",
    );
    expect(card.details).toContain(
      "Throwing elbow ahead of your chest (toward the target) for 40% of the late pull. App target 80% or more — outside the app's watch range. Medium confidence.",
    );
  });

  it("plant: the brace window values, with provisional targets in % of height", () => {
    const card = buildReviewMoments(input("side", [m("plant-foot-slide-early", 0.04, "side", [41, 58]), m("plant-knee-give-early", -20, "side", [41, 58])])).find(
      (x) => x.phase === "plant",
    )!;
    expect(card.details).toContain(
      "Plant foot moved about 4% of your height in the first 150 ms after landing. App target 3% or less of your height (provisional) — just outside the target range (worth a look). Medium confidence.",
    );
    expect(card.details).toContain(
      "Plant knee bent about 20° more in the first 150 ms after landing. App target 0° or more (provisional) — outside the app's watch range. Medium confidence.",
    );
  });

  it("follow-through: shows the finish sway when measured, and stays 'nothing flagged' when it isn't", () => {
    const measured = buildReviewMoments(input("side", [m("follow-through-sway", 0.03, "side", [100, 148])])).find((x) => x.phase === "follow-through")!;
    expect(measured.details).toContain(
      "While holding the finish your head swayed about 3% of your height. App target 5% or less of your height (provisional) — within the app's target range. Medium confidence.",
    );
    const none = buildReviewMoments(input("side", [])).find((x) => x.phase === "follow-through")!;
    expect(none.flag).toBe("nothing-flagged");
    expect(none.details.join(" ")).toMatch(/couldn't measure your finish/);
  });
});

describe("full reach-back card: hold time span", () => {
  const rb = (ms: number, range: [number, number]) => [m("reach-back-wrist-distance", 0.3, "side", [45, 45], "high"), m("reach-back-hold-time", ms, "side", range, "high")];

  it("shows the hold time and span, and highlights the arm only within the span", () => {
    const moments = buildReviewMoments(input("side", rb(92, [42, 52])));
    const card = moments.find((x) => x.phase === "reach-back")!;
    expect(card.details).toContain("Full reach-back held for about 92 ms — a touch long (frames 42–52). App target 80 ms or less — just outside the target range (worth a look).");
    expect(card.measurementIds).toContain("reach-back-hold-time");
    const hl = card.annotations.find((a) => a.kind === "highlight")!;
    expect(hl).toMatchObject({ frames: [42, 52] });
    // Moment at frame 45 (window ±2): frame 51 is outside the window but inside the span.
    const at = (f: number) => annotationsAtFrame(moments, f).filter((a) => a.kind === "highlight" && "frames" in a && a.frames);
    expect(at(51)).toHaveLength(1);
    expect(at(42)).toHaveLength(1);
    expect(at(53)).toHaveLength(0);
    expect(at(41)).toHaveLength(0);
    expect([card.headline, ...card.details, card.narration].join(" ")).not.toMatch(VERDICT);
  });

  it("a long hold is flagged with the drag observation and a marker", () => {
    const card = buildReviewMoments(input("side", rb(180, [40, 61]))).find((x) => x.phase === "reach-back")!;
    expect(card.flag).toBe("worth-a-look");
    expect(card.observationIds).toContain("reach-back-drag");
    expect(card.details).toContain("Full reach-back held for about 180 ms — held too long (frames 40–61). App target 80 ms or less — outside the app's watch range.");
    expect(card.drillIds).toEqual(["spring-back-rhythm", "bounce-back-swings"]);
    expect(card.annotations.some((a) => a.kind === "marker" && a.text === "Held back")).toBe(true);
  });

  it("without a hold-time span the arm highlight follows the moment window as before", () => {
    const moments = buildReviewMoments(input("side", [m("reach-back-wrist-distance", 0.3, "side", [45, 45], "high")]));
    const card = moments.find((x) => x.phase === "reach-back")!;
    expect(card.annotations.find((a) => a.kind === "highlight")).not.toHaveProperty("frames");
    expect(annotationsAtFrame(moments, 51).some((a) => a.kind === "highlight")).toBe(false);
  });
});
