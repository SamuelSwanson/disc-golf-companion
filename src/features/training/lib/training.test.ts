import { describe, expect, it } from "vitest";
import { makeFrames } from "../../../data/testing/fixtures";
import { currentIndex, nextToProcess } from "../hooks/useClipQueue";
import {
  buildTrainingItem,
  DEFAULT_CLIP_DETAILS,
  framesInRange,
  initialLabelState,
  labelReducer,
  loadStickyDetails,
  runningCount,
  saveStickyDetails,
  TRAINING_MOMENTS,
  trainingShortcutFor,
  type LabelState,
} from "./training";

const key = (k: string, extra: Partial<Parameters<typeof trainingShortcutFor>[0]> = {}) =>
  trainingShortcutFor({ key: k, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, targetTag: "BODY", targetEditable: false, ...extra });

describe("label state", () => {
  it("lists the six moments in the owner's order", () => {
    expect(TRAINING_MOMENTS.map((m) => m.label)).toEqual(["Plant", "Hips fire", "Full reach-back", "Power pocket", "Release", "Follow-through"]);
  });

  it("Enter confirms and moves to the next open moment; 'can't see it' leaves it unlabelled and moves on", () => {
    let s: LabelState = initialLabelState();
    expect(s.selected).toBe("plant-foot-contact");
    s = labelReducer(s, { type: "confirm", frame: 40 });
    expect(s.labels["plant-foot-contact"]).toBe(40);
    expect(s.selected).toBe("pelvis-rotation-start");
    s = labelReducer(s, { type: "cantSee" });
    expect(s.labels["pelvis-rotation-start"]).toBeUndefined();
    expect(s.notVisible).toEqual(["pelvis-rotation-start"]);
    expect(s.selected).toBe("max-reach-back");
    // Confirming a "can't see it" moment later replaces it.
    s = labelReducer(labelReducer(s, { type: "select", event: "pelvis-rotation-start" }), { type: "confirm", frame: 41 });
    expect(s.notVisible).toEqual([]);
    expect(s.selected).toBe("max-reach-back");
    s = labelReducer(s, { type: "clear", event: "plant-foot-contact" });
    expect(s.labels["plant-foot-contact"]).toBeUndefined();
    expect(s.selected).toBe("plant-foot-contact");
  });

  it("re-opening a saved throw starts at the first open moment", () => {
    expect(initialLabelState({ "plant-foot-contact": 3 }, ["pelvis-rotation-start"]).selected).toBe("max-reach-back");
  });
});

describe("keyboard", () => {
  it("uses the Label tab's keys plus X and Shift+Enter", () => {
    expect(key("1")).toEqual({ kind: "select", index: 0 });
    expect(key("6")).toEqual({ kind: "select", index: 5 });
    expect(key("7")).toBeNull();
    expect(key("Enter")).toEqual({ kind: "confirm" });
    expect(key("Enter", { shiftKey: true })).toEqual({ kind: "saveNext" });
    expect(key("g")).toEqual({ kind: "guess" });
    expect(key("x")).toEqual({ kind: "cantSee" });
    expect(key("u")).toEqual({ kind: "clear" });
    // Arrows belong to the player; typing in a field is left alone; Enter on a button presses it.
    expect(key("ArrowLeft")).toBeNull();
    expect(key("x", { targetTag: "INPUT" })).toBeNull();
    expect(key("Enter", { targetTag: "BUTTON" })).toBeNull();
    expect(key("1", { ctrlKey: true })).toBeNull();
  });
});

describe("sticky details", () => {
  it("round-trips and falls back to defaults", () => {
    const store = new Map<string, string>();
    const st = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(loadStickyDetails(st)).toEqual(DEFAULT_CLIP_DETAILS);
    const d = { ...DEFAULT_CLIP_DETAILS, captureFps: 240, thrower: "Friend A", setup: { ...DEFAULT_CLIP_DETAILS.setup, view: "rear" as const } };
    saveStickyDetails(d, st);
    expect(loadStickyDetails(st)).toEqual(d);
    expect(loadStickyDetails({ getItem: () => "{broken" })).toEqual(DEFAULT_CLIP_DETAILS);
    expect(loadStickyDetails(null)).toEqual(DEFAULT_CLIP_DETAILS);
  });
});

describe("building a batch item", () => {
  const base = {
    id: "x", now: new Date("2026-10-13T10:00:00Z"), clipName: "IMG_0042.MOV", throwInClip: 2,
    metadata: { width: 1920, height: 1080, durationMs: 5000, fingerprint: "fp" }, playbackFps: 30,
    details: { ...DEFAULT_CLIP_DETAILS, captureFps: 240, sourceKind: "pro-no-permission" as const, sourceNote: "Channel X" },
    frames: makeFrames(100), poseModel: "full" as const,
  };

  it("keeps only the trimmed section's skeleton (original frame numbers) and labels inside it", () => {
    const t = buildTrainingItem({ ...base, range: [60, 20], label: { labels: { "plant-foot-contact": 30, release: 90 }, notVisible: ["pelvis-rotation-start"] } });
    expect(t.frames[0]!.frameIndex).toBe(20);
    expect(t.frames.at(-1)!.frameIndex).toBe(60);
    expect(Object.keys(t.labels)).toEqual(["plant-foot-contact"]);
    expect(t.labels["plant-foot-contact"]).toEqual({ frame: 30, confirmedAt: "2026-10-13T10:00:00.000Z" });
    expect(t).toMatchObject({ title: "IMG_0042 — throw 2", captureFps: 240, playbackFps: 30, sourceKind: "pro-no-permission", notVisible: ["pelvis-rotation-start"] });
    expect(t.source).toMatch(/NO permission yet\. Channel X/);
    expect("thumbnail" in t).toBe(false);
    expect(framesInRange(base.frames, null)).toHaveLength(100);
  });

  it("an unchanged label keeps its first confirmation time", () => {
    const prev = { "plant-foot-contact": { frame: 30, confirmedAt: "2026-10-01T00:00:00.000Z" } };
    const t = buildTrainingItem({ ...base, range: null, previousLabels: prev, label: { labels: { "plant-foot-contact": 30 }, notVisible: [] } });
    expect(t.labels["plant-foot-contact"]!.confirmedAt).toBe("2026-10-01T00:00:00.000Z");
  });

  it("running count in plain words", () => {
    const L = { "plant-foot-contact": { frame: 1, confirmedAt: "x" } };
    const items = [...Array(15).fill({ view: "side", labels: L }), ...Array(8).fill({ view: "rear", labels: L }), { view: "rear", labels: {} }];
    expect(runningCount(items)).toBe("23 throws labelled — side view 15, rear 8");
  });
});

describe("clip queue order", () => {
  it("labels clips in order and prepares up to two ahead in the background", () => {
    const q = (...st: string[]) => st.map((status) => ({ status })) as never[];
    expect(currentIndex(q("done", "skipped", "ready", "waiting"))).toBe(2);
    expect(nextToProcess(q("ready", "waiting", "waiting", "waiting"))).toBe(1);
    expect(nextToProcess(q("ready", "ready", "ready", "waiting"))).toBe(-1); // 3 ahead: wait
    expect(nextToProcess(q("done", "ready", "ready", "waiting"))).toBe(3);
    expect(nextToProcess(q("done", "done"))).toBe(-1);
  });
});
