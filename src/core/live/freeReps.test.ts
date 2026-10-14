import { describe, expect, it } from "vitest";
import { CueThrottler } from "./cueThrottler";
import { LiveViewEngine } from "./engine";
import { SequenceRunner } from "./sequence";
import { armPose, ctx } from "./testing/synthetic";
import type { LiveCheckSpec, LiveScript, SequenceSpec } from "./types";

/** Reach back → pull through → hold the pocket (side view, upper-body). */
const SEQ: SequenceSpec = {
  restMs: 1500,
  defaultTempo: "slow",
  steps: [
    { id: "reach-back", cue: "Reach back", detect: { source: "hand-forward", max: -0.3, hysteresis: 0.06, holdMs: 200 }, timeoutMs: 4000 },
    { id: "pull-through", cue: "Pull through", detect: { source: "hand-forward", min: -0.2, hysteresis: 0.05 }, timeoutMs: 4000 },
    { id: "pocket", cue: "Hold the pocket", detect: { source: "hand-forward", min: -0.2, max: 0.22, hysteresis: 0.06, holdMs: 800 }, timeoutMs: 4000, checks: ["elbow-ahead"] },
  ],
};
const ELBOW: LiveCheckSpec = {
  id: "elbow-ahead",
  label: "Elbow ahead",
  measures: "Shoulder line to upper arm angle in the pocket.",
  measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "median" },
  pass: { min: 90 },
  warnMargin: 10,
  views: ["side"],
  cues: { belowMin: ["Elbow ahead of your chest"], pass: ["Good pocket."], fixed: "That's it.", cantSee: "Face the phone." },
};
const SCRIPT: LiveScript = {
  repType: "sequence",
  intro: "Test",
  safety: "Test",
  limits: "Test",
  views: [{ view: "side", framing: "upper-body", repTarget: 10, placement: "Side", instructions: "Go", needsTarget: true }],
  checks: [ELBOW],
  sequence: SEQ,
};
const C = ctx({ framing: "upper-body", bodyHeight: 0.68 });

/** A full-speed rep every 3 s: still → reach back → through the pocket → follow-through. */
const fullSpeed = (t: number) => {
  const p = t % 3000;
  return p < 1000 ? 0 : p < 1300 ? -0.45 : p < 1400 ? -0.1 : p < 1600 ? 0.05 : p < 2000 ? 0.6 : 0;
};

function run(opts: { ms: number; person: (t: number) => number; elbow?: (t: number) => "ahead" | "behind"; freeReps?: boolean; onStep?: (e: LiveViewEngine, t: number) => void }) {
  const e = new LiveViewEngine(SCRIPT, 0, C, new CueThrottler(), { tempo: "slow", speechLatencyMs: 250, freeReps: opts.freeReps ?? true });
  const said: { t: number; text: string; kind: string }[] = [];
  let lastStatus = null as ReturnType<LiveViewEngine["step"]>["sequence"];
  for (let t = 0; t <= opts.ms; t += 33) {
    opts.onStep?.(e, t);
    const o = e.step(armPose(opts.person(t), opts.elbow?.(t) ?? "ahead"), t);
    lastStatus = o.sequence;
    if (o.cue) {
      said.push({ t, text: o.cue.text, kind: o.cue.kind });
      // Pretend the speech ends quickly.
      e.throttler.done(t + 300);
    }
  }
  return { e, said, lastStatus };
}

describe("free reps (coached-sequence drills)", () => {
  it("calls no steps, counts full-speed reps and gives one cue after each", () => {
    const { e, said, lastStatus } = run({ ms: 9900, person: fullSpeed });
    expect(said.filter((s) => s.kind === "step")).toHaveLength(0);
    expect(said.map((s) => s.text)).not.toContain("Reach back");
    expect(e.reps).toHaveLength(3);
    // One cue per rep, and a clean rep always gets praise.
    expect(said.map((s) => s.text)).toEqual(["Good pocket.", "Good pocket.", "Good pocket."]);
    expect(e.reps.every((r) => r.checks[0]!.status === "pass")).toBe(true);
    expect(lastStatus?.freeReps).toBe(true);
    expect(lastStatus?.cue).toBeNull();
  });

  it("the cue after a rep is the most important fault, not repeated more than twice in a row", () => {
    const { e, said } = run({ ms: 12900, person: fullSpeed, elbow: () => "behind" });
    expect(e.reps).toHaveLength(4);
    expect(e.reps.every((r) => r.checks[0]!.status === "fail")).toBe(true);
    const texts = said.map((s) => s.text);
    expect(texts.slice(0, 2)).toEqual(["Elbow ahead of your chest", "Elbow ahead of your chest"]);
    // The third rep in a row with the same fault isn't cued again (and isn't praised either).
    expect(texts.filter((x) => x === "Elbow ahead of your chest")).toHaveLength(3);
    expect(texts).toHaveLength(3);
    expect(texts).not.toContain("Good.");
    expect(texts).not.toContain("Good pocket.");
  });

  it("a slow rep counts when the pocket has been held", () => {
    // Reach back, pull through slowly, then hold the pocket and stay there.
    const person = (t: number) => (t < 1000 ? 0 : t < 1600 ? -0.45 : t < 2200 ? -0.1 : 0.05);
    const { e, said } = run({ ms: 4500, person });
    expect(e.reps).toHaveLength(1);
    const pocket = e.reps[0]!.steps!.find((s) => s.id === "pocket")!;
    expect(pocket.reachedMs! - pocket.onsetMs!).toBeGreaterThanOrEqual(800);
    expect(said.filter((s) => s.kind === "step")).toHaveLength(0);
  });

  it("a stalled attempt is dropped silently", () => {
    const person = (t: number) => (t < 1000 ? 0 : -0.45); // reaches back and stays there
    const { e, said } = run({ ms: 9000, person });
    expect(e.reps).toHaveLength(0);
    expect(said).toHaveLength(0);
  });

  it("doesn't start a rep from a position that was already held when watching started", () => {
    const r = new SequenceRunner(SEQ, { tempo: "slow", speechLatencyMs: 200, speechMs: () => 500, freeReps: true });
    // Reaching back from the start, then pulling through: no rep (step 1 was never "seen" begin).
    const reads = (t: number) => (t < 2000 ? -0.45 : t < 2300 ? -0.1 : 0.05);
    let rep = null;
    for (let t = 0; t <= 4000 && !rep; t += 33) rep = r.update(() => reads(t), true, false, t).rep;
    expect(rep).toBeNull();
  });

  it("can be switched on and off during a session", () => {
    // Off for the first 3 s (the coach calls "Reach back"), then free reps.
    const { said } = run({
      ms: 9000,
      person: fullSpeed,
      freeReps: false,
      onStep: (e, t) => {
        if (t >= 3000) e.setFreeReps(true);
      },
    });
    const steps = said.filter((s) => s.kind === "step");
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every((s) => s.t < 3000)).toBe(true);
  });
});
