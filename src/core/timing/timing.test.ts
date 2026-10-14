import { describeTimebase, effectiveCaptureFps, playbackToRealMs, realToPlaybackMs, slowMotionFactor, toRealTimeFrames } from "./index";
import type { PoseFrame } from "../pose/types";

describe("filmed-at (capture) vs playback frame rate", () => {
  it("uses the playback rate when no capture rate is given", () => {
    expect(effectiveCaptureFps(60)).toBe(60);
    expect(effectiveCaptureFps(60, null)).toBe(60);
    expect(effectiveCaptureFps(60, 0)).toBe(60);
    expect(effectiveCaptureFps(60, Number.NaN)).toBe(60);
    expect(slowMotionFactor(60)).toBe(1);
  });

  it("240 fps capture saved at 30 fps is 8× slow motion; file time ÷ 8 = real time", () => {
    expect(slowMotionFactor(30, 240)).toBe(8);
    expect(playbackToRealMs(800, 30, 240)).toBe(100);
    expect(realToPlaybackMs(100, 30, 240)).toBe(800);
    // One frame of the file is 1/240 s of real time.
    expect(playbackToRealMs(1000 / 30, 30, 240)).toBeCloseTo(1000 / 240, 9);
  });

  it("rescales pose frame times only, and returns the same array at normal speed", () => {
    const frames: PoseFrame[] = [0, 1, 2].map((i) => ({ frameIndex: i, timeMs: (i * 1000) / 30, landmarks: null }));
    expect(toRealTimeFrames(frames, 30, 30)).toBe(frames);
    const real = toRealTimeFrames(frames, 30, 120);
    expect(real.map((f) => f.frameIndex)).toEqual([0, 1, 2]);
    expect(real[2]!.timeMs).toBeCloseTo((2 * 1000) / 120, 9);
    expect(frames[2]!.timeMs).toBeCloseTo((2 * 1000) / 30, 9); // input not mutated
  });

  it("describes the timebase in plain words", () => {
    expect(describeTimebase(30, 240)).toMatch(/filmed at 240 fps.*30 fps.*8× slow motion/);
    expect(describeTimebase(60)).toMatch(/normal speed/);
  });
});
