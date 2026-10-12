import { beforeEach, describe, expect, it, vi } from "vitest";
import { THROW_EVENT_TYPES, type DetectedEvent } from "../../../core/events/types";
import type { PoseFrame } from "../../../core/pose/types";

const detectEvents = vi.fn();
const computeMeasurements = vi.fn();
const computeIntervals = vi.fn();
const runCoaching = vi.fn();
vi.mock("../../../core/events/detect", () => ({ detectEventsWithOptions: (...a: unknown[]) => detectEvents(...a) }));
vi.mock("../../../core/measurements/compute", () => ({
  computeMeasurementsWithOptions: (...a: unknown[]) => computeMeasurements(...a),
  computeIntervalsWithOptions: (...a: unknown[]) => computeIntervals(...a),
}));
vi.mock("../../../core/coaching/engine", () => ({ runCoaching: (...a: unknown[]) => runCoaching(...a) }));

const { analysisReducer, initialAnalysisState, hasAutoAlternative } = await import("./analysisState");

const frames: PoseFrame[] = Array.from({ length: 60 }, (_, i) => ({ frameIndex: i, timeMs: (i * 1000) / 30, landmarks: null }));
const autoPlant: DetectedEvent = {
  type: "plant-foot-contact", status: "auto", frame: 20, timeMs: 666.7, uncertaintyMs: 33, confidence: "moderate", note: "auto", detectorVersion: "plant-foot-v1",
};

beforeEach(() => {
  detectEvents.mockReset().mockReturnValue([autoPlant]);
  computeMeasurements.mockReset().mockReturnValue([]);
  computeIntervals.mockReset().mockReturnValue([]);
  runCoaching.mockReset().mockReturnValue({ observations: [], recommendations: [], limitations: [] });
});

function confirmed(fps = 30) {
  return analysisReducer(initialAnalysisState(), { type: "setFps", fps });
}

describe("analysisReducer", () => {
  it("always holds one event per type", () => {
    const s = initialAnalysisState();
    expect(s.events).toHaveLength(THROW_EVENT_TYPES.length);
    expect(s.events.every((e) => e.status === "not-detected")).toBe(true);
  });

  it("sets a manual event with half-frame uncertainty and recomputes", () => {
    let s = confirmed(30);
    computeIntervals.mockClear();
    runCoaching.mockClear();
    s = analysisReducer(s, { type: "setEventFrame", eventType: "release", frame: 45 });
    const rel = s.events.find((e) => e.type === "release")!;
    expect(rel).toMatchObject({ status: "manual", frame: 45, detectorVersion: "manual", confidence: "high" });
    expect(rel.timeMs).toBeCloseTo(1500);
    expect(rel.uncertaintyMs).toBeCloseTo(1000 / 30 / 2);
    expect(computeIntervals).toHaveBeenCalledTimes(1);
    expect(computeIntervals.mock.calls[0]![0]).toContainEqual(rel);
    expect(runCoaching).toHaveBeenCalledTimes(1);
    expect(s.dirty).toBe(true);
  });

  it("ignores event edits before fps is confirmed", () => {
    const s0 = initialAnalysisState();
    expect(analysisReducer(s0, { type: "setEventFrame", eventType: "release", frame: 3 })).toBe(s0);
  });

  it("runs detection on pose results and keeps user-marked events", () => {
    let s = confirmed(30);
    s = analysisReducer(s, { type: "setEventFrame", eventType: "release", frame: 45 });
    detectEvents.mockReturnValue([autoPlant, { ...autoPlant, type: "release", frame: 40 }]);
    s = analysisReducer(s, { type: "setPoseResult", frames, modelUsed: "full" });
    expect(detectEvents).toHaveBeenCalledWith(frames, s.setup, 30, expect.objectContaining({ manualEvents: expect.any(Array) }));
    expect(s.events.find((e) => e.type === "plant-foot-contact")).toMatchObject({ status: "auto", frame: 20 });
    expect(s.events.find((e) => e.type === "release")).toMatchObject({ status: "manual", frame: 45 });
    expect(computeMeasurements).toHaveBeenLastCalledWith(frames, s.setup, 30, s.events, expect.any(Object));
  });

  it("clear and revert-to-auto", () => {
    let s = analysisReducer(confirmed(30), { type: "setPoseResult", frames, modelUsed: "full" });
    s = analysisReducer(s, { type: "clearEvent", eventType: "plant-foot-contact" });
    expect(s.events.find((e) => e.type === "plant-foot-contact")).toMatchObject({ status: "not-detected", frame: null, detectorVersion: "manual" });
    expect(hasAutoAlternative(s, "plant-foot-contact")).toBe(true);
    // A cleared event survives a setup change (re-detection).
    s = analysisReducer(s, { type: "setSetup", setup: { handedness: "left" } });
    expect(s.events.find((e) => e.type === "plant-foot-contact")!.frame).toBeNull();
    s = analysisReducer(s, { type: "resetEvent", eventType: "plant-foot-contact" });
    expect(s.events.find((e) => e.type === "plant-foot-contact")).toMatchObject({ status: "auto", frame: 20 });
  });

  it("re-runs detection when the setup changes", () => {
    let s = analysisReducer(confirmed(30), { type: "setPoseResult", frames, modelUsed: "full" });
    detectEvents.mockClear();
    s = analysisReducer(s, { type: "setSetup", setup: { style: "forehand" } });
    expect(detectEvents).toHaveBeenCalledTimes(1);
    expect(s.setup.style).toBe("forehand");
  });

  it("changing fps drops pose data and remaps manual events to the same moment", () => {
    let s = analysisReducer(confirmed(30), { type: "setPoseResult", frames, modelUsed: "full" });
    s = analysisReducer(s, { type: "setEventFrame", eventType: "release", frame: 10 });
    s = analysisReducer(s, { type: "setFps", fps: 240 });
    expect(s.frames).toHaveLength(0);
    expect(s.events.find((e) => e.type === "plant-foot-contact")!.status).toBe("not-detected");
    const rel = s.events.find((e) => e.type === "release")!;
    expect(rel.frame).toBe(84); // (10.5 / 30) s × 240
    expect(rel.uncertaintyMs).toBeCloseTo(500 / 240);
  });

  it("survives core modules throwing", () => {
    computeMeasurements.mockImplementation(() => {
      throw new Error("boom");
    });
    const s = confirmed(30);
    expect(s.derivationErrors[0]).toMatch(/boom/);
    expect(s.measurements).toEqual([]);
  });

  it("load completes partial events and is not dirty", () => {
    const s = analysisReducer(initialAnalysisState(), {
      type: "load",
      setup: { style: "backhand", handedness: "left", view: "rear", targetDirection: "away-from-camera" },
      fps: 120,
      frames,
      events: [{ ...autoPlant, status: "manual", detectorVersion: "manual" }],
      modelUsed: "full",
    });
    expect(s.events).toHaveLength(THROW_EVENT_TYPES.length);
    expect(s.fps).toBe(120);
    expect(s.dirty).toBe(false);
    expect(s.events[1]).toMatchObject({ type: "plant-foot-contact", status: "manual" });
  });
});
