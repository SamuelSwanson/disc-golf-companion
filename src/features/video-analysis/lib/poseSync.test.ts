import { describe, expect, it } from "vitest";
import type { PoseFrame } from "../../../core/pose/types";
import { buildPoseTimeline, frameAt, poseAtClockTime, poseAtPresentedTime, resolvePresentedPose } from "./poseFrames";

const pf = (frameIndex: number, timeMs: number): PoseFrame => ({ frameIndex, timeMs, landmarks: [] });
const FPS = 60;
const I = 1000 / FPS; // 16.67 ms

describe("poseAtPresentedTime (nearest recorded timestamp)", () => {
  it("finds the exact pose on a perfect grid", () => {
    const frames = Array.from({ length: 10 }, (_, i) => pf(i, i * I));
    const tl = buildPoseTimeline(frames);
    for (let i = 0; i < 10; i++) {
      const m = poseAtPresentedTime(tl, i * I, FPS);
      expect(m.status).toBe("matched");
      expect(m.frame?.frameIndex).toBe(i);
      expect(Math.abs(m.deltaMs!)).toBeLessThan(1e-9);
    }
  });

  it("follows irregular (variable-frame-rate) timestamps instead of the index grid", () => {
    // Phone VFR: real frames at irregular times; index ≠ round(time × fps).
    const times = [0, 16.6, 41.2, 50.0, 83.1, 99.9, 133.4];
    const tl = buildPoseTimeline(times.map((t, i) => pf(i, t)));
    expect(poseAtPresentedTime(tl, 83.1, FPS).frame?.frameIndex).toBe(4);
    expect(poseAtPresentedTime(tl, 41.2, FPS).frame?.frameIndex).toBe(2);

    expect(poseAtPresentedTime(tl, 99.9, FPS).frame?.frameIndex).toBe(5);
  });

  it("tolerates sub-millisecond timestamp noise", () => {
    const tl = buildPoseTimeline([pf(0, 0), pf(1, 16.683), pf(2, 33.35)]);
    const m = poseAtPresentedTime(tl, 16.667, FPS);
    expect(m.status).toBe("matched");
    expect(m.frame?.frameIndex).toBe(1);
    // Slightly EARLIER pose timestamp (within epsilon) still counts as the same picture.
    expect(poseAtPresentedTime(tl, 33.9, FPS).frame?.frameIndex).toBe(2);
  });

  it("uses the hint to pick among duplicate timestamps (same picture analysed twice)", () => {
    // Confirmed 60 fps but the clip is really 30 fps: pairs of pose frames share a picture.
    const frames = [pf(0, 0), pf(1, 0), pf(2, 33.3), pf(3, 33.3), pf(4, 66.7), pf(5, 66.7)];
    const tl = buildPoseTimeline(frames);
    expect(poseAtPresentedTime(tl, 33.3, FPS, 3).frame?.frameIndex).toBe(3);
    expect(poseAtPresentedTime(tl, 33.3, FPS, 2).frame?.frameIndex).toBe(2);
    expect(poseAtPresentedTime(tl, 33.3, FPS).frame?.frameIndex).toBe(2);
    expect(poseAtPresentedTime(tl, 66.7, FPS, 0).frame?.frameIndex).toBe(4);
  });

  it("prefers the later timestamp for seek-target fallback times (never an earlier picture)", () => {
    // rVFC didn't fire in the runner → timeMs = seek target (i + 0.5) / fps. Picture k (PTS k/fps)
    // is exactly halfway between targets k − 0.5 and k + 0.5; it belongs to pose k.
    const frames = Array.from({ length: 6 }, (_, i) => pf(i, (i + 0.5) * I));
    const tl = buildPoseTimeline(frames);
    const m = poseAtPresentedTime(tl, 3 * I, FPS);
    expect(m.frame?.frameIndex).toBe(3);
    expect(m.status).toBe("matched");
  });

  it("returns none for gaps (picture with no pose) instead of a wrong pose", () => {
    const tl = buildPoseTimeline([pf(0, 0), pf(1, I), pf(2, 5 * I)]);
    const m = poseAtPresentedTime(tl, 3 * I, FPS);
    expect(m.status).toBe("none");
    expect(m.frame).toBeUndefined();
    expect(m.candidate?.frameIndex).toBe(2);
    expect(m.deltaMs).toBeCloseTo(2 * I);
  });

  it("marks timestamps 0.6–1 frame away as approximate", () => {
    const tl = buildPoseTimeline([pf(0, 0), pf(1, 0.8 * I + 10 * I)]);
    const m = poseAtPresentedTime(tl, 10 * I, FPS);
    expect(m.status).toBe("approx");
    expect(m.frame?.frameIndex).toBe(1);
  });

  it("handles out-of-range times and empty input", () => {
    const tl = buildPoseTimeline([pf(0, 8), pf(1, 24.7), pf(2, 41.3)]);
    // Just before the first pose (8 ms < 0.6 frame): still that picture.
    expect(poseAtPresentedTime(tl, 0, FPS).frame?.frameIndex).toBe(0);
    expect(poseAtPresentedTime(tl, -50, FPS).status).toBe("none");
    const after = poseAtPresentedTime(tl, 500, FPS);
    expect(after.status).toBe("none");
    expect(after.candidate?.frameIndex).toBe(2);
    expect(poseAtPresentedTime(buildPoseTimeline([]), 10, FPS).status).toBe("none");
    expect(poseAtPresentedTime(tl, Number.NaN, FPS).status).toBe("none");
  });

  it("works when frames are not stored in time order", () => {
    // Seek imprecision can make a later index present an earlier picture.
    const frames = [pf(0, 0), pf(1, 33.3), pf(2, 16.7), pf(3, 50)];
    const tl = buildPoseTimeline(frames);
    expect(poseAtPresentedTime(tl, 16.7, FPS).frame?.frameIndex).toBe(2);
    expect(poseAtPresentedTime(tl, 33.3, FPS).frame?.frameIndex).toBe(1);
  });

  it("is offset-independent (first frame not at 0)", () => {
    const offset = 21.3;
    const frames = Array.from({ length: 20 }, (_, i) => pf(i, offset + i * I));
    const tl = buildPoseTimeline(frames);
    expect(poseAtPresentedTime(tl, offset + 7 * I, FPS).frame?.frameIndex).toBe(7);
  });
});

describe("poseAtClockTime (currentTime polling, no rVFC)", () => {
  it("takes the last pose at or before the clock", () => {
    const tl = buildPoseTimeline(Array.from({ length: 10 }, (_, i) => pf(i, i * I)));
    expect(poseAtClockTime(tl, 3.6 * I, FPS).frame?.frameIndex).toBe(3);
    expect(poseAtClockTime(tl, 3 * I, FPS).frame?.frameIndex).toBe(3);
    expect(poseAtClockTime(tl, -5, FPS).status).toBe("none");
    expect(poseAtClockTime(tl, 30 * I, FPS).status).toBe("none");
  });

  it("picks the hinted duplicate", () => {
    const tl = buildPoseTimeline([pf(0, 0), pf(1, 20), pf(2, 20), pf(3, 40)]);
    expect(poseAtClockTime(tl, 25, FPS, 2).frame?.frameIndex).toBe(2);
    expect(poseAtClockTime(tl, 25, FPS, 1).frame?.frameIndex).toBe(1);
  });
});

describe("resolvePresentedPose", () => {
  const frames = Array.from({ length: 10 }, (_, i) => pf(i, i * I + 3));
  const tl = buildPoseTimeline(frames);

  it("uses the time lookup for frame callbacks", () => {
    const m = resolvePresentedPose(tl, frames, { mediaTimeMs: 5 * I + 3, source: "rvfc", targetFrame: 2 }, FPS);
    expect(m.frame?.frameIndex).toBe(5);
  });

  it("uses the seek target index after a seek without a frame callback", () => {
    const m = resolvePresentedPose(tl, frames, { mediaTimeMs: 4.5 * I, source: "seeked", targetFrame: 4 }, FPS);
    expect(m.frame?.frameIndex).toBe(4);
    expect(m.status).toBe("matched");
    expect(frameAt(frames, 4)).toBe(m.frame);
  });

  it("falls back to the clock lookup when the seek target has no pose", () => {
    const m = resolvePresentedPose(tl, frames, { mediaTimeMs: 2.5 * I, source: "seeked", targetFrame: 40 }, FPS);
    expect(m.frame?.frameIndex).toBe(2);
  });
});
