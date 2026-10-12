import { describe, expect, it, vi } from "vitest";
import { LM, type Landmark } from "../../../core/pose/types";
import { arcBetween, buildAnnotations, buildSkeleton, contentRect, highlightFor, mapPoint, overlayLayout, paintAnnotations, paintSkeleton, TONE_COLORS } from "./overlay";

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

describe("review annotations", () => {
  const rect = { x: 0, y: 50, width: 200, height: 100 }; // letterboxed
  const arm = () => {
    const lms = body();
    lms[LM.rightShoulder] = lm(0.5, 0.2);
    lms[LM.rightElbow] = lm(0.5, 0.5);
    lms[LM.rightWrist] = lm(0.8, 0.5);
    return lms;
  };

  it("arcBetween takes the short way round", () => {
    // a straight up, c to the right (y down): +90° clockwise from -90° to 0
    const g = arcBetween({ x: 0, y: -1 }, { x: 0, y: 0 }, { x: 1, y: 0 });
    expect(g.startAngle).toBeCloseTo(-Math.PI / 2);
    expect(g.endAngle).toBeCloseTo(0);
    expect(g.anticlockwise).toBe(false);
    expect(g.bisector).toBeCloseTo(-Math.PI / 4);
    // across the ±π seam: a at 170°, c at -170° → 20° arc, not 340°
    const r = arcBetween({ x: Math.cos((170 * Math.PI) / 180), y: Math.sin((170 * Math.PI) / 180) }, { x: 0, y: 0 }, { x: Math.cos((-170 * Math.PI) / 180), y: Math.sin((-170 * Math.PI) / 180) });
    expect(Math.abs(r.endAngle - r.startAngle)).toBeCloseTo((20 * Math.PI) / 180);
    // reversed order → anticlockwise
    expect(arcBetween({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: -1 }).anticlockwise).toBe(true);
  });

  it("maps an angle arc to the vertex with the letterbox offset and a label beside it", () => {
    const list = buildAnnotations(arm(), rect, [{ kind: "angle-arc", a: LM.rightShoulder, b: LM.rightElbow, c: LM.rightWrist, label: "90°", tone: "nothing-flagged" }]);
    expect(list.arcs).toHaveLength(1);
    const a = list.arcs[0]!;
    expect(a.cx).toBeCloseTo(100);
    expect(a.cy).toBeCloseTo(100);
    expect(a.radius).toBeGreaterThanOrEqual(8);
    expect(a.radius).toBeLessThanOrEqual(28);
    expect(a.label).toBe("90°");
    // label sits along the bisector (up-right of the elbow)
    expect(a.labelX).toBeGreaterThan(a.cx);
    expect(a.labelY).toBeLessThan(a.cy);
  });

  it("adds a symbol to flagged arc labels so tone isn't colour-only", () => {
    const list = buildAnnotations(arm(), rect, [{ kind: "angle-arc", a: LM.rightShoulder, b: LM.rightElbow, c: LM.rightWrist, label: "152°", tone: "worth-a-look" }]);
    expect(list.arcs[0]!.label).toBe("! 152°");
  });

  it("builds highlights from the connections inside the set, and markers with symbols", () => {
    const list = buildAnnotations(arm(), rect, [
      { kind: "highlight", landmarks: [LM.rightShoulder, LM.rightElbow, LM.rightWrist], tone: "worth-a-look" },
      { kind: "marker", landmark: LM.rightAnkle, text: "Foot moved", tone: "worth-a-look" },
      { kind: "marker", landmark: LM.rightWrist, text: "Hard to see", tone: "unclear" },
    ]);
    expect(list.highlights[0]!.segments).toHaveLength(2);
    expect(list.highlights[0]!.points).toHaveLength(3);
    expect(list.markers.map((m) => m.symbol)).toEqual(["!", "?"]);
    expect(list.markers[0]!.text).toBe("Foot moved");
    expect(TONE_COLORS["worth-a-look"]).not.toBe(TONE_COLORS.unclear);
  });

  it("returns nothing without landmarks and skips missing ones", () => {
    expect(buildAnnotations(null, rect, [{ kind: "marker", landmark: 0, text: "x", tone: "unclear" }])).toEqual({ highlights: [], arcs: [], markers: [], lines: [] });
    expect(buildAnnotations(body().slice(0, 10), rect, [{ kind: "marker", landmark: LM.rightAnkle, text: "x", tone: "unclear" }]).markers).toHaveLength(0);
  });

  it("paints both layers with a stub context", () => {
    const ctx = {
      save: vi.fn(), restore: vi.fn(), scale: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
      arc: vi.fn(), fill: vi.fn(), setLineDash: vi.fn(), rect: vi.fn(), fillText: vi.fn(), measureText: vi.fn(() => ({ width: 30 })),
    } as unknown as CanvasRenderingContext2D;
    const list = buildAnnotations(arm(), rect, [
      { kind: "highlight", landmarks: [LM.rightShoulder, LM.rightElbow], tone: "worth-a-look" },
      { kind: "angle-arc", a: LM.rightShoulder, b: LM.rightElbow, c: LM.rightWrist, label: "90°", tone: "worth-a-look" },
      { kind: "marker", landmark: LM.rightWrist, text: "Hard to see", tone: "unclear" },
    ]);
    paintAnnotations(ctx, list, 2, "under");
    paintAnnotations(ctx, list, 2, "over");
    expect(ctx.fillText).toHaveBeenCalledWith("! 90°", expect.any(Number), expect.any(Number));
    expect(ctx.fillText).toHaveBeenCalledWith("?", expect.any(Number), expect.any(Number));
  });
});

describe("overlayLayout (canvas sizing on resize / DPR)", () => {
  it("sizes the backing store in device pixels and keeps the picture rect in CSS pixels", () => {
    const l = overlayLayout(400, 300, 1920, 1080, 2);
    expect(l.pixelWidth).toBe(800);
    expect(l.pixelHeight).toBe(600);
    expect(l.scale).toBe(2);
    expect(l.rect).toEqual(contentRect(400, 300, 1920, 1080));
    expect(l.rect.y).toBeCloseTo((300 - 225) / 2);
  });

  it("recomputes placement when the box changes (orientation change)", () => {
    const landscape = overlayLayout(800, 450, 1080, 1920, 1);
    const portrait = overlayLayout(360, 640, 1080, 1920, 1);
    // Same normalized landmark lands in a different box position, scaled to each layout.
    expect(mapPoint({ x: 0.5, y: 0.5 }, landscape.rect)).toEqual({ x: 400, y: 225 });
    expect(mapPoint({ x: 0.5, y: 0.5 }, portrait.rect)).toEqual({ x: 180, y: 320 });
    expect(landscape.rect.x).toBeCloseTo((800 - 253.125) / 2);
    expect(portrait.rect.x).toBeCloseTo(0);
  });

  it("uses the rounded backing size for the scale (fractional CSS sizes, odd DPR)", () => {
    const l = overlayLayout(333.3, 187.5, 1280, 720, 1.25);
    expect(l.pixelWidth).toBe(Math.round(333.3 * 1.25));
    expect(l.scale).toBeCloseTo(l.pixelWidth / 333.3, 10);
  });

  it("handles a zero-size box and a bad DPR", () => {
    expect(overlayLayout(0, 0, 1280, 720, 2).pixelWidth).toBe(0);
    expect(overlayLayout(100, 50, 1280, 720, Number.NaN).scale).toBe(1);
    expect(overlayLayout(100, 50, 0, 0, 1).rect).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });
});

describe("paintSkeleton opacity", () => {
  it("multiplies the per-segment alpha", () => {
    const alphas: number[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k) => (k in t ? t[k as string] : () => {}),
      set: (t, k, v) => {
        if (k === "globalAlpha") alphas.push(v as number);
        t[k as string] = v;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const list = buildSkeleton(body(), contentRect(100, 100, 100, 100), { showUnreliable: true, highlight: highlightFor(null) });
    paintSkeleton(ctx, list, 1, 3, 0.4);
    expect(alphas.length).toBeGreaterThan(0);
    for (const a of alphas) expect(a).toBeCloseTo(0.4);
  });
});
