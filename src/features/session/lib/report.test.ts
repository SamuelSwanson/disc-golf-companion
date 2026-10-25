import { describe, expect, it } from "vitest";
import { compactFrames, reportFileName } from "./report";

describe("session report helpers", () => {
  it("rounds skeleton frames to keep the file small", () => {
    const [f] = compactFrames([{ frameIndex: 3, timeMs: 12.3456, landmarks: [{ x: 0.123456789, y: 0.5, z: -0.000012, visibility: 0.98765, presence: 1 }] }]);
    expect(f).toEqual({ frameIndex: 3, timeMs: 12.35, landmarks: [{ x: 0.1235, y: 0.5, z: -0, visibility: 0.99, presence: 1 }] });
    expect(compactFrames([{ frameIndex: 0, timeMs: 0, landmarks: null }])[0]!.landmarks).toBeNull();
  });

  it("names the file by date and time", () => {
    expect(reportFileName(new Date(2026, 9, 24, 9, 5))).toBe("guided-session-2026-10-24-0905.json");
  });
});
