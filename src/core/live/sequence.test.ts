import { describe, expect, it } from "vitest";
import { SpeechLatencyMeter, CueThrottler } from "./cueThrottler";
import { LiveViewEngine } from "./engine";
import { SequenceRunner, TEMPO_PARAMS } from "./sequence";
import { armPose, ctx } from "./testing/synthetic";
import type { LiveCheckSpec, LiveScript, SequenceSpec, Tempo } from "./types";

/** Reach back → pull through → hold the pocket (side view, upper-body). */
const SEQ: SequenceSpec = {
  restMs: 1500,
  defaultTempo: "slow",
  steps: [
    { id: "reach-back", cue: "Reach back", reCue: "Reach back further", detect: { source: "hand-forward", max: -0.3, hysteresis: 0.06, holdMs: 200 }, timeoutMs: 4000 },
    { id: "pull-through", cue: "Pull through, elbow first", reCue: "Elbow leads. Pull through.", detect: { source: "hand-forward", min: -0.2, hysteresis: 0.05 }, timeoutMs: 4000 },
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
  views: [{ view: "side", framing: "upper-body", repTarget: 3, placement: "Side", instructions: "Go", needsTarget: true }],
  checks: [ELBOW],
  sequence: SEQ,
};
const C = ctx({ framing: "upper-body", bodyHeight: 0.68 });

/**
 * A synthetic thrower who reacts to the calls: after hearing a call (speech delay + reaction
 * time) they move the hand to that step's position over `moveMs`.
 */
class Person {
  /** Movements in time order: from each start time, move to the target over moveMs. */
  private moves: { start: number; to: number }[] = [];
  constructor(
    private readonly targets: Record<string, number>,
    private readonly latencyMs: number,
    private readonly reactMs = 250,
    private readonly moveMs = 400,
  ) {}
  hear(text: string, t: number): void {
    const target = this.targets[text];
    if (target !== undefined) this.moves.push({ start: t + this.latencyMs + this.reactMs, to: target });
  }
  at(t: number): number {
    let v = 0;
    for (const m of this.moves) {
      if (t < m.start) break;
      v = v + (m.to - v) * Math.min(1, (t - m.start) / this.moveMs);
    }
    return v;
  }
}

const ALL = { "Reach back": -0.45, "Reach back further": -0.45, "Pull through, elbow first": -0.1, "Elbow leads. Pull through.": -0.1, "Hold the pocket": 0.05 };

function run(opts: { tempo: Tempo; latencyMs?: number; targets?: Record<string, number>; ms: number; elbow?: "ahead" | "behind"; person?: (t: number) => number }) {
  const latency = opts.latencyMs ?? 250;
  const e = new LiveViewEngine(SCRIPT, 0, C, new CueThrottler(), { tempo: opts.tempo, speechLatencyMs: latency });
  const p = new Person(opts.targets ?? ALL, latency);
  const said: { t: number; text: string; kind: string }[] = [];
  const reaches: { step: number; t: number }[] = [];
  let lastStep = -1;
  for (let t = 0; t <= opts.ms; t += 33) {
    const hf = opts.person ? opts.person(t) : p.at(t);
    const o = e.step(armPose(hf, opts.elbow ?? "ahead"), t);
    if (o.cue) {
      said.push({ t, text: o.cue.text, kind: o.cue.kind });
      p.hear(o.cue.text, t);
    }
    const si = o.sequence?.stepIndex ?? -1;
    if (si !== lastStep && si > lastStep) reaches.push({ step: si, t });
    lastStep = si;
  }
  return { e, said, reaches };
}

describe("coached sequence (synthetic landmarks)", () => {
  it("slow: calls each step in order and only after the body has done the previous one", () => {
    const { e, said, reaches } = run({ tempo: "slow", ms: 9000 });
    const texts = said.map((s) => s.text);
    expect(texts.slice(0, 4)).toEqual(["Reach back", "Pull through, elbow first", "Hold the pocket", "Good pocket."]);
    // "Pull through" came after step 1 (reach back) was detected, plus the slow gap minus the speech delay.
    const reached1 = reaches.find((r) => r.step === 1)!.t;
    const pull = said.find((s) => s.text.startsWith("Pull"))!.t;
    expect(pull - reached1).toBeGreaterThanOrEqual(TEMPO_PARAMS.slow.gapMs - 250 - 34);
    expect(pull - reached1).toBeLessThanOrEqual(TEMPO_PARAMS.slow.gapMs - 250 + 34);
    expect(e.reps).toHaveLength(1);
    expect(e.reps[0]!.steps!.every((s) => s.reachedMs !== null)).toBe(true);
    expect(e.reps[0]!.checks[0]!.status).toBe("pass");
  });

  it("waits: no next call until the step is seen; gentle re-cue after the timeout, then a reset", () => {
    const targets = { "Reach back": -0.45 }; // never pulls through
    const { e, said } = run({ tempo: "slow", targets, ms: 26000 });
    const texts = said.map((s) => s.text);
    expect(texts).not.toContain("Hold the pocket");
    expect(texts.filter((x) => x === "Elbow leads. Pull through.")).toHaveLength(2);
    expect(texts).toContain("Let's reset and go again.");
    expect(e.reps).toHaveLength(0);
    // The first re-cue only after the call was heard plus the 4 s timeout.
    const first = said.find((s) => s.text.startsWith("Pull"))!.t;
    const re = said.find((s) => s.text === "Elbow leads. Pull through.")!.t;
    expect(re - first).toBeGreaterThan(4000);
  });

  it("game speed: only the first call; the rest is tracked silently and feedback comes after", () => {
    // A real-speed move: reach back, then straight through to the pocket and hold.
    const person = (t: number) => (t < 1300 ? 0 : t < 1700 ? -0.45 : t < 1800 ? -0.1 : 0.05);
    const { e, said } = run({ tempo: "game", ms: 3500, person, elbow: "behind" });
    expect(said[0]!.text).toBe("Reach back");
    expect(said.filter((s) => s.kind === "step")).toHaveLength(1);
    expect(e.reps).toHaveLength(1);
    expect(said[1]!.text).toBe("Elbow ahead of your chest");
  });

  it("checks are scored at their step: a collapsed elbow in the pocket gives that feedback", () => {
    const { e, said } = run({ tempo: "slow", ms: 9000, elbow: "behind" });
    expect(e.reps[0]!.checks[0]!.status).toBe("fail");
    expect(said.map((s) => s.text)).toContain("Elbow ahead of your chest");
  });

  it("medium: the next call is started early so it is heard as the step completes", () => {
    const latency = 400;
    const { said, reaches } = run({ tempo: "medium", latencyMs: latency, ms: 6000 });
    const pull = said.find((s) => s.text.startsWith("Pull"))!.t;
    const reached = reaches.find((r) => r.step === 1)!.t;
    // Called BEFORE reach-back was complete (pre-announced), and heard close to the moment it was.
    expect(pull).toBeLessThan(reached);
    expect(Math.abs(pull + latency - reached)).toBeLessThan(250);
  });

  it("a pass-through step gets no slow-tempo pause after it", () => {
    const pass: SequenceSpec = { ...SEQ, steps: SEQ.steps.map((s, i) => (i === 0 ? { ...s, passThrough: true } : s)) };
    const r = new SequenceRunner(pass, { tempo: "slow", speechLatencyMs: 200, speechMs: () => 500 });
    const normal = new SequenceRunner(SEQ, { tempo: "slow", speechLatencyMs: 200, speechMs: () => 500 });
    const gapAfterReach = (runner: SequenceRunner) => {
      let reachedAt: number | null = null;
      for (let t = 0; t <= 6000; t += 33) {
        const hf = t < 1500 ? 0 : -0.45; // in reach-back from 1.5 s
        const u = runner.update(() => hf, true, false, t);
        if (reachedAt === null && u.stepIndex === 1) reachedAt = t;
        if (u.cue?.text === "Pull through, elbow first") return t - reachedAt!;
      }
      return null;
    };
    expect(gapAfterReach(r)).toBe(0);
    expect(gapAfterReach(normal)).toBeGreaterThanOrEqual(TEMPO_PARAMS.slow.gapMs - 200 - 33);
  });

  it("the speech delay is subtracted: a longer delay means an earlier call", () => {
    const at = (latencyMs: number) => {
      const { said, reaches } = run({ tempo: "slow", latencyMs, ms: 6000 });
      return said.find((s) => s.text.startsWith("Pull"))!.t - reaches.find((r) => r.step === 1)!.t;
    };
    expect(at(100) - at(600)).toBeGreaterThan(450);
  });
});

describe("SequenceRunner on its own", () => {
  const opts = { tempo: "slow" as Tempo, speechLatencyMs: 200, speechMs: () => 500 };

  it("waits for a still, visible person before the first call, and for speech to finish", () => {
    const r = new SequenceRunner(SEQ, opts);
    const read = () => 0;
    expect(r.update(read, true, false, 0).cue).toBeNull();
    expect(r.update(read, true, false, 900).cue).toBeNull();
    expect(r.update(read, true, true, 1100).cue).toBeNull(); // still talking
    expect(r.update(read, true, false, 1133).cue?.text).toBe("Reach back");
  });

  it("uses the start-position condition and says the ready cue when it waits long", () => {
    const r = new SequenceRunner({ ...SEQ, ready: { source: "hand-forward", min: -0.1, max: 0.1, hysteresis: 0.05 }, readyCue: "Hand by your chest" }, opts);
    let cue = null;
    for (let t = 0; t <= 6000 && !cue; t += 33) cue = r.update(() => 0.5, true, false, t).cue;
    expect(cue?.text).toBe("Hand by your chest");
    let start = null;
    for (let t = 6033; t <= 8000 && !start; t += 33) start = r.update(() => 0, true, false, t).cue;
    expect(start?.text).toBe("Reach back");
  });

  it("abandons the rep when the person leaves the picture", () => {
    const r = new SequenceRunner(SEQ, opts);
    for (let t = 0; t <= 1100; t += 33) r.update(() => 0, true, false, t);
    let rep = null;
    for (let t = 1133; t <= 4000 && !rep; t += 33) rep = r.update(() => null, false, false, t).rep;
    expect(rep?.completed).toBe(false);
  });
});

describe("speech delay meter", () => {
  it("uses a fallback until measured, then the median of recent delays", () => {
    const m = new SpeechLatencyMeter(250);
    expect(m.latencyMs).toBe(250);
    for (const x of [120, 900, 140, 130, -5, 99999]) m.add(x);
    expect(m.measured).toBe(true);
    expect(m.latencyMs).toBe(135);
  });
});
