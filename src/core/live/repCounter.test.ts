import { describe, expect, it } from "vitest";
import { RepCounter } from "./repCounter";
import type { RepSpec } from "./types";

const SQUAT: RepSpec = { signal: "knee-angle", armAbove: 160, activeMax: 140, exitMargin: 10, minActiveMs: 250 };

function feed(c: RepCounter, values: (number | null)[], stepMs = 33, t0 = 0) {
  const events = values.flatMap((v, i) => c.update(v, t0 + i * stepMs));
  return events;
}

/** A smooth down-and-up rep: 175 → 90 → 175 over `frames`. */
function squatRep(frames = 40): number[] {
  return Array.from({ length: frames }, (_, i) => 132.5 + 42.5 * Math.cos((2 * Math.PI * i) / (frames - 1)));
}

describe("RepCounter", () => {
  it("counts clean squats", () => {
    const c = new RepCounter(SQUAT);
    feed(c, [...squatRep(), ...squatRep(), ...squatRep()]);
    expect(c.count).toBe(3);
  });

  it("does not double count when the signal jitters around the threshold", () => {
    const c = new RepCounter(SQUAT);
    // Down to 138, then wobble between 139 and 147 (inside the exit margin), then up.
    const vals = [175, 170, 150, 138, 139, 147, 139, 146, 138, 120, 100, 120, 145, 148, 141, 149, 152, 165, 172];
    const ev = feed(c, vals);
    expect(c.count).toBe(1);
    expect(ev.filter((e) => e.type === "complete")).toHaveLength(1);
  });

  it("needs the arm zone again before the next rep", () => {
    const c = new RepCounter(SQUAT);
    // Rep, then only half-stand (155, never ≥ 160) and go down again: not a new rep yet.
    feed(c, [175, 130, 100, 100, 130, 155, 130, 100, 100, 130, 155], 100);
    expect(c.count).toBe(1);
    feed(c, [175, 130, 100, 100, 130, 175], 100, 2000);
    expect(c.count).toBe(2);
  });

  it("ignores a dip that is too short", () => {
    const c = new RepCounter(SQUAT);
    const ev = feed(c, [175, 135, 175], 100);
    expect(c.count).toBe(0);
    expect(ev.some((e) => e.type === "too-short")).toBe(true);
  });

  it("tolerates a short tracking dropout but abandons a long one", () => {
    const c = new RepCounter(SQUAT);
    feed(c, [175, 130, null, null, 110, 130, 175], 100);
    expect(c.count).toBe(1);
    const d = new RepCounter(SQUAT);
    const ev = feed(d, [175, 130, ...Array(10).fill(null), 175], 100);
    expect(d.count).toBe(0);
    expect(ev.some((e) => e.type === "lost")).toBe(true);
  });

  it("hold: counts once the position is held long enough, once per hold", () => {
    const hold: RepSpec = { signal: "stride-width", armBelow: 0.15, activeMin: 0.3, exitMargin: 0.05, minActiveMs: 0, holdMs: 1000 };
    const c = new RepCounter(hold);
    // feet together, step (0.4) and hold 2 s, step back, step again but only 0.5 s.
    const vals = [0.1, 0.1, ...Array(20).fill(0.4), 0.1, 0.1, ...Array(5).fill(0.4), 0.1];
    const ev = feed(c, vals, 100);
    expect(c.count).toBe(1);
    expect(ev.filter((e) => e.type === "too-short")).toHaveLength(1);
  });

  it("arm-below specs (hand reaches back first)", () => {
    const pocket: RepSpec = { signal: "hand-forward", armBelow: -0.3, activeMin: -0.2, activeMax: 0.22, exitMargin: 0.06, minActiveMs: 700 };
    const c = new RepCounter(pocket);
    // In the pocket without reaching back first: nothing.
    feed(c, Array(20).fill(0), 100);
    expect(c.count).toBe(0);
    // Reach back, pull to the pocket, pause 1 s, extend.
    feed(c, [-0.5, -0.4, -0.1, ...Array(10).fill(0.05), 0.5], 100, 5000);
    expect(c.count).toBe(1);
  });
});
