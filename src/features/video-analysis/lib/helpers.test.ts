import { describe, expect, it } from "vitest";
import type { Measurement } from "../../../core/measurements/types";
import type { PoseFrame, ThrowSetup } from "../../../core/pose/types";
import { shortcutFor } from "../hooks/usePlayerShortcuts";
import { compareRows, frameAtOffset } from "./compare";
import { friendlyPoseError } from "./friendlyError";
import { formatValue, groupOf } from "./format";
import { qualityRuns } from "./poseFrames";
import { thumbnailSize } from "./thumbnail";

const full = (vis: number) => Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: vis, presence: 1 }));

describe("qualityRuns", () => {
  it("run-length encodes per-frame tracking quality", () => {
    const frames: PoseFrame[] = [
      { frameIndex: 0, timeMs: 0, landmarks: full(0.9) },
      { frameIndex: 1, timeMs: 33, landmarks: full(0.9) },
      { frameIndex: 2, timeMs: 67, landmarks: null },
      { frameIndex: 3, timeMs: 100, landmarks: full(0.2) },
    ];
    expect(qualityRuns(frames, 5)).toEqual([
      { start: 0, end: 2, level: "good" },
      { start: 2, end: 4, level: "missing" },
      { start: 4, end: 5, level: "none" },
    ]);
  });
});

describe("shortcuts", () => {
  const base = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, targetTag: "BODY", targetEditable: false };
  it("maps arrows and space", () => {
    expect(shortcutFor({ ...base, key: "ArrowRight" })).toEqual({ kind: "step", delta: 1 });
    expect(shortcutFor({ ...base, key: "ArrowLeft", shiftKey: true })).toEqual({ kind: "step", delta: -10 });
    expect(shortcutFor({ ...base, key: " " })).toEqual({ kind: "toggle" });
  });
  it("ignores typing in fields and space on buttons", () => {
    expect(shortcutFor({ ...base, key: "ArrowRight", targetTag: "INPUT" })).toBeNull();
    expect(shortcutFor({ ...base, key: " ", targetTag: "BUTTON" })).toBeNull();
    expect(shortcutFor({ ...base, key: "ArrowRight", targetTag: "BUTTON" })).toEqual({ kind: "step", delta: 1 });
    expect(shortcutFor({ ...base, key: "ArrowRight", ctrlKey: true })).toBeNull();
  });
});

describe("friendlyPoseError", () => {
  it("classifies errors", () => {
    expect(friendlyPoseError(new DOMException("x", "AbortError")).kind).toBe("cancelled");
    expect(friendlyPoseError(new Error("runPoseEstimation not implemented yet")).kind).toBe("unavailable");
    const dec = new Error("can't decode");
    dec.name = "VideoDecodeError";
    expect(friendlyPoseError(dec).kind).toBe("decode");
    const init = new Error("x");
    init.name = "PoseDetectorInitError";
    expect(friendlyPoseError(init).kind).toBe("model");
    expect(friendlyPoseError("weird").kind).toBe("other");
  });
});

const m = (id: string, value: number | null, extra: Partial<Measurement> = {}): Measurement => ({
  id, label: id, value, unit: id.startsWith("interval") ? "ms" : "deg", kind: "measured-2d", quality: "high", qualityReasons: [], methodId: id, view: "side", frameRange: [1, 1], ...extra,
});
const side: ThrowSetup = { style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" };

describe("compare", () => {
  it("differences same-view measurements; refuses across views for posture", () => {
    const a = [m("elbow-angle-at-release", 140), m("interval-plant-to-release", 120)];
    const b = [m("elbow-angle-at-release", 150), m("interval-plant-to-release", 100)];
    const same = compareRows(a, b, side, side);
    expect(same.find((r) => r.id === "elbow-angle-at-release")!.diff).toBe(10);
    expect(same.find((r) => r.id === "interval-plant-to-release")!.diff).toBe(-20);
    const rear = { ...side, view: "rear" as const };
    const cross = compareRows(a, b.map((x) => ({ ...x, view: "rear" as const })), side, rear);
    expect(cross.find((r) => r.id === "elbow-angle-at-release")!.diff).toBeNull();
    expect(cross.find((r) => r.id === "interval-plant-to-release")!.diff).toBe(-20);
  });
  it("skips insufficient values", () => {
    const rows = compareRows([m("elbow-angle-at-release", 140, { quality: "insufficient" })], [m("elbow-angle-at-release", 150)], side, side);
    expect(rows[0]!.diff).toBeNull();
  });
  it("offsets frames by time", () => {
    expect(frameAtOffset(100, 50, 240)).toBe(112);
    expect(frameAtOffset(20, 50, 30)).toBe(22);
  });
});

describe("format", () => {
  it("formats values and groups", () => {
    expect(formatValue(142.4, "deg")).toBe("142°");
    expect(formatValue(0.83, "ratio", "pose-detection-rate")).toBe("83 %");
    expect(formatValue(null, "ms")).toBe("—");
    expect(formatValue(0.82, "ratio", "shoulder-arm-angle-pull-in-range")).toBe("82% of the late pull");
    expect(formatValue(0.5, "ratio", "elbow-ahead-share-pull")).toBe("50% of the late pull");
    expect(formatValue(0.12, "ratio", "elbow-ahead-share-pull", true)).toBe("12%");
    expect(formatValue(0.83, "ratio", "shoulder-width-ratio-at-plant")).toBe("0.83");
    expect(groupOf(m("interval-plant-to-release", 1))).toBe("timing");
    expect(groupOf(m("pose-detection-rate", 1, { unit: "ratio" }))).toBe("quality");
    expect(groupOf(m("elbow-angle-at-release", 1))).toBe("posture");
  });
  it("thumbnail size keeps aspect", () => {
    expect(thumbnailSize(1920, 1080)).toEqual({ width: 240, height: 135 });
    expect(thumbnailSize(1080, 1920)).toEqual({ width: 240, height: 427 });
  });
});
