import { MODEL_URLS, resolveModelUrl } from "./detector";
import { VideoDecodeError } from "./errors";
import { toLandmarks } from "./mediapipe";

describe("toLandmarks", () => {
  it("returns null when no pose", () => {
    expect(toLandmarks({ landmarks: [] })).toBeNull();
    expect(toLandmarks({ landmarks: [[]] })).toBeNull();
  });
  it("keeps the first pose and clamps/defaults visibility and presence", () => {
    const out = toLandmarks({
      landmarks: [
        [
          { x: 0.1, y: 0.2, z: -0.3, visibility: 0.8, presence: 1.2 },
          { x: 0.4, y: 0.5, z: 0 },
        ],
        [{ x: 9, y: 9, z: 9, visibility: 1, presence: 1 }],
      ],
    });
    expect(out).toEqual([
      { x: 0.1, y: 0.2, z: -0.3, visibility: 0.8, presence: 1 },
      { x: 0.4, y: 0.5, z: 0, visibility: 0, presence: 0 },
    ]);
  });
});

describe("model URLs", () => {
  it("self-hosts full and resolves to absolute URLs", () => {
    expect(resolveModelUrl("full", "https://example.test")).toBe("https://example.test/models/pose_landmarker_full.task");
    expect(resolveModelUrl("heavy", "https://example.test")).toBe(MODEL_URLS.heavy);
  });
});

describe("VideoDecodeError", () => {
  it("explains how to fix HEVC files", () => {
    const e = new VideoDecodeError("unsupported-codec", "code 4");
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("VideoDecodeError");
    expect(e.reason).toBe("unsupported-codec");
    expect(e.message).toMatch(/H\.264/);
    expect(e.message).toMatch(/Most Compatible/);
    expect(e.message).toMatch(/code 4/);
  });
});
