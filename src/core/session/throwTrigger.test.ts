import { describe, expect, it } from "vitest";
import { makeSyntheticThrow } from "../events/testing/syntheticThrow";
import { makePose } from "../live/testing/synthetic";
import type { Landmark } from "../pose/types";
import { clipWindow, MAX_THROW_CLIP_MS, THROW_CLIP_PARAMS, THROW_TRIGGER_PARAMS, ThrowTrigger, type ThrowDetection } from "./throwTrigger";

// STANDING has a body-height proxy of about 0.68 (nose 0.2 → ankles 0.88).
const BH = 0.68;

/** Feeds poses at `hz`; `wrist(tMs)` moves the right wrist. Returns every detection. */
function run(trigger: ThrowTrigger, durationMs: number, hz: number, wrist: (t: number) => { x: number; y: number } | null, extra?: (t: number, l: Landmark[]) => Landmark[]): ThrowDetection[] {
  const out: ThrowDetection[] = [];
  for (let t = 0; t <= durationMs; t += 1000 / hz) {
    const w = wrist(t);
    let l = makePose(w ? { rightWrist: w } : {});
    if (extra) l = extra(t, l);
    const d = trigger.step(l, t);
    if (d) out.push(d);
  }
  return out;
}

/** A fast sweep of the right wrist: `speedBh` body-heights per second for `ms`, starting at `t0`. */
function sweep(t0: number, ms: number, speedBh: number) {
  return (t: number) => {
    const k = Math.min(Math.max(t - t0, 0), ms) / 1000;
    return { x: 0.2 + k * speedBh * BH, y: 0.45 };
  };
}

describe("ThrowTrigger", () => {
  it("ignores standing still with tracking jitter", () => {
    const tr = new ThrowTrigger(1);
    let seed = 1;
    const jitter = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.004;
    expect(run(tr, 5000, 30, () => ({ x: 0.42 + jitter(), y: 0.52 + jitter() }))).toEqual([]);
  });

  it("ignores a walking arm swing (about 1.2 body-heights a second)", () => {
    const tr = new ThrowTrigger(1);
    // Swing ±0.1 bh at 1 Hz → peak speed 2π·0.1·1 ≈ 0.63 bh/s; doubled amplitude ≈ 1.26 bh/s.
    const swing = (t: number) => ({ x: 0.42 + 0.2 * BH * Math.sin((2 * Math.PI * t) / 1000), y: 0.52 });
    expect(run(tr, 6000, 30, swing)).toEqual([]);
  });

  it("finds a fast throw, names the wrist, and reports after the peak has passed", () => {
    const tr = new ThrowTrigger(1);
    const found = run(tr, 2000, 30, sweep(1000, 150, 8));
    expect(found).toHaveLength(1);
    expect(found[0]!.wrist).toBe("right");
    expect(found[0]!.peakT).toBeGreaterThanOrEqual(1000);
    expect(found[0]!.peakT).toBeLessThanOrEqual(1170);
    expect(found[0]!.peakBhPerS).toBeGreaterThan(6);
  });

  it("works at a slow live rate (12 poses a second)", () => {
    const tr = new ThrowTrigger(1);
    expect(run(tr, 2000, 12, sweep(1000, 200, 8))).toHaveLength(1);
  });

  it("stays quiet during the cooldown, then finds the next throw", () => {
    const tr = new ThrowTrigger(1);
    // Sweeps of 0.8 bh (8 bh/s for 100 ms): forward at 1000 ms, back at 1500 ms (inside the
    // cooldown), forward again at 5000 ms (after it).
    const d = 0.8 * BH;
    const ramp = (t: number, t0: number) => Math.min(Math.max(t - t0, 0), 100) / 100;
    const path = (t: number) => ({ x: 0.1 + d * (ramp(t, 1000) - ramp(t, 1500) + ramp(t, 5000)), y: 0.45 });
    const found = run(tr, 6000, 30, path);
    expect(found).toHaveLength(2);
    expect(found[1]!.peakT).toBeGreaterThan(found[0]!.peakT + THROW_TRIGGER_PARAMS.cooldownMs);
  });

  it("ignores a one-frame tracking glitch", () => {
    const tr = new ThrowTrigger(1);
    // The wrist "teleports" by 2 body heights for a single frame.
    expect(run(tr, 2000, 30, (t) => (Math.abs(t - 1000) < 10 ? { x: 0.42 + 2 * BH, y: 0.52 } : { x: 0.42, y: 0.52 }))).toEqual([]);
  });

  it("ignores the model swapping left and right", () => {
    const tr = new ThrowTrigger(1);
    const swap = (t: number, l: Landmark[]) => {
      if (Math.abs(t - 1000) > 10) return l;
      const out = [...l];
      [out[15], out[16]] = [out[16]!, out[15]!];
      return out;
    };
    // Wrists 0.5 bh apart, swapped for one frame.
    expect(run(tr, 2000, 30, () => ({ x: 0.58 - 0.5 * BH, y: 0.52 }), swap)).toEqual([]);
  });

  it("doesn't compare poses across a long gap", () => {
    const tr = new ThrowTrigger(1);
    tr.step(makePose({ rightWrist: { x: 0.2, y: 0.45 } }), 0);
    // 400 ms later the wrist is 1 bh away: 2.5 bh/s average, but the gap is too long to trust.
    expect(tr.step(makePose({ rightWrist: { x: 0.2 + BH, y: 0.45 } }), 400)).toBeNull();
    expect(tr.step(makePose({ rightWrist: { x: 0.2 + BH, y: 0.45 } }), 800)).toBeNull();
  });

  it("can find a throw it didn't trigger on, for 'you missed it'", () => {
    // A sweep too slow to trigger (2 bh/s), then the person says it was a throw.
    const tr = new ThrowTrigger(1);
    expect(run(tr, 3000, 30, sweep(1000, 300, 2))).toEqual([]);
    const t = tr.fastestBetween(0, 3000);
    expect(t).not.toBeNull();
    expect(t!).toBeGreaterThanOrEqual(1000);
    expect(t!).toBeLessThanOrEqual(1300);
    expect(tr.fastestBetween(2000, 3000)).not.toBe(t);
  });

  it("treats a fast reach-back and the pull-through as one throw, from the reach-back to the settled follow-through", () => {
    const tr = new ThrowTrigger(1);
    // Reach back 0.6 bh at 4 bh/s (1000–1150 ms), turn around for 120 ms, pull through 1.2 bh at
    // 8 bh/s (1270–1420 ms), then the arm is still.
    const ramp = (t: number, t0: number, ms: number) => Math.min(Math.max(t - t0, 0), ms) / ms;
    const path = (t: number) => ({ x: 0.4 + BH * (-0.6 * ramp(t, 1000, 150) + 1.2 * ramp(t, 1270, 150)), y: 0.45 });
    const found = run(tr, 3000, 30, path);
    expect(found).toHaveLength(1);
    const d = found[0]!;
    expect(d.peakT).toBeGreaterThan(1270);
    expect(d.startT!).toBeGreaterThanOrEqual(1000 - 40);
    expect(d.startT!).toBeLessThanOrEqual(1050);
    expect(d.endT!).toBeGreaterThanOrEqual(1400);
    const clip = clipWindow(d);
    expect(clip.from).toBeLessThanOrEqual(d.startT! - THROW_CLIP_PARAMS.leadMs + 1);
    expect(clip.to).toBeGreaterThanOrEqual(d.endT!);
  });

  it("reports by maxAfterPeakMs even if the arms keep moving afterwards", () => {
    const tr = new ThrowTrigger(1);
    const walk = (t: number) => (t < 1150 ? sweep(1000, 150, 8)(t) : { x: 0.2 + 1.2 * BH + 0.2 * BH * Math.sin((2 * Math.PI * (t - 1150)) / 600), y: 0.45 });
    const found = run(tr, 4000, 30, walk);
    expect(found).toHaveLength(1);
    expect(found[0]!.endT! - found[0]!.peakT).toBeLessThanOrEqual(THROW_TRIGGER_PARAMS.maxAfterPeakMs);
  });

  it("finds the synthetic full throw near release", () => {
    const clip = makeSyntheticThrow({ fps: 30, durationS: 2.5 });
    const tr = new ThrowTrigger(clip.aspect);
    const found: ThrowDetection[] = [];
    for (const f of clip.frames) {
      const d = tr.step(f.landmarks, f.timeMs);
      if (d) found.push(d);
    }
    expect(found).toHaveLength(1);
    expect(found[0]!.wrist).toBe(clip.truth.armSide);
    const releaseMs = (clip.truth.releaseFrame / clip.fps) * 1000;
    expect(Math.abs(found[0]!.peakT - releaseMs)).toBeLessThan(300);
    // The measured clip holds the plant, full reach-back and release.
    const w = clipWindow(found[0]!);
    expect(w.from).toBeLessThanOrEqual((clip.truth.plantFrame / clip.fps) * 1000);
    expect(w.to).toBeGreaterThanOrEqual(releaseMs + 300);
  });
});

describe("clipWindow", () => {
  const P = THROW_CLIP_PARAMS;
  it("keeps the lead-in and the tail, within the limits", () => {
    expect(clipWindow({ peakT: 10000, startT: 9000, endT: 10400 })).toEqual({ from: 10000 - 1500, to: 10000 + 700 });
    expect(clipWindow({ peakT: 10000, startT: 8200, endT: 11000 })).toEqual({ from: 10000 - (1800 + P.leadMs), to: 10000 + 1000 + P.tailMs });
    expect(clipWindow({ peakT: 10000, startT: 5000, endT: 14000 })).toEqual({ from: 10000 - P.maxBeforeMs, to: 10000 + P.maxAfterMs });
  });

  it("uses fixed margins for a throw found by hand", () => {
    expect(clipWindow({ peakT: 10000 })).toEqual({ from: 10000 - P.manualBeforeMs, to: 10000 + P.manualAfterMs });
  });

  it("never asks for more than MAX_THROW_CLIP_MS", () => {
    const w = clipWindow({ peakT: 0, startT: -1e6, endT: 1e6 });
    expect(w.to - w.from).toBe(MAX_THROW_CLIP_MS);
  });
});
