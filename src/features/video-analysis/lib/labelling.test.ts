import { describe, expect, it } from "vitest";
import { makeSyntheticThrow } from "../../../core/events/testing/syntheticThrow";
import { analysisReducer, initialAnalysisState, timingFpsOf, type AnalysisState } from "./analysisState";
import { labelRows, labelShortcutFor, nextUnconfirmed } from "./labelling";

/** A 240 fps synthetic throw stored as a phone would: file plays at 30 fps (8× slow motion). */
function slowMoState(): { s: AnalysisState; plant: number; pocket: number } {
  const clip = makeSyntheticThrow({ fps: 240, pocketArm: true });
  const frames = clip.frames.map((f) => ({ ...f, timeMs: f.timeMs * 8 }));
  const s = analysisReducer(initialAnalysisState(clip.setup), { type: "load", setup: clip.setup, fps: 30, captureFps: 240, frames, events: [], modelUsed: "full", aspect: clip.aspect });
  return { s, plant: clip.truth.plantFrame, pocket: clip.truth.powerPocketFrame as number };
}

describe("filmed-at fps in the analysis state", () => {
  it("times everything in real-world ms when the clip is slow motion", () => {
    const { s, plant } = slowMoState();
    expect(timingFpsOf(s)).toBe(240);
    const p = s.events.find((e) => e.type === "plant-foot-contact")!;
    expect(Math.abs((p.frame as number) - plant)).toBeLessThanOrEqual(1);
    expect(p.timeMs).toBeCloseTo(((p.frame as number) * 1000) / 240, 6); // not ×8
    expect(p.confidence).toBe("high"); // the 240 fps policy, not the 30 fps one
    const marked = analysisReducer(s, { type: "setEventFrame", eventType: "release", frame: 252 });
    const r = marked.events.find((e) => e.type === "release")!;
    expect(r.timeMs).toBeCloseTo((252 * 1000) / 240, 6); // the pose frame's file time ÷ 8
    expect(r.uncertaintyMs).toBeCloseTo(500 / 240, 6);
    const interval = marked.measurements.find((m) => m.id === "interval-plant-to-release")!;
    expect(interval.value as number).toBeGreaterThan(100);
    expect(interval.value as number).toBeLessThan(200); // ~0.15 s real, not ~1.2 s of file time
  });

  it("changing the filmed-at rate keeps pose and marks, and re-times them", () => {
    const { s } = slowMoState();
    const marked = analysisReducer(s, { type: "setEventFrame", eventType: "release", frame: 252 });
    const normal = analysisReducer(marked, { type: "setCaptureFps", captureFps: null });
    expect(normal.captureFps).toBeNull();
    expect(normal.frames).toBe(marked.frames);
    const r = normal.events.find((e) => e.type === "release")!;
    expect(r.frame).toBe(252);
    expect(r.uncertaintyMs).toBeCloseTo(500 / 30, 6);
    expect(r.timeMs as number).toBeGreaterThan(8000);
    // Choosing the same rate as the file means "not slow motion".
    expect(analysisReducer(marked, { type: "setCaptureFps", captureFps: 30 }).captureFps).toBeNull();
  });
});

describe("reference labelling", () => {
  it("confirming marks the event by hand and records the label; moving or clearing it un-confirms", () => {
    let { s } = slowMoState();
    const { pocket } = slowMoState();
    s = analysisReducer(s, { type: "setReference", patch: { thrower: "Me", source: "own clip" } });
    expect(s.reference).toMatchObject({ isReference: true, thrower: "Me", labels: {} });
    s = analysisReducer(s, { type: "confirmLabel", eventType: "power-pocket", frame: pocket, confirmedAt: "2026-10-12T10:00:00.000Z" });
    expect(s.reference!.labels["power-pocket"]).toEqual({ frame: pocket, confirmedAt: "2026-10-12T10:00:00.000Z" });
    expect(s.events.find((e) => e.type === "power-pocket")).toMatchObject({ status: "manual", frame: pocket });
    // Setting the same frame again keeps it; a different frame drops the confirmation.
    expect(analysisReducer(s, { type: "setEventFrame", eventType: "power-pocket", frame: pocket }).reference!.labels["power-pocket"]).toBeDefined();
    expect(analysisReducer(s, { type: "setEventFrame", eventType: "power-pocket", frame: pocket + 3 }).reference!.labels["power-pocket"]).toBeUndefined();
    expect(analysisReducer(s, { type: "clearEvent", eventType: "power-pocket" }).reference!.labels["power-pocket"]).toBeUndefined();
    expect(analysisReducer(s, { type: "unconfirmLabel", eventType: "power-pocket" }).reference!.labels["power-pocket"]).toBeUndefined();
    // Stopping the reference keeps the labels (they come back if it's switched on again).
    expect(analysisReducer(s, { type: "setReference", patch: { isReference: false } }).reference!.labels["power-pocket"]).toBeDefined();
  });

  it("lists the six key moments with the app's guess, and finds the next unconfirmed one", () => {
    const { s } = slowMoState();
    const rows = labelRows(s.events, null);
    expect(rows.map((r) => r.type)).toEqual(["plant-foot-contact", "pelvis-rotation-start", "max-reach-back", "power-pocket", "release", "follow-through"]);
    expect(rows.find((r) => r.type === "power-pocket")!.currentFrame).not.toBeNull();
    expect(rows.find((r) => r.type === "release")!.currentFrame).toBeNull();
    const confirmed = rows.map((r) => (r.type === "plant-foot-contact" || r.type === "pelvis-rotation-start" ? { ...r, confirmedFrame: 1 } : r));
    expect(nextUnconfirmed(confirmed, "plant-foot-contact")).toBe("max-reach-back");
    expect(nextUnconfirmed(confirmed.map((r) => ({ ...r, confirmedFrame: 1 })), null)).toBeNull();
  });

  it("keyboard: number keys pick, C/Enter confirm, U un-confirm, G jump — but never while typing", () => {
    const k = (key: string, targetTag: string | null = "BODY") => labelShortcutFor({ key, altKey: false, ctrlKey: false, metaKey: false, targetTag, targetEditable: false });
    expect(k("3")).toEqual({ kind: "select", index: 2 });
    expect(k("7")).toBeNull();
    expect(k("c")).toEqual({ kind: "confirm" });
    expect(k("Enter")).toEqual({ kind: "confirm" });
    expect(k("Enter", "BUTTON")).toBeNull();
    expect(k("u")).toEqual({ kind: "unconfirm" });
    expect(k("g")).toEqual({ kind: "jump" });
    expect(k("c", "INPUT")).toBeNull();
    expect(k("c", "TEXTAREA")).toBeNull();
  });
});
