/**
 * Per-view coached sequences: one sequence (same steps, calls and checks), with a step detector and
 * start position per camera view (detectByView / readyByView / readyCueByView).
 */
import { describe, expect, it } from "vitest";
import { LiveViewEngine } from "./engine";
import { sequenceForView } from "./sequence";
import { ctx, makePose } from "./testing/synthetic";
import { validateLiveScript } from "./validate";
import type { LiveCheckSpec, LiveScript, PoseCondition, SequenceSpec } from "./types";
import type { Landmark } from "../pose/types";

const REACH_SIDE: PoseCondition = { source: "hand-forward", max: -0.3, hysteresis: 0.05 };
const STEP_REAR: PoseCondition = { source: "stride-width", min: 0.3, hysteresis: 0.05 };
const STILL: PoseCondition = { source: "hip-position", transform: "abs-rate", max: 0.06, hysteresis: 0.03, holdMs: 300 };

const SEQ: SequenceSpec = {
  steps: [
    { id: "a", cue: "Step in", detect: REACH_SIDE, detectByView: { rear: STEP_REAR }, timeoutMs: 3000 },
    { id: "b", cue: "Hold it", detect: STILL, timeoutMs: 3000 },
  ],
  ready: { source: "stride-width", max: 0.2, hysteresis: 0.03 },
  readyCue: "Side-on, chest to the phone.",
  readyByView: { rear: { source: "plant-foot-direction", max: 40, hysteresis: 8 } },
  readyCueByView: { rear: "Face the target." },
  restMs: 1000,
  defaultTempo: "slow",
};

const check = (id: string, views: LiveCheckSpec["views"], over: Partial<LiveCheckSpec> = {}): LiveCheckSpec => ({
  id,
  label: id,
  measures: "A test check that measures something from this view.",
  measure: { kind: "value", source: "stride-width", aggregate: "max" },
  pass: { max: 1 },
  warnMargin: 0.1,
  views,
  cues: { aboveMax: ["Less"], pass: ["Good"], fixed: "Better", cantSee: "Can't see" },
  ...over,
});

function script(seq: SequenceSpec, checks: LiveCheckSpec[] = [check("w-side", ["side"]), check("w-rear", ["rear"])]): LiveScript {
  return {
    repType: "sequence",
    intro: "Test",
    safety: "Test",
    limits: "Test",
    views: [
      { view: "side", repTarget: 3, placement: "Side", instructions: "Go", needsTarget: true },
      { view: "rear", repTarget: 3, placement: "Rear", instructions: "Go", needsTarget: false },
    ],
    checks,
    sequence: seq,
  };
}

describe("sequenceForView", () => {
  it("uses a view's own detector, start position and cue, and the shared ones elsewhere", () => {
    const rear = sequenceForView(SEQ, "rear");
    const side = sequenceForView(SEQ, "side");
    expect(rear.steps[0]!.detect).toBe(STEP_REAR);
    expect(side.steps[0]!.detect).toBe(REACH_SIDE);
    expect(rear.steps[1]!.detect).toBe(STILL);
    expect(rear.ready?.source).toBe("plant-foot-direction");
    expect(side.ready?.source).toBe("stride-width");
    expect(rear.readyCue).toBe("Face the target.");
    expect(side.readyCue).toBe("Side-on, chest to the phone.");
  });

  it("keeps step ids, calls and checks, and drops the per-view maps", () => {
    const rear = sequenceForView(SEQ, "rear");
    expect(rear.steps.map((s) => [s.id, s.cue])).toEqual([["a", "Step in"], ["b", "Hold it"]]);
    expect(rear.steps[0]).not.toHaveProperty("detectByView");
    expect(rear).not.toHaveProperty("readyByView");
    expect(rear).not.toHaveProperty("readyCueByView");
  });
});

describe("validateLiveScript — per-view sequences", () => {
  it("accepts a detector that only one view can measure when the other view has its own", () => {
    expect(validateLiveScript(script(SEQ))).toEqual([]);
  });

  it("rejects a step whose shared detector can't be measured from a view without its own", () => {
    const { detectByView: _drop, ...a } = SEQ.steps[0]!;
    void _drop;
    const problems = validateLiveScript(script({ ...SEQ, steps: [a, SEQ.steps[1]!] }));
    expect(problems).toContain("A sequence detector can't be measured from the rear view");
  });

  it("rejects detectors and start positions for views the drill doesn't use", () => {
    const seq: SequenceSpec = { ...SEQ, steps: [{ ...SEQ.steps[0]!, detectByView: { rear: STEP_REAR, front: STEP_REAR } }, SEQ.steps[1]!], readyCueByView: { front: "Hi there." } };
    const problems = validateLiveScript(script(seq));
    expect(problems).toContain("Sequence step a has a detector for the front view, which the drill doesn't use");
    expect(problems).toContain("The sequence has a start position or cue for the front view, which the drill doesn't use");
  });

  it("checks each view's own detectors against that view's framing", () => {
    const s = script(SEQ);
    s.views[1] = { ...s.views[1]!, framing: "upper-body" };
    // The rear start position needs the feet; the shared side one isn't used from behind.
    expect(validateLiveScript(s).some((p) => p.includes("needs the ankles") || p.includes("needs the feet"))).toBe(true);
  });

  it("accepts step:<id>:end in windows and rejects unknown steps", () => {
    const ok = check("w-rear", ["rear"], { window: { from: "step:a", to: "step:a:end" } });
    expect(validateLiveScript(script(SEQ, [check("w-side", ["side"]), ok]))).toEqual([]);
    const bad = check("w-rear", ["rear"], { window: { from: "step:a", to: "step:zz:end" } });
    expect(validateLiveScript(script(SEQ, [check("w-side", ["side"]), bad]))).toContain("Check w-rear refers to unknown sequence step step:zz:end");
  });
});

describe("validateLiveScript — low-confidence values", () => {
  const roll = check("roll", ["rear"], { measure: { kind: "value", source: "wrist-roll", aggregate: "range" }, pass: { max: 40 } });

  it("allows a low-confidence check only after all the others", () => {
    expect(validateLiveScript(script(SEQ, [check("w-side", ["side"]), check("w-rear", ["rear"]), roll]))).toEqual([]);
    expect(validateLiveScript(script(SEQ, [roll, check("w-side", ["side"]), check("w-rear", ["rear"])]))).toContain(
      "Check roll uses a low-confidence value, so it must come after all the other checks",
    );
  });

  it("never uses a low-confidence value to detect a step", () => {
    const seq: SequenceSpec = { ...SEQ, steps: [SEQ.steps[0]!, { ...SEQ.steps[1]!, detect: { source: "wrist-roll", min: 10, hysteresis: 5 } }] };
    expect(validateLiveScript(script(seq))).toContain("A sequence detector uses a low-confidence value (rear view); use it only in checks");
  });
});

describe("LiveViewEngine — a sequence run from behind uses the rear detectors", () => {
  /** Rear view, RHBH: plant (right) ankle at x, feet together at x = 0.46. */
  const feet = (x: number): Landmark[] => makePose({ rightAnkle: { x, y: 0.88 }, rightHeel: { x, y: 0.9 }, rightFootIndex: { x: x - 0.08, y: 0.9 } });

  function runRear(seq: SequenceSpec): number {
    const s = script({ ...seq, ready: undefined, readyByView: undefined });
    const engine = new LiveViewEngine(s, 1, ctx({ view: "rear", targetDir: null, bodyHeight: 0.68 }), undefined, { freeReps: true });
    let t = 0;
    const frames = [...Array<Landmark[]>(40).fill(feet(0.46)), ...Array<Landmark[]>(60).fill(feet(0.2))];
    for (const f of frames) {
      engine.step(f, t);
      t += 33;
    }
    return engine.count;
  }

  it("counts the rep with the rear detector", () => {
    expect(runRear(SEQ)).toBe(1);
  });

  it("would never see step 1 with the side detector (hand-forward can't be read from behind)", () => {
    const { detectByView: _drop, ...a } = SEQ.steps[0]!;
    void _drop;
    expect(runRear({ ...SEQ, steps: [a, SEQ.steps[1]!] })).toBe(0);
  });
});
