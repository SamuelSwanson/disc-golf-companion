import { describe, expect, it } from "vitest";
import { arcGeometry, arcLandmarks, overlayLayout, poseBounds, toScreen } from "./overlayMath";
import { makePose, transformPose } from "../../../core/live/testing/synthetic";
import { setupText } from "./wording";
import { targetDirFromSide } from "./controller";
import { LM } from "../../../core/pose/types";

describe("overlay maths", () => {
  it("mirrors only the screen position, never the data", () => {
    expect(toScreen({ x: 0.2, y: 0.5 }, 100, 50, false)).toEqual({ x: 20, y: 25 });
    expect(toScreen({ x: 0.2, y: 0.5 }, 100, 50, true)).toEqual({ x: 80, y: 25 });
  });

  it("arc covers the interior angle and its size survives mirroring", () => {
    const v = { x: 100, y: 100 }, a = { x: 200, y: 100 }, b = { x: 100, y: 0 };
    const g = arcGeometry(a, v, b, 20);
    const span = (geo: typeof g) => {
      let d = geo.end - geo.start;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d <= -Math.PI) d += 2 * Math.PI;
      return Math.abs(d);
    };
    expect(span(g)).toBeCloseTo(Math.PI / 2, 6);
    const m = (p: { x: number; y: number }) => ({ x: 300 - p.x, y: p.y });
    const gm = arcGeometry(m(a), m(v), m(b), 20);
    expect(span(gm)).toBeCloseTo(Math.PI / 2, 6);
    expect(gm.anticlockwise).toBe(!g.anticlockwise);
    // The label sits between the two rays.
    expect(g.label.x).toBeGreaterThan(v.x);
    expect(g.label.y).toBeLessThan(v.y);
  });

  it("picks throwing-side landmarks for the arm arcs (all hands)", () => {
    expect(arcLandmarks("shoulder-arm-angle", "backhand", "right")).toEqual([LM.leftShoulder, LM.rightShoulder, LM.rightElbow]);
    expect(arcLandmarks("arm-torso-angle", "forehand", "left")).toEqual([LM.leftHip, LM.leftShoulder, LM.leftElbow]);
    // Forehand right-hander plants the left foot.
    expect(arcLandmarks("plant-knee-angle", "forehand", "right")).toEqual([LM.leftHip, LM.leftKnee, LM.leftAnkle]);
    expect(arcLandmarks("plant-foot-direction", "backhand", "right")).toBeNull();
  });
});

describe("wording", () => {
  it("turns raw-image centring hints into the person's own left/right", () => {
    // Facing the camera, the raw image's right is the person's LEFT.
    expect(setupText("shift-image-right", "toward").say).toBe("Step to your left.");
    expect(setupText("shift-image-right", "away").say).toBe("Step to your right.");
    expect(setupText("shift-image-left", "unclear").say).toMatch(/arrow/);
  });

  it("framing-aware setup wording: hips cut means tilt down for head-to-hips, up for hips-to-feet", () => {
    expect(setupText("hips-cut", "toward", "upper-body").say).toMatch(/down/);
    expect(setupText("hips-cut", "toward", "lower-body").say).toMatch(/up/);
    // The detail is shown; the voice only says what to do.
    expect(setupText("too-close", "toward", "upper-body")).toEqual({ say: "Move the phone back.", show: expect.stringMatching(/head and hips/) });
    expect(setupText("part-hidden", "toward", "upper-body", "throw-elbow").show).toMatch(/throwing elbow/);
  });

  it("target side as you face the phone → raw image direction", () => {
    expect(targetDirFromSide("right")).toBe(-1);
    expect(targetDirFromSide("left")).toBe(1);
  });
});

describe("overlay layout (the person stays visible)", () => {
  const PHONE = { w: 390, h: 693 }; // portrait phone, 9:16 camera
  const LAPTOP = { w: 960, h: 540 }; // landscape laptop, 16:9 camera

  it("portrait phone: a slim two-line bar on the side with room, readable sizes, never over a centred body", () => {
    // Standing figure, a bit low in the picture: more room above the head.
    const box = poseBounds(transformPose(makePose(), 1, 0, 0.05))!;
    const L = overlayLayout(PHONE.w, PHONE.h, box);
    expect(L.side).toBe("top");
    expect(L.cueLines).toBe(2);
    expect(L.bar.h).toBeLessThanOrEqual(PHONE.h * 0.2);
    expect(L.bar.h / PHONE.h).toBeLessThan(0.12); // slim
    expect(L.countPx).toBeGreaterThanOrEqual(36);
    expect(L.cuePx).toBeGreaterThanOrEqual(24);
    expect(L.overlapPx).toBe(0);
    expect(L.borderPx).toBeGreaterThanOrEqual(6);
  });

  it("landscape laptop: one-line bar; picks the bottom when the head is near the top", () => {
    const box = poseBounds(transformPose(makePose(), 1.05, 0, -0.12))!;
    const L = overlayLayout(LAPTOP.w, LAPTOP.h, box);
    expect(L.side).toBe("bottom");
    expect(L.bar.y + L.bar.h).toBe(LAPTOP.h);
    expect(L.cueLines).toBe(1);
    expect(L.bar.h / LAPTOP.h).toBeLessThan(0.15);
    expect(L.cuePx).toBeGreaterThanOrEqual(30);
    expect(L.arcPx).toBeLessThan(L.countPx); // the angle number stays small
  });

  it("doesn't flip sides for a small movement (hysteresis), but does when the other side has clearly more room", () => {
    const centred = poseBounds(makePose())!;
    const first = overlayLayout(LAPTOP.w, LAPTOP.h, centred);
    const nudged = { ...centred, minY: centred.minY - 0.02, maxY: centred.maxY - 0.02 };
    expect(overlayLayout(LAPTOP.w, LAPTOP.h, nudged, first.side).side).toBe(first.side);
    const other = first.side === "top" ? "bottom" : "top";
    const moved = first.side === "top" ? { ...centred, minY: 0.02, maxY: 0.6 } : { ...centred, minY: 0.45, maxY: 0.98 };
    expect(overlayLayout(LAPTOP.w, LAPTOP.h, moved, first.side).side).toBe(other);
  });

  it("reports overlap when the body fills the picture, and works with nobody seen", () => {
    const full = { minX: 0.2, minY: 0.01, maxX: 0.8, maxY: 0.99 };
    expect(overlayLayout(PHONE.w, PHONE.h, full).overlapPx).toBeGreaterThan(0);
    expect(overlayLayout(PHONE.w, PHONE.h, null).side).toBe("top");
    expect(poseBounds(null)).toBeNull();
  });

  it("the body box includes room for the top of the head", () => {
    const b = poseBounds(makePose())!;
    expect(b.minY).toBeLessThan(0.19);
    expect(b.maxY).toBeCloseTo(0.92, 5);
  });

  it("joint-angle sources get an arc on the right joints", () => {
    expect(arcLandmarks({ kind: "value", source: { angle: ["throw-shoulder", "throw-elbow", "throw-wrist"] }, aggregate: "median" }, "backhand", "right")).toEqual([LM.rightShoulder, LM.rightElbow, LM.rightWrist]);
    expect(arcLandmarks({ kind: "steps", foot: "any" }, "backhand", "right")).toBeNull();
  });
});
