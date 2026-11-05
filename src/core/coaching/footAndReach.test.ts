import { describe, expect, it } from "vitest";
import { getDrill } from "../../content/drills";
import { THROW_EVENT_TYPES, type DetectedEvent, type ThrowEventType } from "../events/types";
import { MEASUREMENT_CATALOG, type MeasurementId } from "../measurements/catalog";
import type { Measurement, Quality } from "../measurements/types";
import type { CameraView, ThrowSetup } from "../pose/types";
import { runCoaching } from "./engine";

const VERDICT = /\b(good|bad|perfect|correct form)\b/i;

function m(id: MeasurementId, value: number, quality: Quality, view: CameraView, frameRange: [number, number] = [40, 46]): Measurement {
  const c = MEASUREMENT_CATALOG[id];
  return { id, label: c.label, value, unit: c.unit, kind: "estimate", quality, qualityReasons: ["test"], methodId: "test", view, frameRange };
}

function events(fps: number): DetectedEvent[] {
  const at: Partial<Record<ThrowEventType, number>> = { "plant-foot-contact": 40, "max-reach-back": 43, release: 60 };
  return THROW_EVENT_TYPES.map((type) => {
    const f = at[type];
    return f === undefined
      ? { type, status: "not-detected", frame: null, timeMs: null, uncertaintyMs: 0, confidence: "low", note: "", detectorVersion: "t" }
      : { type, status: "manual", frame: f, timeMs: (f * 1000) / fps, uncertaintyMs: 500 / fps, confidence: "high", note: "", detectorVersion: "manual" };
  });
}

const setup = (view: CameraView, style: ThrowSetup["style"] = "backhand"): ThrowSetup => ({
  style,
  handedness: "right",
  view,
  targetDirection: view === "side" ? "image-right" : "away-from-camera",
});

const obsOf = (r: ReturnType<typeof runCoaching>, id: string) => r.observations.find((o) => o.ruleId === id);

describe("plant-foot-open", () => {
  it("fires below 70° with the owner's wording (possible at moderate quality, rear view)", () => {
    const r = runCoaching({ setup: setup("rear"), fps: 120, events: events(120), measurements: [m("plant-foot-angle-at-plant", 55, "moderate", "rear")] });
    const o = obsOf(r, "plant-foot-open")!;
    expect(o.confidence).toBe("possible");
    expect(o.explanation).toContain("Your plant foot looks turned toward the target (about 55°).");
    expect(o.explanation).toContain("roughly perpendicular to the target line or the toe turned slightly away");
    expect(o.explanation).not.toMatch(VERDICT);
    expect(r.recommendations.map((x) => x.drillId)).toContain("closed-plant-step-throughs");
  });

  it("does not fire for a perpendicular or closed foot", () => {
    for (const v of [85, 90, 100]) {
      const r = runCoaching({ setup: setup("rear"), fps: 120, events: events(120), measurements: [m("plant-foot-angle-at-plant", v, "moderate", "rear")] });
      expect(obsOf(r, "plant-foot-open")).toBeUndefined();
    }
  });

  it("side view: low quality gives the uncertain wording plus the side-view caveat", () => {
    const r = runCoaching({ setup: setup("side"), fps: 120, events: events(120), measurements: [m("plant-foot-angle-at-plant", 45, "low", "side")] });
    const o = obsOf(r, "plant-foot-open")!;
    expect(o.confidence).toBe("insufficient-evidence");
    expect(o.explanation).toMatch(/couldn't show the foot's direction clearly/);
    expect(o.explanation).toMatch(/how long the foot looks/);
    expect(o.explanation).not.toMatch(VERDICT);
  });

  it("is backhand-only", () => {
    const r = runCoaching({ setup: setup("rear", "forehand"), fps: 120, events: events(120), measurements: [m("plant-foot-angle-at-plant", 40, "moderate", "rear")] });
    expect(obsOf(r, "plant-foot-open")).toBeUndefined();
  });
});

describe("plant-foot-spins-open", () => {
  it("fires above 30° of turn in a rear view", () => {
    const r = runCoaching({ setup: setup("rear"), fps: 120, events: events(120), measurements: [m("plant-foot-rotation-after-plant", 42, "moderate", "rear", [40, 60])] });
    const o = obsOf(r, "plant-foot-spins-open")!;
    expect(o.explanation).toContain("turned about 42° toward the target");
    expect(o.explanation).not.toMatch(VERDICT);
  });
});

describe("reach-back-drag", () => {
  const hold = (v: number, q: Quality) => m("reach-back-hold-time", v, q, "side", [42, 63]);

  it("fires above 120 ms with the owner's wording and links the spring-back drill", () => {
    const r = runCoaching({ setup: setup("side"), fps: 120, events: events(120), measurements: [hold(180, "high")] });
    const o = obsOf(r, "reach-back-drag")!;
    expect(o.confidence).toBe("possible"); // technique rules are capped at "possible"
    expect(o.explanation).toContain("Your arm stayed near full reach-back for about 180 ms.");
    expect(o.explanation).toContain("reaching back for only a split second and letting it spring forward");
    expect(o.explanation).not.toMatch(VERDICT);
    expect(r.recommendations.map((x) => x.drillId)).toEqual(["spring-back-rhythm", "bounce-back-swings"]);
    expect(getDrill("spring-back-rhythm")!.relatedMeasurementIds).toContain("reach-back-hold-time");
  });

  it("does not fire at 90 ms, and is too uncertain to interpret at 30 fps", () => {
    expect(obsOf(runCoaching({ setup: setup("side"), fps: 120, events: events(120), measurements: [hold(90, "high")] }), "reach-back-drag")).toBeUndefined();
    const low = runCoaching({ setup: setup("side"), fps: 30, events: events(30), measurements: [hold(200, "low")] });
    expect(obsOf(low, "reach-back-drag")!.confidence).toBe("insufficient-evidence");
  });

  it("60 fps hold time is capped by the frame rate (possible, never supported)", () => {
    const r = runCoaching({ setup: setup("side"), fps: 60, events: events(60), measurements: [hold(200, "high")] });
    expect(obsOf(r, "reach-back-drag")!.confidence).toBe("possible");
  });
});
