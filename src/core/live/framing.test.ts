import { describe, expect, it } from "vitest";
import { missingParts, resolveRole, roleName } from "./framing";
import { computeMetric, frameBodyHeight, frameBodyScale, frameLegScale, frameTorsoScale } from "./metrics";
import { ctx, makePose, transformPose } from "./testing/synthetic";
import { validateLiveScript } from "./validate";
import { LM, type Landmark } from "../pose/types";
import type { LiveCheckSpec, LiveScript } from "./types";

const hide = (l: Landmark[], idx: number[]) => l.map((p, i) => (idx.includes(i) ? { ...p, visibility: 0.05 } : p));
const ANKLES_FEET = [LM.leftAnkle, LM.rightAnkle, LM.leftHeel, LM.rightHeel, LM.leftFootIndex, LM.rightFootIndex];
const KNEES = [LM.leftKnee, LM.rightKnee];

describe("body size without the feet or the head", () => {
  it("upper-body scale uses the torso, never the ankles, and lands near the full-body estimate", () => {
    const full = frameBodyHeight(makePose(), 1)!;
    const noFeet = hide(makePose(), [...ANKLES_FEET, ...KNEES]);
    expect(frameBodyHeight(noFeet, 1)).toBeNull();
    const upper = frameBodyScale(noFeet, 1, "upper-body")!;
    expect(upper).not.toBeNull();
    expect(Math.abs(upper - full) / full).toBeLessThan(0.15);
    // Hiding the feet changes nothing for upper-body framing.
    expect(frameBodyScale(makePose(), 1, "upper-body")).toBeCloseTo(upper, 9);
  });

  it("torso scale doesn't change when the body turns (unlike shoulder width)", () => {
    const facing = makePose();
    const turned = makePose({ leftShoulder: { x: 0.51, y: 0.3 }, rightShoulder: { x: 0.49, y: 0.3 }, leftHip: { x: 0.505, y: 0.55 }, rightHip: { x: 0.495, y: 0.55 } });
    expect(frameTorsoScale(turned, 1)).toBeCloseTo(frameTorsoScale(facing, 1)!, 6);
  });

  it("torso scale grows with the person in the picture (closer camera) and needs only one side when side-on", () => {
    const near = transformPose(makePose(), 1.3);
    expect(frameTorsoScale(near, 1)! / frameTorsoScale(makePose(), 1)!).toBeCloseTo(1.3, 6);
    const oneSide = hide(makePose(), [LM.leftShoulder, LM.leftHip]);
    expect(frameTorsoScale(oneSide, 1)).toBeCloseTo(frameTorsoScale(makePose(), 1)!, 2);
  });

  it("lower-body scale uses leg length and doesn't shrink when the knees bend", () => {
    const straight = frameLegScale(makePose(), 1)!;
    // Same thigh and shin lengths, knee pushed forward (bent).
    const bent = makePose({
      leftHip: { x: 0.54, y: 0.584 }, rightHip: { x: 0.46, y: 0.584 },
      leftKnee: { x: 0.64, y: 0.72 }, rightKnee: { x: 0.56, y: 0.72 },
      leftAnkle: { x: 0.54, y: 0.845 }, rightAnkle: { x: 0.46, y: 0.845 },
    });
    expect(frameLegScale(bent, 1)!).toBeCloseTo(straight, 1);
    expect(frameBodyScale(hide(makePose(), [LM.nose, LM.leftShoulder, LM.rightShoulder]), 1, "lower-body")).toBeCloseTo(straight, 9);
  });

  it("upper-body framing still gives the arm angles with the feet out of the picture", () => {
    const pocket = hide(
      makePose({ rightShoulder: { x: 0.45, y: 0.3 }, leftShoulder: { x: 0.6, y: 0.3 }, rightHip: { x: 0.47, y: 0.55 }, leftHip: { x: 0.57, y: 0.55 }, rightElbow: { x: 0.31, y: 0.33 } }),
      [...ANKLES_FEET, ...KNEES],
    );
    expect(frameBodyHeight(pocket, 1)).toBeNull();
    expect(computeMetric("shoulder-arm-angle", pocket, ctx({ framing: "upper-body" })).value!).toBeGreaterThan(120);
  });
});

describe("roles", () => {
  it("map throw/off/plant/trail to the right landmarks for each thrower", () => {
    expect(resolveRole("throw-elbow", "backhand", "right")).toBe(LM.rightElbow);
    expect(resolveRole("off-shoulder", "backhand", "left")).toBe(LM.rightShoulder);
    expect(resolveRole("plant-knee", "forehand", "right")).toBe(LM.leftKnee);
    expect(resolveRole("trail-toe", "backhand", "right")).toBe(LM.leftFootIndex);
    expect(roleName("throw-elbow")).toBe("throwing elbow");
  });
  it("framing parts", () => {
    expect(missingParts("upper-body", ["knees", "elbows"])).toEqual(["knees"]);
    expect(missingParts("lower-body", ["hips", "feet"])).toEqual([]);
  });
});

const CHECK = (over: Partial<LiveCheckSpec>): LiveCheckSpec => ({
  id: "c",
  label: "C",
  measures: "Something measured for the test.",
  measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "median" },
  pass: { min: 90 },
  warnMargin: 5,
  views: ["side"],
  cues: { belowMin: ["Up"], pass: ["Good"], fixed: "Fixed", cantSee: "Can't see" },
  ...over,
});
const SCRIPT = (over: Partial<LiveScript> = {}, view: Partial<LiveScript["views"][number]> = {}): LiveScript => ({
  repType: "slow-rep",
  intro: "Test drill",
  safety: "Be careful",
  limits: "Only a test of limits",
  views: [{ view: "side", framing: "upper-body", repTarget: 3, placement: "Somewhere sensible", instructions: "Do it", needsTarget: true, rep: { signal: "hand-forward", armBelow: -0.3, activeMin: -0.2, activeMax: 0.2, exitMargin: 0.05, minActiveMs: 300 }, ...view }],
  checks: [CHECK({})],
  ...over,
});

describe("validateLiveScript (framing compatibility)", () => {
  it("accepts an upper-body arm drill", () => {
    expect(validateLiveScript(SCRIPT())).toEqual([]);
  });

  it("rejects a knee check in an upper-body view", () => {
    const p = validateLiveScript(SCRIPT({ checks: [CHECK({}), CHECK({ id: "k", measure: { kind: "value", source: "knee-angle", aggregate: "min" }, pass: { max: 120 }, cues: { aboveMax: ["Lower"], pass: ["Good"], fixed: "Ok", cantSee: "No" } })] }));
    expect(p.join("\n")).toMatch(/Check k needs the knees, ankles, which upper-body framing doesn't show/);
  });

  it("rejects joint angles, steps, sway, gaps and rate checks that need parts outside the framing", () => {
    const bad = [
      CHECK({ id: "a", measure: { kind: "value", source: { angle: ["plant-hip", "plant-knee", "plant-ankle"] }, aggregate: "min" } }),
      CHECK({ id: "b", measure: { kind: "steps", foot: "any" } }),
      CHECK({ id: "d", measure: { kind: "gap", from: "plant", to: "hip-turn-start" } }),
      CHECK({ id: "e", measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "median" }, window: { from: "plant", to: "rep-end" } }),
    ];
    const p = validateLiveScript(SCRIPT({ checks: [CHECK({}), ...bad] }));
    for (const id of ["a", "b", "d", "e"]) expect(p.some((x) => x.startsWith(`Check ${id} needs`)), id).toBe(true);
    const lower = validateLiveScript(SCRIPT({ checks: [CHECK({ id: "s", measure: { kind: "sway", point: "head", axis: "x" }, pass: { max: 0.05 }, cues: { aboveMax: ["Still"], pass: ["Good"], fixed: "Ok", cantSee: "No" } })] }, { framing: "lower-body", rep: { signal: "stride-width", armBelow: 0.1, activeMin: 0.3, exitMargin: 0.05, minActiveMs: 0 } }));
    expect(lower.join("\n")).toMatch(/Check s needs the head/);
  });

  it("rejects a rep signal, a sequence detector or a required point outside the framing", () => {
    expect(validateLiveScript(SCRIPT({}, { framing: "lower-body" })).join("\n")).toMatch(/rep signal needs the wrists, shoulders/);
    expect(validateLiveScript(SCRIPT({}, { requiredLandmarks: ["plant-ankle"] })).join("\n")).toMatch(/Required point plant-ankle is outside upper-body/);
    const seq = SCRIPT(
      {
        repType: "sequence",
        sequence: {
          restMs: 1000,
          defaultTempo: "slow",
          steps: [
            { id: "one", cue: "Step", detect: { source: "stride-width", min: 0.3, hysteresis: 0.05 }, timeoutMs: 3000 },
            { id: "two", cue: "Pocket", detect: { source: "hand-forward", min: -0.2, hysteresis: 0.05 }, timeoutMs: 3000, checks: ["nope"] },
          ],
        },
      },
      { rep: undefined },
    );
    const p = validateLiveScript(seq).join("\n");
    expect(p).toMatch(/sequence detector needs the ankles/);
    expect(p).toMatch(/unknown check nope/);
  });

  it("needs the target side for hand-forward and reach-back, and checks event names", () => {
    expect(validateLiveScript(SCRIPT({}, { needsTarget: false })).join("\n")).toMatch(/rep signal needs the target side/);
    const p = validateLiveScript(SCRIPT({ checks: [CHECK({ window: { from: "step:missing" } })] })).join("\n");
    expect(p).toMatch(/unknown sequence step step:missing/);
  });
});
