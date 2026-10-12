import { describe, expect, it } from "vitest";
import { runCoaching } from "../coaching/engine";
import { THROW_EVENT_TYPES, type DetectedEvent, type ThrowEventType } from "../events/types";
import { MEASUREMENT_CATALOG, type MeasurementId } from "../measurements/catalog";
import type { Measurement, Quality } from "../measurements/types";
import { setupLandmarks } from "../pose/sides";
import type { CameraView, ThrowSetup } from "../pose/types";
import { annotationsAtFrame, buildReviewMoments, footAngleWords } from "./build";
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
    expect(plant.details).toContain("Plant foot about 85° to the target line — roughly perpendicular (as seen by the camera). Medium confidence.");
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
    expect(footAngleWords(105)).toMatch(/closed/);
    expect(footAngleWords(90)).toBe("roughly perpendicular");
    expect(footAngleWords(60)).toMatch(/open/);
  });
});

describe("full reach-back card: hold time span", () => {
  const rb = (ms: number, range: [number, number]) => [m("reach-back-wrist-distance", 0.3, "side", [45, 45], "high"), m("reach-back-hold-time", ms, "side", range, "high")];

  it("shows the hold time and span, and highlights the arm only within the span", () => {
    const moments = buildReviewMoments(input("side", rb(92, [42, 52])));
    const card = moments.find((x) => x.phase === "reach-back")!;
    expect(card.details).toContain("Full reach-back held for about 92 ms — a split second (frames 42–52).");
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
    expect(card.details).toContain("Full reach-back held for about 180 ms (frames 40–61).");
    expect(card.drillIds).toEqual(["spring-back-rhythm"]);
    expect(card.annotations.some((a) => a.kind === "marker" && a.text === "Held back")).toBe(true);
  });

  it("without a hold-time span the arm highlight follows the moment window as before", () => {
    const moments = buildReviewMoments(input("side", [m("reach-back-wrist-distance", 0.3, "side", [45, 45], "high")]));
    const card = moments.find((x) => x.phase === "reach-back")!;
    expect(card.annotations.find((a) => a.kind === "highlight")).not.toHaveProperty("frames");
    expect(annotationsAtFrame(moments, 51).some((a) => a.kind === "highlight")).toBe(false);
  });
});
