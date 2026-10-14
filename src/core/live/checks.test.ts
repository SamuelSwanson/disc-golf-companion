import { describe, expect, it } from "vitest";
import { evaluateCheck, measureWindow } from "./checks";
import { ConditionTracker, SourceReader } from "./condition";
import { detectEvents, footLandings, type TimedFrame } from "./events";
import { ctx, makePose, plantAndTurn, squatPose } from "./testing/synthetic";
import type { LiveCheckSpec } from "./types";
import type { Landmark } from "../pose/types";

const SIDE = ctx({ targetDir: null, bodyHeight: 0.68 });
const REAR = ctx({ view: "rear", targetDir: null, bodyHeight: 0.68 });

/** Frames at 30 fps from a list of [durationMs, pose-or-fn] segments. */
function seq(segments: [number, Landmark[] | null | ((k: number) => Landmark[] | null)][], t0 = 0): TimedFrame[] {
  const out: TimedFrame[] = [];
  let t = t0;
  for (const [dur, p] of segments) {
    const n = Math.round(dur / 33.333);
    for (let i = 0; i < n; i++) {
      out.push({ t: Math.round(t), landmarks: typeof p === "function" ? p(n > 1 ? i / (n - 1) : 1) : p });
      t += 33.333;
    }
  }
  return out;
}
const whole = (f: TimedFrame[]) => ({ from: f[0]!.t, to: f[f.length - 1]!.t });

const check = (over: Partial<LiveCheckSpec>): LiveCheckSpec => ({
  id: "x",
  label: "X",
  measures: "A check used in a test.",
  measure: { kind: "value", source: "knee-angle", aggregate: "min" },
  pass: { max: 120 },
  warnMargin: 5,
  views: ["side", "rear"],
  cues: { aboveMax: ["Lower"], belowMin: ["Higher"], pass: ["Good"], fixed: "Better", cantSee: "Can't see" },
  ...over,
});

describe("held: an angle held over a window", () => {
  const frames = seq([
    [1000, squatPose(175)],
    [1500, squatPose(100)],
    [500, squatPose(175)],
  ]);
  const m = { kind: "held", source: "knee-angle", inRange: { max: 120 } } as const;

  it("measures the longest continuous time in range", () => {
    const v = measureWindow(m, frames, whole(frames), {}, SIDE).value!;
    expect(v).toBeGreaterThan(1400);
    expect(v).toBeLessThan(1550);
  });

  it("survives a short tracking dropout, but a long one breaks the hold", () => {
    const short = seq([[1000, squatPose(175)], [700, squatPose(100)], [100, null], [700, squatPose(100)], [300, squatPose(175)]]);
    expect(measureWindow(m, short, whole(short), {}, SIDE).value!).toBeGreaterThan(1400);
    const long = seq([[1000, squatPose(175)], [700, squatPose(100)], [500, null], [700, squatPose(100)], [300, squatPose(175)]]);
    expect(measureWindow(m, long, whole(long), {}, SIDE).value!).toBeLessThan(800);
  });

  it("passes a 'hold it for 1 second' check and fails a 3 second one", () => {
    const ev = { "rep-start": { t: 0 }, "rep-end": { t: 3000 } };
    expect(evaluateCheck(check({ measure: m, pass: { min: 1000 }, warnMargin: 200 }), frames, { ...ev }, SIDE).status).toBe("pass");
    expect(evaluateCheck(check({ measure: m, pass: { min: 3000 }, warnMargin: 200 }), frames, { ...ev }, SIDE).status).toBe("fail");
  });
});

describe("value over a window", () => {
  it("range = how far the value travelled; mean averages", () => {
    const f = seq([[1000, (k) => squatPose(175 - 75 * k)]]);
    expect(measureWindow({ kind: "value", source: "knee-angle", aggregate: "range" }, f, whole(f), {}, SIDE).value!).toBeGreaterThan(65);
    const mean = measureWindow({ kind: "value", source: "knee-angle", aggregate: "mean" }, f, whole(f), {}, SIDE).value!;
    expect(mean).toBeGreaterThan(130);
    expect(mean).toBeLessThan(145);
  });

  it("generic joint angle source (plant hip–knee–ankle)", () => {
    const f = seq([[300, squatPose(110)]]);
    const v = measureWindow({ kind: "value", source: { angle: ["plant-hip", "plant-knee", "plant-ankle"] }, aggregate: "median" }, f, whole(f), {}, SIDE).value!;
    expect(v).toBeCloseTo(110, 0);
  });
});

describe("sway: balance over time", () => {
  it("near zero when still, larger when wobbling", () => {
    const still = seq([[2000, makePose()]]);
    expect(measureWindow({ kind: "sway", point: "hip-mid", axis: "x" }, still, whole(still), {}, SIDE).value!).toBeCloseTo(0, 6);
    const wobble = seq([
      [
        2000,
        (k) => {
          const dx = 0.02 * Math.sin(k * Math.PI * 6);
          return makePose({ leftHip: { x: 0.54 + dx, y: 0.55 }, rightHip: { x: 0.46 + dx, y: 0.55 } });
        },
      ],
    ]);
    const v = measureWindow({ kind: "sway", point: "hip-mid", axis: "x" }, wobble, whole(wobble), {}, SIDE).value!;
    expect(v).toBeGreaterThan(0.045);
    expect(v).toBeLessThan(0.06);
  });

  it("refuses at a low frame rate", () => {
    const slow = Array.from({ length: 20 }, (_, i) => ({ t: i * 150, landmarks: makePose() }));
    expect(measureWindow({ kind: "sway", point: "head", axis: "both" }, slow, whole(slow), {}, SIDE).reason).toBe("fps-too-low");
  });
});

describe("steps: counting foot landings", () => {
  /** RHBH walking across the picture: each listed foot slides 0.12 over 0.25 s then rests 0.35 s. */
  function walk(feet: ("right" | "left")[]): TimedFrame[] {
    const pos = { right: 0.46, left: 0.54 };
    const frames: TimedFrame[] = [];
    let t = 0;
    const push = () => {
      frames.push({
        t: Math.round(t),
        landmarks: makePose({
          rightAnkle: { x: pos.right, y: 0.88 }, rightHeel: { x: pos.right, y: 0.9 }, rightFootIndex: { x: pos.right - 0.03, y: 0.92 },
          leftAnkle: { x: pos.left, y: 0.88 }, leftHeel: { x: pos.left, y: 0.9 }, leftFootIndex: { x: pos.left - 0.03, y: 0.92 },
        }),
      });
      t += 33.333;
    };
    for (let i = 0; i < 10; i++) push();
    for (const f of feet) {
      const start = pos[f];
      for (let i = 1; i <= 8; i++) {
        pos[f] = start - (0.12 * i) / 8;
        push();
      }
      for (let i = 0; i < 11; i++) push();
    }
    return frames;
  }

  it("counts an x-step's landings, per foot and in total", () => {
    const f = walk(["right", "left", "right"]);
    expect(measureWindow({ kind: "steps", foot: "any" }, f, whole(f), {}, SIDE).value).toBe(3);
    expect(measureWindow({ kind: "steps", foot: "plant" }, f, whole(f), {}, SIDE).value).toBe(2);
    expect(measureWindow({ kind: "steps", foot: "trail" }, f, whole(f), {}, SIDE).value).toBe(1);
    const land = footLandings(f, SIDE, "plant");
    expect(Array.isArray(land) && land.length).toBe(2);
  });

  it("no steps when standing still", () => {
    const f = seq([[2000, makePose()]]);
    expect(measureWindow({ kind: "steps", foot: "any" }, f, whole(f), {}, SIDE).value).toBe(0);
  });
});

describe("gap between two sub-events, and window at an event", () => {
  it("plant → hips: positive when the hips follow, negative when they lead", () => {
    const after = plantAndTurn({ plantS: 0.8, hipS: 0.95 });
    const gap = check({ measure: { kind: "gap", from: "plant", to: "hip-turn-start" }, pass: { min: -80, max: 350 }, warnMargin: 60, views: ["rear"] });
    const ev = () => ({ "rep-start": { t: 0 }, "rep-end": { t: 2400 } });
    const r1 = evaluateCheck(gap, after, ev(), REAR);
    expect(r1.value!).toBeGreaterThan(50);
    expect(r1.value!).toBeLessThan(250);
    expect(r1.status).toBe("pass");
    const before = plantAndTurn({ plantS: 1.0, hipS: 0.6 });
    const r2 = evaluateCheck(gap, before, ev(), REAR);
    expect(r2.value!).toBeLessThan(-200);
    expect(r2.status).toBe("fail");
    expect(r2.direction).toBe("below");
  });

  it("refuses with a reason when there is no plant", () => {
    const still = plantAndTurn({ plantS: 0.8, hipS: 0.9 }).map((f) => ({ ...f, landmarks: makePose({ leftHip: f.landmarks.at(23)!, rightHip: f.landmarks.at(24)! }) }));
    const r = evaluateCheck(check({ measure: { kind: "gap", from: "plant", to: "hip-turn-start" }, pass: { min: 0 }, views: ["rear"] }), still, { "rep-start": { t: 0 }, "rep-end": { t: 2400 } }, REAR);
    expect(r.status).toBe("unknown");
    expect(r.reason).toBe("no-plant");
  });

  it("a value judged only around the plant", () => {
    const f = plantAndTurn({ plantS: 0.8, hipS: 0.95 });
    const c = check({ measure: { kind: "value", source: "knee-angle", aggregate: "median" }, window: { from: "plant", to: "plant", endOffsetMs: 150 }, pass: { min: 150 }, views: ["rear"] });
    const events = { "rep-start": { t: 0 }, "rep-end": { t: 2400 } };
    const r = evaluateCheck(c, f, events, REAR);
    expect(r.status).toBe("pass");
    expect((events as Record<string, unknown>)["plant"]).toBeDefined(); // found and cached
  });

  it("finds the plant and a late hip turn as separate moments", () => {
    const f = plantAndTurn({ plantS: 0.8, hipS: 1.9, durS: 2.6 });
    const ev = detectEvents(f, REAR, ["plant", "hip-turn-start"]);
    expect(ev.plant!.t!).toBeGreaterThan(700);
    expect(ev["hip-turn-start"]!.t!).toBeGreaterThan(1800);
  });
});

describe("rate of change of hip / shoulder width", () => {
  it("fast widening when the hips open (rear view); nothing in the other direction", () => {
    const f = plantAndTurn({ plantS: 0.8, hipS: 0.95 });
    const widen = measureWindow({ kind: "rate", line: "hip", direction: "widen" }, f, whole(f), {}, REAR).value!;
    expect(widen).toBeGreaterThan(0.4);
    expect(measureWindow({ kind: "rate", line: "hip", direction: "narrow" }, f, whole(f), {}, REAR).value).toBe(0);
    const slow = plantAndTurn({ plantS: 0.8, hipS: 0.95 }).map((x, i) => ({ ...x, landmarks: plantAndTurn({ plantS: 0.8, hipS: 0.95 })[Math.floor(i / 2)]!.landmarks }));
    expect(measureWindow({ kind: "rate", line: "hip", direction: "widen" }, slow, whole(slow), {}, REAR).value!).toBeLessThan(widen * 0.7);
  });
});

describe("conditions with hysteresis", () => {
  it("turns on inside the range, stays on through small dips, counts as reached after the hold", () => {
    const c = new ConditionTracker({ source: "knee-angle", max: 120, hysteresis: 10, holdMs: 300 });
    expect(c.update(150, 0).on).toBe(false);
    expect(c.update(118, 33).on).toBe(true);
    expect(c.update(126, 66).on).toBe(true); // inside the hysteresis band
    expect(c.update(119, 200).reached).toBe(false);
    expect(c.update(119, 340).reached).toBe(true);
    expect(c.update(131, 373).on).toBe(false);
    expect(c.update(118, 406).reached).toBe(false); // hold restarts
  });

  it("predicts when the value will arrive", () => {
    const c = new ConditionTracker({ source: "hand-forward", max: -0.3, hysteresis: 0.05 });
    let s = c.update(0, 0);
    for (let t = 33, v = -0.03; t <= 132; t += 33, v -= 0.03) s = c.update(v, t);
    // At −0.12, moving −0.03 per 33 ms → about 200 ms to reach −0.3.
    expect(s.etaMs!).toBeGreaterThan(150);
    expect(s.etaMs!).toBeLessThan(260);
  });

  it("rate transform reads speed", () => {
    const r = new SourceReader();
    const c = ctx({ targetDir: null, bodyHeight: 0.68 });
    let v: number | null = null;
    for (let i = 0; i <= 10; i++) v = r.read("knee-angle", "rate", squatPose(175 - i * 3), c, i * 33);
    expect(v!).toBeLessThan(-70);
    expect(v!).toBeGreaterThan(-110);
  });
});
