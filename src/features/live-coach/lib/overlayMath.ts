/**
 * Pure geometry for the live overlay. Landmarks are in RAW camera coordinates; the preview may
 * be mirrored (front camera). We mirror only when converting to screen positions, so text is
 * never drawn back-to-front and left/right logic never changes.
 *
 * Layout rule: the person must stay visible. Status is a coloured glow around the screen edge;
 * the rep count and current cue sit in ONE slim translucent bar along the top or bottom edge,
 * whichever has more free space above / below the body; the angle arc stays on the joint with a
 * small number.
 */
import { getThrowSides, sideLandmarks } from "../../../core/pose/sides";
import { LM, MIN_RELIABLE_VISIBILITY, type Handedness, type Landmark, type ThrowStyle } from "../../../core/pose/types";
import { isAngleSource, resolveRole, type CheckMeasure, type SourceRef } from "../../../core/live";

export interface Px {
  x: number;
  y: number;
}

/** Raw normalized point → screen pixels on a canvas of size w × h. */
export function toScreen(p: { x: number; y: number }, w: number, h: number, mirror: boolean): Px {
  return { x: (mirror ? 1 - p.x : p.x) * w, y: p.y * h };
}

/** Which three landmarks (end, vertex, end) to draw an angle arc for, if the check is an angle. */
export function arcLandmarks(measure: CheckMeasure | SourceRef, style: ThrowStyle, handedness: Handedness, l?: Landmark[] | null): [number, number, number] | null {
  const source: SourceRef | null = typeof measure === "string" || isAngleSource(measure as SourceRef) ? (measure as SourceRef) : (measure as CheckMeasure).kind === "value" || (measure as CheckMeasure).kind === "held" ? (measure as { source: SourceRef }).source : null;
  if (source === null) return null;
  if (isAngleSource(source)) return source.angle.map((r) => resolveRole(r, style, handedness)) as [number, number, number];
  const s = getThrowSides(style, handedness);
  const arm = sideLandmarks(s.throwingArm);
  const off = sideLandmarks(s.throwingArm === "left" ? "right" : "left");
  const plant = sideLandmarks(s.plantFoot);
  switch (source) {
    case "shoulder-arm-angle":
      return [off.shoulder, arm.shoulder, arm.elbow];
    case "arm-torso-angle":
      return [arm.hip, arm.shoulder, arm.elbow];
    case "plant-knee-angle":
      return [plant.hip, plant.knee, plant.ankle];
    case "knee-angle": {
      // The better-seen leg.
      const vis = (i: number) => l?.[i]?.visibility ?? 0;
      const left = vis(LM.leftKnee) + vis(LM.leftHip) + vis(LM.leftAnkle);
      const right = vis(LM.rightKnee) + vis(LM.rightHip) + vis(LM.rightAnkle);
      return left >= right ? [LM.leftHip, LM.leftKnee, LM.leftAnkle] : [LM.rightHip, LM.rightKnee, LM.rightAnkle];
    }
    default:
      return null;
  }
}

export interface ArcGeometry {
  cx: number;
  cy: number;
  r: number;
  start: number;
  end: number;
  anticlockwise: boolean;
  /** Where to put the number. */
  label: Px;
}

/**
 * Arc for the interior angle at `v` between rays to `a` and `b`, in screen pixels (canvas angle
 * convention: y down, angles clockwise). Always the smaller arc (the interior angle). The label
 * sits just outside the arc, between the rays (`labelGap` px beyond the radius).
 */
export function arcGeometry(a: Px, v: Px, b: Px, radius: number, labelGap = 34): ArcGeometry {
  const ta = Math.atan2(a.y - v.y, a.x - v.x);
  const tb = Math.atan2(b.y - v.y, b.x - v.x);
  let d = tb - ta;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  const mid = ta + d / 2;
  const lr = radius + labelGap;
  return {
    cx: v.x,
    cy: v.y,
    r: radius,
    start: ta,
    end: tb,
    anticlockwise: d < 0,
    label: { x: v.x + lr * Math.cos(mid), y: v.y + lr * Math.sin(mid) },
  };
}

/** Bounding box of the visible body, raw normalized coordinates (y is unaffected by mirroring). */
export interface NormBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Box around the reliably seen landmarks, with room for the top of the head (the nose is the
 * highest landmark) and the arms. Null when nobody is seen.
 */
export function poseBounds(l: Landmark[] | null, minVis = MIN_RELIABLE_VISIBILITY): NormBox | null {
  if (!l) return null;
  const pts = l.filter((p) => p && p.visibility >= minVis && Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length < 4) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const nose = l[LM.nose];
  const sh = l[LM.leftShoulder], sh2 = l[LM.rightShoulder];
  if (nose && nose.visibility >= minVis && sh && sh2) {
    // The skull top sits about 60% of the nose→shoulder drop above the nose.
    const drop = Math.max(0, (sh.y + sh2.y) / 2 - nose.y);
    minY = Math.min(minY, nose.y - 0.6 * drop);
  }
  return { minX: Math.max(0, minX), minY: Math.max(0, minY), maxX: Math.min(1, maxX), maxY: Math.min(1, maxY) };
}

export type BarSide = "top" | "bottom";

export interface OverlayLayout {
  side: BarSide;
  /** Bar box in stage pixels. */
  bar: { x: number; y: number; w: number; h: number };
  /** Rep counter text size (px). */
  countPx: number;
  /** Cue text size (px). */
  cuePx: number;
  /** Lines the cue may wrap to. */
  cueLines: number;
  /** Status glow thickness (px). */
  borderPx: number;
  /** Angle number size (px). */
  arcPx: number;
  /** Arc radius (px). */
  arcRadiusPx: number;
  /** How many pixels of the bar overlap the body box (0 = none). */
  overlapPx: number;
}

/** Placeholder sizing. ~6 m reading distance needs big text; the bar stays one or two lines. */
export const OVERLAY_PARAMS = {
  /** Bar height per line as a fraction of the stage's shorter side. */
  barFraction: 0.12,
  minBarPx: 40,
  /** The bar never takes more than this fraction of the stage height. */
  maxBarFraction: 0.2,
  /** Stay on the current side unless the other one has this much more room (fraction of bar height). */
  switchMargin: 0.5,
  borderFraction: 0.016,
  minBorderPx: 6,
  arcFraction: 0.04,
  minArcPx: 16,
} as const;

/**
 * Where and how big the HUD bar is. Portrait stages get a two-line bar (the cue can wrap);
 * landscape stages one line. The side with more free space above/below the body wins, with
 * hysteresis so the bar doesn't jump when the person moves a little.
 */
export function overlayLayout(stageW: number, stageH: number, box: NormBox | null, prev: BarSide | null = null): OverlayLayout {
  const P = OVERLAY_PARAMS;
  const short = Math.min(stageW, stageH);
  const portrait = stageH > stageW;
  const cueLines = portrait ? 2 : 1;
  const line = Math.max(P.minBarPx, Math.round(short * P.barFraction));
  const h = Math.min(Math.round(stageH * P.maxBarFraction), portrait ? Math.round(line * 1.6) : line);
  const freeTop = box ? box.minY * stageH : stageH / 2;
  const freeBottom = box ? (1 - box.maxY) * stageH : stageH / 2;
  let side: BarSide = prev ?? (freeBottom > freeTop ? "bottom" : "top");
  const freeOf = (s: BarSide) => (s === "top" ? freeTop : freeBottom);
  const other: BarSide = side === "top" ? "bottom" : "top";
  if (freeOf(other) - freeOf(side) > P.switchMargin * h) side = other;
  const overlapPx = Math.max(0, Math.round(h - freeOf(side)));
  const countPx = Math.round(portrait ? h * 0.6 : h * 0.72);
  const cuePx = Math.round(portrait ? (h * 0.78) / cueLines : h * 0.5);
  const borderPx = Math.max(P.minBorderPx, Math.round(short * P.borderFraction));
  const arcPx = Math.max(P.minArcPx, Math.round(short * P.arcFraction));
  return {
    side,
    bar: { x: 0, y: side === "top" ? 0 : stageH - h, w: stageW, h },
    countPx,
    cuePx,
    cueLines,
    borderPx,
    arcPx,
    arcRadiusPx: Math.round(arcPx * 1.6),
    overlapPx,
  };
}

/** Same layout? (Used to avoid re-rendering the page every frame.) */
export function sameLayout(a: OverlayLayout | null, b: OverlayLayout | null): boolean {
  if (!a || !b) return a === b;
  return a.side === b.side && a.bar.h === b.bar.h && a.bar.w === b.bar.w && a.bar.y === b.bar.y && Math.abs(a.overlapPx - b.overlapPx) < 8;
}
