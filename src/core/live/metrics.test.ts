import { describe, expect, it } from "vitest";
import { computeMetric, computeSignal, detectTargetDir, frameBodyHeight } from "./metrics";
import { ctx, makePose, mirrorPose } from "./testing/synthetic";
import type { Handedness, ThrowStyle } from "../pose/types";

// RHBH, side view, chest toward the camera, target on raw image-LEFT (targetDir −1).
// Throwing (right) shoulder leads toward the target, so it sits left of the other shoulder.
const pocket = (elbow: { x: number; y: number }) =>
  makePose({
    rightShoulder: { x: 0.45, y: 0.3 },
    leftShoulder: { x: 0.6, y: 0.3 },
    rightHip: { x: 0.47, y: 0.55 },
    leftHip: { x: 0.57, y: 0.55 },
    rightElbow: elbow,
    rightWrist: { x: 0.47, y: 0.38 },
  });
const ELBOW_AHEAD = { x: 0.31, y: 0.33 };
const ELBOW_BEHIND = { x: 0.5, y: 0.43 };
const ELBOW_HUG = { x: 0.44, y: 0.46 };

describe("arm angles (side view)", () => {
  it("shoulder-arm angle is above 90° with the elbow ahead and below 90° when it falls behind", () => {
    const ahead = computeMetric("shoulder-arm-angle", pocket(ELBOW_AHEAD), ctx());
    const behind = computeMetric("shoulder-arm-angle", pocket(ELBOW_BEHIND), ctx());
    expect(ahead.value!).toBeGreaterThan(120);
    expect(behind.value!).toBeLessThan(90);
  });

  it("arm-torso angle tells up-and-away from hugging", () => {
    expect(computeMetric("arm-torso-angle", pocket(ELBOW_AHEAD), ctx()).value!).toBeGreaterThan(75);
    expect(computeMetric("arm-torso-angle", pocket(ELBOW_HUG), ctx()).value!).toBeLessThan(30);
  });

  it("refuses when the chest is turned away (shoulders edge-on)", () => {
    const l = makePose({ rightShoulder: { x: 0.49, y: 0.3 }, leftShoulder: { x: 0.52, y: 0.3 }, rightElbow: ELBOW_AHEAD });
    expect(computeMetric("shoulder-arm-angle", l, ctx())).toEqual({ value: null, reason: "turned" });
  });

  it("refuses when the shoulders look much narrower than during setup", () => {
    // width 0.15 / 0.68 ≈ 0.22 BH, but setup saw 0.45 BH.
    expect(computeMetric("arm-torso-angle", pocket(ELBOW_AHEAD), ctx({ maxShoulderWidth: 0.45 })).reason).toBe("turned");
  });

  it("refuses when the upper arm points at the camera", () => {
    expect(computeMetric("shoulder-arm-angle", pocket({ x: 0.45, y: 0.32 }), ctx()).reason).toBe("arm-toward-camera");
  });

  it("refuses in views where the angle can't be seen, and when points are hidden", () => {
    expect(computeMetric("shoulder-arm-angle", pocket(ELBOW_AHEAD), ctx({ view: "front" })).reason).toBe("wrong-view");
    const hidden = makePose({ rightElbow: { ...ELBOW_AHEAD, visibility: 0.2 } });
    expect(computeMetric("shoulder-arm-angle", hidden, ctx()).reason).toBe("not-visible");
    expect(computeMetric("shoulder-arm-angle", null, ctx()).reason).toBe("not-visible");
  });

  it.each<[ThrowStyle, Handedness]>([
    ["backhand", "right"],
    ["backhand", "left"],
    ["forehand", "right"],
    ["forehand", "left"],
  ])("%s %s: the mirrored opposite-handed thrower measures the same", (style, handedness) => {
    const l = pocket(ELBOW_AHEAD);
    const base = computeMetric("shoulder-arm-angle", handedness === "right" ? l : mirrorPose(l), ctx({ style, handedness }));
    const ref = computeMetric("shoulder-arm-angle", l, ctx({ style, handedness: "right" }));
    expect(base.value).not.toBeNull();
    expect(base.value!).toBeCloseTo(ref.value!, 6);
  });
});

describe("plant-foot direction (rear view)", () => {
  // RHBH from behind: a perpendicular plant toe points image-LEFT. Foot length = 0.15 × 0.68.
  const foot = (toe: { x: number; y: number }) => makePose({ rightHeel: { x: 0.5, y: 0.9 }, rightFootIndex: toe, rightAnkle: { x: 0.5, y: 0.88 } });
  const L = 0.15 * 0.68;
  const c = ctx({ view: "rear", targetDir: null, bodyHeight: 0.68 });

  it("perpendicular ≈ 90°", () => {
    expect(computeMetric("plant-foot-direction", foot({ x: 0.5 - L, y: 0.9 }), c).value!).toBeCloseTo(90, 0);
  });
  it("toe nearer the camera (lower in the picture) = closed, above 90°", () => {
    expect(computeMetric("plant-foot-direction", foot({ x: 0.5 - 0.85 * L, y: 0.93 }), c).value!).toBeGreaterThan(110);
  });
  it("toe further away (higher) = open, below 90°", () => {
    expect(computeMetric("plant-foot-direction", foot({ x: 0.5 - 0.6 * L, y: 0.87 }), c).value!).toBeLessThan(45);
  });
  it("says 'unclear' when the toe points the wrong way sideways", () => {
    expect(computeMetric("plant-foot-direction", foot({ x: 0.5 + 0.8 * L, y: 0.9 }), c).reason).toBe("direction-unclear");
  });
  it("is not offered from the side", () => {
    expect(computeMetric("plant-foot-direction", foot({ x: 0.4, y: 0.9 }), ctx()).reason).toBe("wrong-view");
  });
});

describe("leg metrics", () => {
  it("knee angle ≈ 180 standing and smaller in a squat", () => {
    expect(computeMetric("knee-angle", makePose(), ctx()).value!).toBeCloseTo(180, 0);
    const squat = makePose({ leftKnee: { x: 0.64, y: 0.72 }, rightKnee: { x: 0.56, y: 0.72 }, leftHip: { x: 0.54, y: 0.7 }, rightHip: { x: 0.46, y: 0.7 } });
    expect(computeMetric("knee-angle", squat, ctx()).value!).toBeLessThan(110);
  });

  it("knee-width ratio drops when the knees cave in (front view)", () => {
    const c = ctx({ view: "front" });
    const caved = makePose({ leftKnee: { x: 0.515, y: 0.72 }, rightKnee: { x: 0.485, y: 0.72 }, leftAnkle: { x: 0.56, y: 0.88 }, rightAnkle: { x: 0.44, y: 0.88 } });
    expect(computeMetric("knee-width-ratio", makePose(), c).value!).toBeCloseTo(1, 5);
    expect(computeMetric("knee-width-ratio", caved, c).value!).toBeLessThan(0.5);
  });

  it("plant knee ahead is signed toward the target and needs the target side", () => {
    // RHBH plant = right leg; target image-left (−1). Knee left of ankle = ahead.
    const l = makePose({ rightKnee: { x: 0.4, y: 0.72 }, rightAnkle: { x: 0.46, y: 0.88 } });
    expect(computeMetric("plant-knee-ahead", l, ctx()).value!).toBeGreaterThan(0.05);
    expect(computeMetric("plant-knee-ahead", l, ctx({ targetDir: 1 })).value!).toBeLessThan(-0.05);
    expect(computeMetric("plant-knee-ahead", l, ctx({ targetDir: null })).reason).toBe("no-target");
  });

  it("trunk lean is 0 upright and grows when hinging", () => {
    expect(computeMetric("trunk-lean", makePose(), ctx()).value!).toBeCloseTo(0, 5);
    const lean = makePose({ leftShoulder: { x: 0.74, y: 0.4 }, rightShoulder: { x: 0.62, y: 0.4 } });
    expect(computeMetric("trunk-lean", lean, ctx()).value!).toBeGreaterThan(30);
  });
});

describe("signals and target side", () => {
  it("hand-forward is negative at reach-back and near 0 in the pocket", () => {
    const back = makePose({ rightWrist: { x: 0.85, y: 0.35 } });
    const c = ctx();
    expect(computeSignal("hand-forward", back, c)!).toBeLessThan(-0.3);
    expect(Math.abs(computeSignal("hand-forward", pocket(ELBOW_AHEAD), c)!)).toBeLessThan(0.2);
    expect(computeSignal("hand-forward", back, ctx({ targetDir: null }))).toBeNull();
  });

  it("stride width and body height", () => {
    expect(frameBodyHeight(makePose(), 1)).toBeCloseTo(0.68, 5);
    const wide = makePose({ rightAnkle: { x: 0.3, y: 0.88 }, leftAnkle: { x: 0.6, y: 0.88 } });
    expect(computeSignal("stride-width", wide, ctx())!).toBeCloseTo(0.3 / frameBodyHeight(wide, 1)!, 5);
  });

  it("detects the target side from which shoulder/hip leads", () => {
    // RHBH plant side = right; right shoulder/hip on image-left → target image-left.
    expect(detectTargetDir(pocket(ELBOW_AHEAD), { style: "backhand", handedness: "right", aspect: 1 })).toBe(-1);
    expect(detectTargetDir(mirrorPose(pocket(ELBOW_AHEAD)), { style: "backhand", handedness: "left", aspect: 1 })).toBe(1);
    // Forehand right-hander plants the LEFT foot, so the same stance means the other way.
    expect(detectTargetDir(pocket(ELBOW_AHEAD), { style: "forehand", handedness: "right", aspect: 1 })).toBe(1);
  });
});
