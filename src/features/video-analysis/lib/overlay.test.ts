import { describe, expect, it, vi } from "vitest";
import { LM, type Landmark } from "../../../core/pose/types";
import { buildSkeleton, contentRect, highlightFor, mapPoint, paintSkeleton } from "./overlay";

const lm = (x: number, y: number, visibility = 0.9): Landmark => ({ x, y, z: 0, visibility, presence: 1 });
const body = (vis = 0.9) => Array.from({ length: 33 }, (_, i) => lm(0.3 + (i % 5) * 0.1, 0.1 + (i / 33) * 0.8, vis));

describe("contentRect (object-fit: contain)", () => {
  it("letterboxes a wide video in a tall box", () => {
    // 1920x1080 in 400x400 → 400x225, centred vertically
    const r = contentRect(400, 400, 1920, 1080);
    expect(r.width).toBeCloseTo(400);
    expect(r.height).toBeCloseTo(225);
    expect(r.x).toBeCloseTo(0);
    expect(r.y).toBeCloseTo(87.5);
  });

  it("pillarboxes a portrait phone video in a wide box", () => {
    // 1080x1920 in 800x450 → 253.125x450, centred horizontally
    const r = contentRect(800, 450, 1080, 1920);
    expect(r.height).toBeCloseTo(450);
    expect(r.width).toBeCloseTo(253.125);
    expect(r.x).toBeCloseTo((800 - 253.125) / 2);
    expect(r.y).toBeCloseTo(0);
  });

  it("fills the box when aspect ratios match or media size is unknown", () => {
    expect(contentRect(640, 360, 1280, 720)).toEqual({ x: 0, y: 0, width: 640, height: 360 });
    expect(contentRect(640, 360, 0, 0)).toEqual({ x: 0, y: 0, width: 640, height: 360 });
    expect(contentRect(0, 0, 1280, 720).width).toBe(0);
  });

  it("maps normalized landmarks into the content area", () => {
    const r = contentRect(400, 400, 1920, 1080);
    expect(mapPoint({ x: 0, y: 0 }, r)).toEqual({ x: 0, y: 87.5 });
    const p = mapPoint({ x: 0.5, y: 1 }, r);
    expect(p.x).toBeCloseTo(200);
    expect(p.y).toBeCloseTo(312.5);
  });
});

describe("buildSkeleton", () => {
  const rect = { x: 0, y: 0, width: 100, height: 100 };
  const rhbh = highlightFor({ style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" });

  it("returns nothing without landmarks", () => {
    expect(buildSkeleton(null, rect, { showUnreliable: true, highlight: rhbh })).toEqual({ segments: [], points: [] });
  });

  it("highlights throwing arm and plant leg (RHBH = right arm, right foot)", () => {
    const list = buildSkeleton(body(), rect, { showUnreliable: true, highlight: rhbh });
    const elbowToWrist = list.segments.find((s) => s.role === "arm");
    expect(elbowToWrist).toBeDefined();
    expect(rhbh.arm.has(LM.rightElbow)).toBe(true);
    expect(rhbh.plant.has(LM.rightKnee)).toBe(true);
    const rhfh = highlightFor({ style: "forehand", handedness: "right", view: "side", targetDirection: "image-right" });
    expect(rhfh.plant.has(LM.leftKnee)).toBe(true);
    expect(rhfh.arm.has(LM.rightWrist)).toBe(true);
  });

  it("flags low-visibility landmarks and hides them when asked", () => {
    const lms = body();
    lms[LM.rightWrist] = lm(0.5, 0.5, 0.1);
    const shown = buildSkeleton(lms, rect, { showUnreliable: true, highlight: rhbh });
    const hidden = buildSkeleton(lms, rect, { showUnreliable: false, highlight: rhbh });
    expect(shown.segments.some((s) => !s.reliable)).toBe(true);
    expect(hidden.segments.every((s) => s.reliable)).toBe(true);
    expect(hidden.segments.length).toBeLessThan(shown.segments.length);
    expect(hidden.points.find((p) => p.index === LM.rightWrist)).toBeUndefined();
  });

  it("paints with a stub context without throwing", () => {
    const ctx = {
      save: vi.fn(), restore: vi.fn(), scale: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
      arc: vi.fn(), fill: vi.fn(), setLineDash: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    const list = buildSkeleton(body(), rect, { showUnreliable: true, highlight: rhbh });
    paintSkeleton(ctx, list, 2);
    expect(ctx.scale).toHaveBeenCalledWith(2, 2);
    expect(ctx.stroke).toHaveBeenCalled();
  });
});
