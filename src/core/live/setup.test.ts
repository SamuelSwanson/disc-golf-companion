import { describe, expect, it } from "vitest";
import { evaluateSetupFrame, facing, SetupTracker } from "./setup";
import { ctx, makePose, mirrorPose, transformPose } from "./testing/synthetic";
import { LM } from "../pose/types";

const C = ctx({ targetDir: null });
const issues = (l: ReturnType<typeof makePose> | null, c = C, needsTarget = false) => evaluateSetupFrame(l, c, { needsTarget }).issues;

describe("evaluateSetupFrame", () => {
  it("a centred, whole, clear body has no issues", () => {
    expect(issues(makePose())).toEqual([]);
  });

  it("no person", () => {
    expect(issues(null)).toEqual(["no-person"]);
  });

  it("feet cut off at the bottom", () => {
    expect(issues(transformPose(makePose(), 1, 0, 0.1))).toContain("feet-cut");
  });

  it("head cut off at the top", () => {
    expect(issues(transformPose(makePose(), 1, 0, -0.12))).toContain("head-cut");
  });

  it("too close when both ends are cut, too far when small", () => {
    expect(issues(transformPose(makePose(), 1.6))[0]).toBe("too-close");
    expect(issues(transformPose(makePose(), 0.45))).toContain("too-far");
  });

  it("off-centre: says which way in RAW image terms", () => {
    expect(issues(transformPose(makePose(), 0.9, -0.3))).toContain("shift-image-right");
    expect(issues(transformPose(makePose(), 0.9, 0.3))).toContain("shift-image-left");
  });

  it("poor visibility (dim light)", () => {
    expect(issues(makePose({}, 0.5))).toContain("low-visibility");
  });

  it("feet points that are hidden count as cut off", () => {
    const l = makePose();
    for (const i of [LM.leftHeel, LM.rightHeel, LM.leftFootIndex, LM.rightFootIndex]) l[i] = { ...l[i]!, visibility: 0.1 };
    expect(issues(l)).toContain("feet-cut");
  });

  it("side view: flags a stance that disagrees with the chosen target side", () => {
    // RHBH facing the camera: right shoulder/hip on image-left → stance says target image-left (−1).
    const sideOn = makePose();
    expect(issues(sideOn, ctx({ targetDir: -1 }), true)).toEqual([]);
    expect(issues(sideOn, ctx({ targetDir: 1 }), true)).toContain("target-mismatch");
  });
});

describe("SetupTracker", () => {
  it("is ready after ~1.5 s of good frames and calibrates body height", () => {
    const tr = new SetupTracker(C, { needsTarget: false });
    let s = tr.step(makePose(), 0);
    for (let t = 33; t < 1400; t += 33) s = tr.step(makePose(), t);
    expect(s.ready).toBe(false);
    for (let t = 1400; t < 1700; t += 33) s = tr.step(makePose(), t);
    expect(s.ready).toBe(true);
    expect(s.bodyHeight!).toBeCloseTo(0.68, 3);
    expect(s.maxShoulderWidth!).toBeCloseTo(0.12 / 0.68, 3);
  });

  it("an issue must persist before it is reported (one bad frame doesn't nag)", () => {
    const tr = new SetupTracker(C, { needsTarget: false });
    tr.step(makePose(), 0);
    const one = tr.step(transformPose(makePose(), 0.9, -0.3), 33);
    expect(one.issues).toEqual([]);
    let s = one;
    for (let t = 66; t < 700; t += 33) s = tr.step(transformPose(makePose(), 0.9, -0.3), t);
    expect(s.primary).toBe("shift-image-right");
  });

  it("a bad patch restarts the good-period countdown", () => {
    const tr = new SetupTracker(C, { needsTarget: false });
    for (let t = 0; t < 1000; t += 33) tr.step(makePose(), t);
    tr.step(null, 1000);
    const s = tr.step(makePose(), 1100);
    expect(s.progress).toBeLessThan(0.1);
  });
});

describe("facing", () => {
  it("facing the camera vs back to the camera", () => {
    expect(facing(makePose(), 1)).toBe("toward");
    // Back to the camera: left shoulder on image-left, face hidden.
    const back = makePose({ leftShoulder: { x: 0.44, y: 0.3 }, rightShoulder: { x: 0.56, y: 0.3 }, nose: { x: 0.5, y: 0.2, visibility: 0.1 } });
    expect(facing(back, 1)).toBe("away");
    expect(facing(mirrorPose(makePose()), 1)).toBe("toward");
  });
});

describe("framing-aware setup", () => {
  const upper = ctx({ targetDir: null, framing: "upper-body" });
  const lower = ctx({ targetDir: null, framing: "lower-body" });
  // Head to hips filling the picture, legs off the bottom edge.
  const headToHips = transformPose(makePose(), 1.4, 0, 0.12);
  // Hips to feet, head off the top edge.
  const hipsToFeet = transformPose(makePose(), 1.3, 0, -0.2);

  it("upper-body: head to hips is enough; it never asks for the feet", () => {
    expect(issues(headToHips, upper)).toEqual([]);
    expect(issues(headToHips)).toContain("feet-cut"); // the same picture fails a full-body drill
  });

  it("upper-body: hips off the bottom → hips-cut; head off the top → head-cut", () => {
    expect(issues(transformPose(makePose(), 1.4, 0, 0.35), upper)).toContain("hips-cut");
    expect(issues(transformPose(makePose(), 1.4, 0, -0.1), upper)).toContain("head-cut");
  });

  it("upper-body: too far / too close use the head-to-hips span", () => {
    expect(issues(transformPose(makePose(), 0.7, 0, -0.05), upper)).toContain("too-far");
    expect(issues(transformPose(makePose(), 2.6, 0, 0.3), upper)[0]).toBe("too-close");
  });

  it("lower-body: hips to feet is enough; it never asks for the head", () => {
    expect(issues(hipsToFeet, lower)).toEqual([]);
    expect(issues(hipsToFeet)).toContain("head-cut");
    expect(issues(transformPose(makePose(), 1.3, 0, -0.5), lower)).toContain("hips-cut");
    expect(issues(transformPose(makePose(), 1.3, 0, 0.1), lower)).toContain("feet-cut");
  });

  it("calibrates body size from the torso in upper-body framing (no ankles needed)", () => {
    const l = headToHips.map((p, i) => (i >= LM.leftKnee ? { ...p, visibility: 0.05 } : p));
    const tr = new SetupTracker(upper, { needsTarget: false });
    let s = tr.step(l, 0);
    for (let t = 33; t < 1700; t += 33) s = tr.step(l, t);
    expect(s.ready).toBe(true);
    expect(s.bodyHeight!).toBeCloseTo((0.25 * 1.4) / 0.34, 3);
  });

  it("flags a required point that is hidden", () => {
    const l = headToHips.map((p, i) => (i === LM.rightElbow ? { ...p, visibility: 0.1 } : p));
    const r = evaluateSetupFrame(l, upper, { needsTarget: false, required: ["throw-elbow"] });
    expect(r.issues).toContain("part-hidden");
    expect(r.hiddenRole).toBe("throw-elbow");
  });
});
