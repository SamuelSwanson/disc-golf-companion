import { describe, expect, it } from "vitest";
import { LiveViewEngine, type StepOutput } from "./engine";
import { buildSummary } from "./summary";
import { ctx, makePose } from "./testing/synthetic";
import type { LiveCheckSpec, LiveScript, RepType } from "./types";
import type { Landmark } from "../pose/types";

/** Side-on squat pose with the given knee angle (deg) and trunk lean from vertical (deg). */
function squat(knee: number, lean = 10): Landmark[] {
  const r = (d: number) => (d * Math.PI) / 180;
  const a = r((180 - knee) / 2);
  const A = { x: 0.5, y: 0.88 };
  const K = { x: A.x + 0.16 * Math.sin(a), y: A.y - 0.16 * Math.cos(a) };
  const H = { x: K.x - 0.17 * Math.sin(a), y: K.y - 0.17 * Math.cos(a) };
  const S = { x: H.x + 0.25 * Math.sin(r(lean)), y: H.y - 0.25 * Math.cos(r(lean)) };
  const N = { x: S.x + 0.02, y: S.y - 0.1 };
  return makePose({
    nose: N,
    leftShoulder: S, rightShoulder: { x: S.x + 0.01, y: S.y },
    leftHip: H, rightHip: { x: H.x + 0.01, y: H.y },
    leftKnee: K, rightKnee: { x: K.x + 0.01, y: K.y },
    leftAnkle: A, rightAnkle: { x: A.x + 0.01, y: A.y },
  });
}

const DEPTH: LiveCheckSpec = {
  id: "depth", label: "Depth", measures: "Smallest knee angle in the rep.", measure: { kind: "value", source: "knee-angle", aggregate: "min" },
  pass: { max: 115 }, warnMargin: 5, views: ["side"],
  cues: { aboveMax: ["Go lower"], pass: ["Good depth"], fixed: "Better depth", cantSee: "Can't see legs" },
};
const CHEST: LiveCheckSpec = {
  id: "chest", label: "Chest", measures: "Trunk lean from vertical.", measure: { kind: "value", source: "trunk-lean", aggregate: "max" },
  pass: { max: 50 }, warnMargin: 5, views: ["side"],
  cues: { aboveMax: ["Chest up"], pass: ["Good posture"], fixed: "Chest is up now", cantSee: "Can't see back" },
};

function script(repType: RepType, checks = [CHEST, DEPTH]): LiveScript {
  return {
    repType, intro: "Test", safety: "Test", limits: "Test",
    views: [{ view: "side", repTarget: 4, placement: "Side", instructions: "Go", needsTarget: false, rep: { signal: "knee-angle", armAbove: 160, activeMax: 140, exitMargin: 10, minActiveMs: 250 } }],
    checks,
  };
}

/** Runs frames through the engine at 30 fps, faking speech that ends when estimated. */
function run(engine: LiveViewEngine, frames: (Landmark[] | null)[], t0 = 0): { outs: StepOutput[]; said: string[]; t: number } {
  const outs: StepOutput[] = [];
  const said: string[] = [];
  let t = t0;
  for (const f of frames) {
    const o = engine.step(f, t);
    if (o.cue) said.push(o.cue.text);
    outs.push(o);
    t += 33;
  }
  return { outs, said, t };
}

/** One squat: stand 1 s, down to `bottom` over 1 s, up over 1 s, stand 1 s. */
function squatRep(bottom: number, lean = 10): Landmark[][] {
  const f: Landmark[][] = [];
  for (let i = 0; i < 30; i++) f.push(squat(175, lean));
  for (let i = 0; i <= 30; i++) f.push(squat(175 - ((175 - bottom) * i) / 30, lean));
  for (let i = 0; i <= 30; i++) f.push(squat(bottom + ((175 - bottom) * i) / 30, lean));
  for (let i = 0; i < 30; i++) f.push(squat(175, lean));
  return f;
}

describe("LiveViewEngine — workout reps", () => {
  it("counts reps on screen; good reps get silence, with praise now and then", () => {
    const e = new LiveViewEngine(script("workout-rep"), 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    const { said, outs } = run(e, [...squatRep(90), ...squatRep(90), ...squatRep(90), ...squatRep(90)]);
    expect(outs.at(-1)!.count).toBe(4);
    expect(e.reps).toHaveLength(4);
    expect(e.reps.every((r) => r.checks.every((c) => c.status === "pass"))).toBe(true);
    // Praise on the first clean rep and every third after it; no rep numbers, no "that's all".
    expect(said).toEqual(["Good posture", "Good posture"]);
  });

  it("says the same fault once, then stays quiet for a rep", () => {
    const e = new LiveViewEngine(script("workout-rep"), 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    const { said, outs } = run(e, [...squatRep(135), ...squatRep(135), ...squatRep(135), ...squatRep(135)]);
    const cueRep = outs.filter((o) => o.cue).map((o) => o.count);
    expect(said).toEqual(["Go lower", "Go lower"]);
    // Reps 1 and 3 are cued; reps 2 and 4 (the same fault again) are quiet.
    expect(cueRep).toEqual([1, 3]);
  });

  it("a different fault on the next rep is still said", () => {
    const e = new LiveViewEngine(script("workout-rep"), 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    const { said } = run(e, [...squatRep(135), ...squatRep(90, 70)]);
    expect(said).toEqual(["Go lower", "Chest up"]);
  });

  it("praises a fault that got fixed on the next rep", () => {
    const e = new LiveViewEngine(script("workout-rep"), 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    const { said } = run(e, [...squatRep(135), ...squatRep(90)]);
    expect(said).toEqual(["Go lower", "Better depth"]);
  });

  it("full-speed reps: only one short cue after the rep, no count", () => {
    const e = new LiveViewEngine(script("full-speed-rep"), 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    const { said } = run(e, [...squatRep(135, 70)]);
    expect(said).toEqual(["Chest up"]);
  });
});

describe("LiveViewEngine — live cues (slow reps)", () => {
  it("cues a fault during the rep and praises the fix", () => {
    const e = new LiveViewEngine(script("slow-rep", [CHEST]), 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    const frames: Landmark[][] = [];
    for (let i = 0; i < 20; i++) frames.push(squat(175, 10));
    for (let i = 0; i < 60; i++) frames.push(squat(110, 70)); // leaning far over, held 2 s
    for (let i = 0; i < 60; i++) frames.push(squat(110, 20)); // chest up
    const { said } = run(e, frames);
    expect(said).toEqual(["Chest up", "Chest is up now"]);
  });

  /** A slow squat held at the bottom for `holdFrames`, leaning `lean` from the way down to the way up. */
  function slowRep(bottom: number, lean: number, holdFrames = 180): Landmark[][] {
    const f: Landmark[][] = [];
    for (let i = 0; i < 30; i++) f.push(squat(175, 10));
    for (let i = 0; i <= 30; i++) f.push(squat(175 - ((175 - bottom) * i) / 30, lean));
    for (let i = 0; i < holdFrames; i++) f.push(squat(bottom, lean));
    for (let i = 0; i <= 30; i++) f.push(squat(bottom + ((175 - bottom) * i) / 30, lean));
    for (let i = 0; i < 30; i++) f.push(squat(175, 10));
    return f;
  }

  it("at most one fault cue per rep, even when two checks fail", () => {
    const e = new LiveViewEngine(script("slow-rep"), 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    const { outs } = run(e, slowRep(130, 70)); // too shallow AND leaning far over
    expect(e.reps).toHaveLength(1);
    expect(outs.filter((o) => o.cue?.kind === "fault")).toHaveLength(1);
  });

  it("the same live fault on consecutive reps: said once, then a quiet rep", () => {
    const e = new LiveViewEngine(script("slow-rep", [CHEST]), 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    // Each rep is ≈ 10 s, longer than the per-cue cooldown, so only the repeat rule keeps rep 2 quiet.
    const { outs } = run(e, [...slowRep(110, 70), ...slowRep(110, 70), ...slowRep(110, 70)]);
    expect(e.reps).toHaveLength(3);
    const faults = outs.map((o, i) => ({ o, i })).filter(({ o }) => o.cue?.kind === "fault");
    expect(faults.map(({ o }) => o.cue!.text)).toEqual(["Chest up", "Chest up"]);
    // Cued in reps 1 and 3 (the count is how many reps had finished when it was said).
    expect(faults.map(({ o }) => o.count)).toEqual([0, 2]);
  });

  it("says when the person leaves the picture", () => {
    const e = new LiveViewEngine(script("slow-rep", [CHEST]), 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    const { said, outs } = run(e, [...Array(10).fill(squat(175)), ...Array(70).fill(null)]);
    expect(outs.at(-1)!.personVisible).toBe(false);
    expect(said).toContain("Step back into the picture.");
  });

  it("reports the view complete at the rep target", () => {
    const e = new LiveViewEngine(script("workout-rep"), 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    const frames = [1, 2, 3, 4].flatMap(() => squatRep(90));
    const { outs } = run(e, frames);
    expect(outs.at(-1)!.viewComplete).toBe(true);
  });

  it("takes another rep target (a plan day's reps)", () => {
    const e = new LiveViewEngine(script("workout-rep"), 0, ctx({ targetDir: null, bodyHeight: 0.68 }), undefined, { repTarget: 2 });
    const { outs } = run(e, [1, 2].flatMap(() => squatRep(90)));
    expect(outs.at(-1)).toMatchObject({ count: 2, target: 2, viewComplete: true });
  });
});

describe("buildSummary", () => {
  it("reps per view, pass rates, most common fault and a suggested drill", () => {
    const s = script("workout-rep", [CHEST, { ...DEPTH, tryDrillId: "deeper-drill" }]);
    const e = new LiveViewEngine({ ...s, nextDrillId: "next-drill" }, 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    run(e, [...squatRep(135), ...squatRep(135), ...squatRep(90)]);
    const sum = buildSummary("squats", s, e.reps, { startedAt: "a", endedAt: "b" });
    expect(sum.totalReps).toBe(3);
    expect(sum.views).toEqual([{ view: "side", reps: 3, target: 4 }]);
    const depth = sum.checks.find((c) => c.id === "depth")!;
    expect(depth.passed).toBe(1);
    expect(depth.failed).toBe(2);
    expect(depth.passRate).toBeCloseTo(1 / 3);
    expect(sum.mostCommonFault).toEqual({ id: "depth", label: "Depth", count: 2 });
    expect(sum.suggestedDrillId).toBe("deeper-drill");

    const clean = buildSummary("squats", { ...s, nextDrillId: "next-drill" }, e.reps.slice(2), { startedAt: "a", endedAt: "b" });
    expect(clean.mostCommonFault).toBeNull();
    expect(clean.suggestedDrillId).toBe("next-drill");
  });
});

describe("LiveViewEngine — new drill shapes", () => {
  it("balance hold: 'hold your finish for 2 seconds', judged on sway over the hold", () => {
    const s: LiveScript = {
      repType: "hold", intro: "Test", safety: "Test", limits: "Test",
      views: [{ view: "side", repTarget: 2, placement: "Side", instructions: "Go", needsTarget: false, rep: { signal: "knee-angle", armAbove: 160, activeMax: 140, exitMargin: 10, minActiveMs: 0, holdMs: 2000 } }],
      checks: [{
        id: "still", label: "Still finish", measures: "Hip sway while holding the finish.",
        measure: { kind: "sway", point: "hip-mid", axis: "x" }, pass: { max: 0.03 }, warnMargin: 0.01, views: ["side"],
        cues: { aboveMax: ["Stay still in the finish"], pass: ["Solid finish."], fixed: "Steadier.", cantSee: "Can't see your hips" },
      }],
    };
    const e = new LiveViewEngine(s, 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    const wobbly = (i: number) => {
      const p = squat(110, 10);
      const dx = 0.03 * Math.sin(i / 3);
      return p.map((q, k) => (k === 23 || k === 24 ? { ...q, x: q.x + dx } : q));
    };
    const frames: Landmark[][] = [
      ...Array(30).fill(squat(175)), ...Array(80).fill(squat(110)), ...Array(30).fill(squat(175)),
      ...Array.from({ length: 80 }, (_, i) => wobbly(i)), ...Array(40).fill(squat(175)),
    ];
    const { said } = run(e, frames);
    expect(e.reps).toHaveLength(2);
    expect(e.reps[0]!.checks[0]!.status).toBe("pass");
    expect(e.reps[1]!.checks[0]!.status).toBe("fail");
    expect(said.some((x) => x.includes("Stay still in the finish"))).toBe(true);
  });

  it("run-up: a rep is one burst of travel (rate of hip position); the steps in it are counted", () => {
    const s: LiveScript = {
      repType: "full-speed-rep", intro: "Test", safety: "Test", limits: "Test",
      views: [{ view: "side", repTarget: 3, placement: "Side", instructions: "Go", needsTarget: false, rep: { signal: "hip-position", transform: "abs-rate", armBelow: 0.03, activeMin: 0.08, exitMargin: 0.04, minActiveMs: 500 } }],
      checks: [{
        id: "three-steps", label: "Three steps", measures: "Foot landings during the run-up.",
        measure: { kind: "steps", foot: "any" }, pass: { min: 3, max: 3 }, warnMargin: 0, views: ["side"],
        cues: { belowMin: ["Take all three steps"], aboveMax: ["One step too many"], pass: ["Three steps, good rhythm."], fixed: "Better", cantSee: "Can't see your feet" },
      }],
    };
    // Feet take turns: one slides 0.12 over 0.25 s then rests 0.35 s; the hips glide along.
    const frames: Landmark[][] = [];
    const pos = { right: 0.7, left: 0.76 };
    let hipX = 0.73;
    const pose = () => makePose({
      rightAnkle: { x: pos.right, y: 0.88 }, rightHeel: { x: pos.right, y: 0.9 }, rightFootIndex: { x: pos.right - 0.03, y: 0.92 },
      leftAnkle: { x: pos.left, y: 0.88 }, leftHeel: { x: pos.left, y: 0.9 }, leftFootIndex: { x: pos.left - 0.03, y: 0.92 },
      leftHip: { x: hipX + 0.04, y: 0.55 }, rightHip: { x: hipX - 0.04, y: 0.55 },
    });
    for (let i = 0; i < 40; i++) frames.push(pose());
    for (const f of ["right", "left", "right"] as const) {
      const start = pos[f];
      for (let i = 1; i <= 18; i++) {
        pos[f] = start - 0.12 * Math.min(1, i / 8);
        hipX -= 0.18 / 54; // the hips glide along at a steady pace
        frames.push(pose());
      }
    }
    for (let i = 0; i < 60; i++) frames.push(pose());
    const e = new LiveViewEngine(s, 0, ctx({ targetDir: null, bodyHeight: 0.68 }));
    const { said } = run(e, frames);
    expect(e.reps).toHaveLength(1);
    expect(e.reps[0]!.checks[0]!.value).toBe(3);
    expect(said).toEqual(["Three steps, good rhythm."]);
  });
});
