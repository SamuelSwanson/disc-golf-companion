/**
 * Lines and angles held through the throw: disc line, facing the target, shoulder tilt, head over
 * the plant, wrist roll, and the rear-view arm angles. Synthetic poses where the answer is known.
 */
import { describe, expect, it } from "vitest";
import { computeMetric, computeSource, headPoint, tiltFromHorizontalDeg } from "./metrics";
import { ctx, makePose, mirrorPose, type PosePatch } from "./testing/synthetic";
import type { Handedness, ThrowStyle } from "../pose/types";
import type { LiveContext } from "./types";

const BH = 0.68;
/** Square-on shoulder width of the synthetic figure (0.12 of the picture), in body heights. */
const FULL = 0.12 / BH;
const rear = (over: Partial<LiveContext> = {}) => ctx({ view: "rear", targetDir: null, bodyHeight: BH, maxShoulderWidth: FULL, ...over });
const side = (over: Partial<LiveContext> = {}) => ctx({ view: "side", targetDir: -1, bodyHeight: BH, maxShoulderWidth: FULL, ...over });
const ALL: [ThrowStyle, Handedness][] = [
  ["backhand", "right"],
  ["backhand", "left"],
  ["forehand", "right"],
  ["forehand", "left"],
];

/** From behind, back square to the camera: the RIGHT shoulder is on image-right. */
const backSquare = (patch: PosePatch = {}) => makePose({ rightShoulder: { x: 0.56, y: 0.3 }, leftShoulder: { x: 0.44, y: 0.3 }, ...patch });

describe("facing-target", () => {
  it("rear: 0° side-on, 90° back square to the camera (facing the target), negative when coiled", () => {
    const sideOn = makePose({ rightShoulder: { x: 0.505, y: 0.3 }, leftShoulder: { x: 0.5, y: 0.3 } });
    expect(Math.abs(computeMetric("facing-target", sideOn, rear()).value!)).toBeLessThan(10);
    expect(computeMetric("facing-target", backSquare(), rear()).value!).toBeCloseTo(90, 0);
    const half = makePose({ rightShoulder: { x: 0.53, y: 0.3 }, leftShoulder: { x: 0.47, y: 0.3 } });
    expect(computeMetric("facing-target", half, rear()).value!).toBeCloseTo(30, 0);
    const coiled = makePose({ rightShoulder: { x: 0.47, y: 0.3 }, leftShoulder: { x: 0.53, y: 0.3 } });
    expect(computeMetric("facing-target", coiled, rear()).value!).toBeCloseTo(-30, 0);
  });

  it("rear: the same for every style and hand (it only asks which way the back faces)", () => {
    for (const [style, handedness] of ALL) expect(computeMetric("facing-target", backSquare(), rear({ style, handedness })).value!).toBeCloseTo(90, 0);
  });

  it("front: the mirror of the rear view (a back turned to a front camera faces away from the target)", () => {
    expect(computeMetric("facing-target", backSquare(), ctx({ view: "front", targetDir: null, bodyHeight: BH, maxShoulderWidth: FULL })).value!).toBeCloseTo(-90, 0);
  });

  it("uses an assumed square-on width when setup only saw the shoulders side-on", () => {
    const v = computeMetric("facing-target", backSquare(), rear({ maxShoulderWidth: 0.03 })).value!;
    expect(v).toBeGreaterThan(70);
  });

  // Side view, chest to the phone, target image-left. Narrow shoulders = turned 60°.
  const turned = (noseX: number) => makePose({ leftShoulder: { x: 0.53, y: 0.3 }, rightShoulder: { x: 0.47, y: 0.3 }, nose: { x: noseX, y: 0.2 } });

  it("side: 0° chest to the phone; the nose tells opening (toward the target) from coiling", () => {
    expect(computeMetric("facing-target", makePose(), side()).value!).toBeCloseTo(0, 0);
    expect(computeMetric("facing-target", turned(0.46), side()).value!).toBeCloseTo(60, 0);
    expect(computeMetric("facing-target", turned(0.54), side()).value!).toBeCloseTo(-60, 0);
  });

  it("side: refuses a big turn when the nose doesn't say which way; without a target it gives the size only", () => {
    expect(computeMetric("facing-target", turned(0.5), side()).reason).toBe("direction-unclear");
    expect(computeMetric("facing-target", turned(0.54), side({ targetDir: null })).value!).toBeCloseTo(60, 0);
  });

  it("refuses when a shoulder is hidden", () => {
    expect(computeMetric("facing-target", makePose({ leftShoulder: { x: 0.56, y: 0.3, visibility: 0.1 } }), rear()).reason).toBe("not-visible");
  });
});

describe("disc-line (rear view)", () => {
  // RHBH from behind: the chest faces image-left, so the back side is image-right. Hips centred on x 0.5.
  const wrist = (x: number) => makePose({ rightWrist: { x, y: 0.3 } });

  it("0 with the hand on the line through the hips; + when the disc swings out behind you, − on the chest side", () => {
    expect(computeMetric("disc-line", wrist(0.5), rear()).value!).toBeCloseTo(0, 6);
    expect(computeMetric("disc-line", wrist(0.5 + 0.1 * BH), rear()).value!).toBeCloseTo(0.1, 6);
    expect(computeMetric("disc-line", wrist(0.5 - 0.1 * BH), rear()).value!).toBeCloseTo(-0.1, 6);
  });

  it("the mirrored left-handed thrower reads the same", () => {
    const l = wrist(0.5 + 0.1 * BH);
    expect(computeMetric("disc-line", mirrorPose(l), rear({ handedness: "left" })).value!).toBeCloseTo(0.1, 6);
  });

  it("is a rear-view measure only, and needs the wrist", () => {
    expect(computeMetric("disc-line", wrist(0.5), side()).reason).toBe("wrong-view");
    expect(computeMetric("disc-line", makePose({ rightWrist: { x: 0.5, y: 0.3, visibility: 0.1 } }), rear()).reason).toBe("not-visible");
  });
});

describe("shoulder-tilt", () => {
  const rise = Math.tan((10 * Math.PI) / 180) * 0.12;

  it("rear, back to the camera: + when the lead shoulder is higher, 0 when level", () => {
    expect(computeMetric("shoulder-tilt", backSquare(), rear()).value!).toBeCloseTo(0, 6);
    expect(computeMetric("shoulder-tilt", backSquare({ leftShoulder: { x: 0.44, y: 0.3 - rise } }), rear()).value!).toBeCloseTo(10, 4);
    expect(computeMetric("shoulder-tilt", backSquare({ leftShoulder: { x: 0.44, y: 0.3 + rise } }), rear()).value!).toBeCloseTo(-10, 4);
  });

  it("side, chest to the phone: the same sign whichever side of the picture the lead shoulder is on", () => {
    // Facing the camera the lead (left) shoulder is image-right.
    expect(computeMetric("shoulder-tilt", makePose({ leftShoulder: { x: 0.56, y: 0.3 - rise } }), side()).value!).toBeCloseTo(10, 4);
  });

  it("refuses while the shoulder line looks edge-on (it would exaggerate the tilt)", () => {
    expect(computeMetric("shoulder-tilt", makePose({ rightShoulder: { x: 0.5, y: 0.3 }, leftShoulder: { x: 0.53, y: 0.29 } }), rear()).reason).toBe("turned");
  });

  it.each(ALL)("%s %s: the mirrored opposite-handed thrower reads the same", (style, handedness) => {
    const l = backSquare({ leftShoulder: { x: 0.44, y: 0.3 - rise }, rightShoulder: { x: 0.56, y: 0.3 + rise } });
    const ref = computeMetric("shoulder-tilt", l, rear({ style, handedness: "right" })).value!;
    const other = computeMetric("shoulder-tilt", handedness === "right" ? l : mirrorPose(l), rear({ style, handedness })).value!;
    expect(Math.abs(ref)).toBeGreaterThan(15);
    expect(other).toBeCloseTo(ref, 6);
  });
});

describe("head-ahead-of-plant (side view)", () => {
  // RHBH plants the right foot; its toes are at x 0.455. Target image-left.
  it("negative with the head behind the plant toes, positive past them", () => {
    expect(computeMetric("head-ahead-of-plant", makePose({ nose: { x: 0.5, y: 0.2 } }), side()).value!).toBeCloseTo(-0.045 / BH, 6);
    expect(computeMetric("head-ahead-of-plant", makePose({ nose: { x: 0.4, y: 0.2 } }), side()).value!).toBeCloseTo(0.055 / BH, 6);
  });

  it("needs the target side and the side view", () => {
    expect(computeMetric("head-ahead-of-plant", makePose(), side({ targetDir: null })).reason).toBe("no-target");
    expect(computeMetric("head-ahead-of-plant", makePose(), rear()).reason).toBe("wrong-view");
  });
});

describe("wrist-roll (low confidence)", () => {
  const hand = (thumb = { x: 0.445, y: 0.49 }) => makePose({ rightPinky: { x: 0.4, y: 0.5 }, rightIndex: { x: 0.44, y: 0.48 }, rightThumb: thumb });

  it("tilt of the knuckle line, + when the index side is higher", () => {
    expect(computeMetric("wrist-roll", hand(), rear()).value!).toBeCloseTo((Math.atan(0.5) * 180) / Math.PI, 4);
  });

  it("the mirrored left-handed thrower reads the same", () => {
    expect(computeMetric("wrist-roll", mirrorPose(hand()), rear({ handedness: "left" })).value!).toBeCloseTo((Math.atan(0.5) * 180) / Math.PI, 4);
  });

  it("refuses a hand seen edge-on, and muddled hand points", () => {
    expect(computeMetric("wrist-roll", makePose(), rear()).reason).toBe("turned");
    expect(computeMetric("wrist-roll", hand({ x: 0.395, y: 0.5 }), rear()).reason).toBe("too-noisy");
  });
});

describe("arm angles from behind", () => {
  it("are read once the back turns toward the camera", () => {
    const ahead = computeMetric("shoulder-arm-angle", backSquare({ rightElbow: { x: 0.66, y: 0.33 } }), rear());
    const collapsed = computeMetric("shoulder-arm-angle", backSquare({ rightElbow: { x: 0.52, y: 0.42 } }), rear());
    expect(ahead.value!).toBeGreaterThan(150);
    expect(collapsed.value!).toBeLessThan(90);
    expect(computeMetric("arm-torso-angle", backSquare({ rightElbow: { x: 0.66, y: 0.33 } }), rear()).value!).toBeGreaterThan(80);
  });

  it("refuse while the shoulders still look edge-on, whatever setup saw", () => {
    const edgeOn = makePose({ rightShoulder: { x: 0.51, y: 0.3 }, leftShoulder: { x: 0.49, y: 0.3 }, rightElbow: { x: 0.62, y: 0.33 } });
    expect(computeMetric("shoulder-arm-angle", edgeOn, rear()).reason).toBe("turned");
    expect(computeMetric("arm-torso-angle", edgeOn, rear({ maxShoulderWidth: null })).reason).toBe("turned");
  });

  it("refuse when the upper arm points at the camera", () => {
    expect(computeMetric("shoulder-arm-angle", backSquare({ rightElbow: { x: 0.565, y: 0.31 } }), rear()).reason).toBe("arm-toward-camera");
  });
});

describe("helpers", () => {
  it("tiltFromHorizontalDeg doesn't care which side the second point is on", () => {
    expect(tiltFromHorizontalDeg({ x: 0, y: 0 }, { x: 1, y: -1 }, 1)).toBeCloseTo(45, 6);
    expect(tiltFromHorizontalDeg({ x: 0, y: 0 }, { x: -1, y: -1 }, 1)).toBeCloseTo(45, 6);
    expect(tiltFromHorizontalDeg({ x: 0, y: 0 }, { x: -1, y: 1 }, 1)).toBeCloseTo(-45, 6);
  });

  it("headPoint falls back to the ears only from behind", () => {
    const l = makePose({ nose: { x: 0.5, y: 0.2, visibility: 0.1 } });
    expect(headPoint(l, "rear")).toEqual({ x: 0.5, y: 0.2 });
    expect(headPoint(l, "side")).toBeNull();
  });

  it("guards against missing landmarks and NaN", () => {
    expect(computeSource("disc-line", null, rear()).reason).toBe("not-visible");
    const nan = makePose({ rightWrist: { x: NaN, y: 0.3 } });
    expect(computeMetric("disc-line", nan, rear()).reason).toBe("not-visible");
  });
});
