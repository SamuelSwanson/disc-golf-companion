import { describe, expect, it } from "vitest";
import { hipFireTiming, type TimedFrame } from "./timing";
import { ctx, makePose } from "./testing/synthetic";

const REAR = ctx({ view: "rear", targetDir: null, bodyHeight: 0.68 });

/**
 * Rear view, RHBH. The plant (right) foot slides from x 0.46 to 0.30 until `plantS`, then stays.
 * Hips look edge-on (narrow) until `hipS`, then the hip line widens over 0.25 s.
 */
function rep(opts: { plantS: number; hipS: number | null; fps?: number; durS?: number; hipJitter?: number; footMoves?: boolean }): TimedFrame[] {
  const fps = opts.fps ?? 30, dur = opts.durS ?? 2.4;
  const frames: TimedFrame[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  for (let i = 0; i * (1 / fps) <= dur; i++) {
    const t = i / fps;
    const moveStart = opts.plantS - 0.3;
    const k = opts.footMoves === false ? 0 : Math.min(1, Math.max(0, (t - moveStart) / 0.3));
    const fx = 0.46 - 0.16 * k;
    const h = opts.hipS === null ? 0 : Math.min(1, Math.max(0, (t - opts.hipS) / 0.25));
    const half = 0.01 + 0.06 * h + (opts.hipJitter ?? 0) * rnd();
    frames.push({
      t: t * 1000,
      landmarks: makePose({
        rightAnkle: { x: fx, y: 0.88 },
        rightHeel: { x: fx, y: 0.9 },
        rightFootIndex: { x: fx - 0.08, y: 0.9 },
        leftHip: { x: 0.5 + half, y: 0.55 },
        rightHip: { x: 0.5 - half, y: 0.55 },
      }),
    });
  }
  return frames;
}

describe("hipFireTiming", () => {
  it("hips just after the plant → small positive value", () => {
    const r = hipFireTiming(rep({ plantS: 0.8, hipS: 0.9 }), REAR);
    expect(r.reason).toBeUndefined();
    expect(r.plantMs!).toBeGreaterThan(740);
    expect(r.plantMs!).toBeLessThan(900);
    expect(r.value!).toBeGreaterThan(0);
    expect(r.value!).toBeLessThan(200);
  });

  it("hips before the plant → negative value", () => {
    const r = hipFireTiming(rep({ plantS: 1.0, hipS: 0.6 }), REAR);
    expect(r.value!).toBeLessThan(-200);
  });

  it("hips long after the plant → large positive value", () => {
    const r = hipFireTiming(rep({ plantS: 0.6, hipS: 1.4 }), REAR);
    expect(r.value!).toBeGreaterThan(600);
  });

  it("refuses at a low frame rate", () => {
    expect(hipFireTiming(rep({ plantS: 0.8, hipS: 0.9, fps: 10 }), REAR).reason).toBe("fps-too-low");
  });

  it("refuses when the hip signal is jitter, not a turn", () => {
    const r = hipFireTiming(rep({ plantS: 0.8, hipS: null, hipJitter: 0.015 }), REAR);
    expect(r.value).toBeNull();
    expect(["too-noisy", "no-hip-turn"]).toContain(r.reason);
  });

  it("refuses without a clear plant, and outside rear/front views", () => {
    expect(hipFireTiming(rep({ plantS: 0.8, hipS: 0.9, footMoves: false }), REAR).reason).toBe("no-plant");
    expect(hipFireTiming(rep({ plantS: 0.8, hipS: 0.9 }), { ...REAR, view: "side" }).reason).toBe("wrong-view");
  });
});
