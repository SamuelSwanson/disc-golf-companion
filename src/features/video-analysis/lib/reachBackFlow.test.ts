// End to end with the real core modules (no mocks): detection → measurement → review moment,
// and how hand edits flow through the reducer.
import { describe, expect, it } from "vitest";
import { makeSyntheticThrow } from "../../../core/events/testing/syntheticThrow";
import { buildReviewMoments } from "../../../core/review/build";
import { analysisReducer, initialAnalysisState, hasAutoAlternative, type AnalysisState } from "./analysisState";

const clip = makeSyntheticThrow();

function loaded(): AnalysisState {
  let s = analysisReducer(initialAnalysisState(clip.setup), { type: "setFps", fps: clip.fps });
  s = analysisReducer(s, { type: "setPoseResult", frames: clip.frames, modelUsed: "full", aspect: clip.aspect });
  return analysisReducer(s, { type: "setEventFrame", eventType: "release", frame: clip.truth.releaseFrame });
}

const ev = (s: AnalysisState, t: string) => s.events.find((e) => e.type === t)!;
const rbMeasurement = (s: AnalysisState) => s.measurements.find((m) => m.id === "reach-back-wrist-distance")!;
const rbMoment = (s: AnalysisState) =>
  buildReviewMoments({ setup: s.setup, fps: s.fps!, frames: s.frames, events: s.events, measurements: s.measurements, coaching: s.coaching }).find(
    (m) => m.phase === "reach-back",
  )!;

describe("full reach-back end to end", () => {
  it("is estimated just after plant, and the measurement and moment use that frame", () => {
    const s = loaded();
    const e = ev(s, "max-reach-back");
    expect(e.status).toBe("estimated");
    expect(Math.abs((e.frame as number) - clip.truth.reachBackFrame)).toBeLessThanOrEqual(1);
    expect(rbMeasurement(s).frameRange).toEqual([e.frame, e.frame]);
    expect(rbMoment(s).frame).toBe(e.frame);
  });

  it("Set → measurement, flags and moment follow the hand mark; Reset → back to the estimate; Clear → not marked", () => {
    const auto = loaded();
    const autoFrame = ev(auto, "max-reach-back").frame as number;
    const mark = clip.truth.plantFrame - 12;

    const set = analysisReducer(auto, { type: "setEventFrame", eventType: "max-reach-back", frame: mark });
    expect(ev(set, "max-reach-back")).toMatchObject({ status: "manual", frame: mark });
    expect(rbMeasurement(set).frameRange).toEqual([mark, mark]);
    expect(rbMeasurement(set).value).not.toBe(rbMeasurement(auto).value);
    expect(rbMoment(set)).toMatchObject({ frame: mark, eventStatus: "manual" });
    expect(hasAutoAlternative(set, "max-reach-back")).toBe(true);
    // Re-detection (e.g. a setup change) keeps the hand mark.
    const resetup = analysisReducer(set, { type: "setSetup", setup: { style: clip.setup.style } });
    expect(ev(resetup, "max-reach-back")).toMatchObject({ status: "manual", frame: mark });

    const reset = analysisReducer(set, { type: "resetEvent", eventType: "max-reach-back" });
    expect(ev(reset, "max-reach-back")).toMatchObject({ status: "estimated", frame: autoFrame });
    expect(rbMoment(reset).frame).toBe(autoFrame);
    expect(hasAutoAlternative(reset, "max-reach-back")).toBe(false);

    const cleared = analysisReducer(set, { type: "clearEvent", eventType: "max-reach-back" });
    expect(ev(cleared, "max-reach-back")).toMatchObject({ status: "not-detected", frame: null });
    expect(rbMoment(cleared).frame).toBeNull();
    // Clearing means "no full reach-back": the measurement doesn't fall back to its own search.
    expect(rbMeasurement(cleared)).toMatchObject({ value: null, quality: "insufficient", frameRange: null });
    expect(rbMeasurement(cleared).qualityReasons[0]).toBe("Full reach-back was cleared.");
    expect(rbMeasurement(analysisReducer(cleared, { type: "resetEvent", eventType: "max-reach-back" })).value).toBe(rbMeasurement(auto).value);
    expect(hasAutoAlternative(cleared, "max-reach-back")).toBe(true);
  });

  it("moving the plant re-anchors the full reach-back estimate; resetting the plant re-anchors it again", () => {
    const s = loaded();
    const before = ev(s, "max-reach-back").frame as number;
    const moved = analysisReducer(s, { type: "setEventFrame", eventType: "plant-foot-contact", frame: clip.truth.plantFrame - 20 });
    // Window now ends at plant − 20 + 0.35 s or at arm acceleration; the estimate stays within it.
    expect(ev(moved, "max-reach-back").frame as number).toBeLessThanOrEqual(clip.truth.plantFrame - 20 + Math.round(0.35 * clip.fps));
    const back = analysisReducer(moved, { type: "resetEvent", eventType: "plant-foot-contact" });
    expect(ev(back, "max-reach-back").frame).toBe(before);
  });

  it("an old saved record without the event type gets the automatic estimate on load", () => {
    const s = loaded();
    const oldEvents = s.events.filter((e) => e.type !== "max-reach-back");
    const l = analysisReducer(initialAnalysisState(), {
      type: "load", setup: s.setup, fps: clip.fps, frames: clip.frames, events: oldEvents, modelUsed: "full", aspect: clip.aspect,
    });
    expect(ev(l, "max-reach-back").status).toBe("estimated");
    expect(ev(l, "release")).toMatchObject({ status: "manual", frame: clip.truth.releaseFrame });
    expect(l.dirty).toBe(false);
  });
});
