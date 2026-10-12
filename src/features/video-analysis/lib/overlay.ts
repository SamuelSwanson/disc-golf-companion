/**
 * Pure overlay geometry + a thin canvas painter. Landmarks are MediaPipe normalized image
 * coordinates (0–1 of the video frame). The <video> uses object-fit: contain, so the picture
 * is letterboxed/pillarboxed inside its box; `contentRect` finds where the picture really is.
 */
import { LM, MIN_RELIABLE_VISIBILITY, POSE_CONNECTIONS, type Landmark, type ThrowSetup } from "../../../core/pose/types";
import { getThrowSides, type Side } from "../../../core/pose/sides";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where a mediaW×mediaH picture lands inside a boxW×boxH box with object-fit: contain. */
export function contentRect(boxW: number, boxH: number, mediaW: number, mediaH: number): Rect {
  if (boxW <= 0 || boxH <= 0) return { x: 0, y: 0, width: 0, height: 0 };
  if (!(mediaW > 0) || !(mediaH > 0)) return { x: 0, y: 0, width: boxW, height: boxH };
  const scale = Math.min(boxW / mediaW, boxH / mediaH);
  const width = mediaW * scale;
  const height = mediaH * scale;
  return { x: (boxW - width) / 2, y: (boxH - height) / 2, width, height };
}

/** Normalized landmark → box pixel coordinates. */
export function mapPoint(p: { x: number; y: number }, rect: Rect): { x: number; y: number } {
  return { x: rect.x + p.x * rect.width, y: rect.y + p.y * rect.height };
}

export type SegmentRole = "arm" | "plant" | "body";

export interface SkeletonSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  reliable: boolean;
  role: SegmentRole;
}

export interface SkeletonPoint {
  index: number;
  x: number;
  y: number;
  reliable: boolean;
  role: SegmentRole;
}

export interface SkeletonDrawList {
  segments: SkeletonSegment[];
  points: SkeletonPoint[];
}

export interface Highlight {
  arm: ReadonlySet<number>;
  plant: ReadonlySet<number>;
}

function armIndices(side: Side): number[] {
  return side === "left"
    ? [LM.leftShoulder, LM.leftElbow, LM.leftWrist, LM.leftPinky, LM.leftIndex, LM.leftThumb]
    : [LM.rightShoulder, LM.rightElbow, LM.rightWrist, LM.rightPinky, LM.rightIndex, LM.rightThumb];
}

function legIndices(side: Side): number[] {
  return side === "left"
    ? [LM.leftHip, LM.leftKnee, LM.leftAnkle, LM.leftHeel, LM.leftFootIndex]
    : [LM.rightHip, LM.rightKnee, LM.rightAnkle, LM.rightHeel, LM.rightFootIndex];
}

/** Throwing arm and plant leg landmark sets for a setup. */
export function highlightFor(setup: ThrowSetup | null): Highlight {
  if (!setup) return { arm: new Set(), plant: new Set() };
  const sides = getThrowSides(setup.style, setup.handedness);
  return { arm: new Set(armIndices(sides.throwingArm)), plant: new Set(legIndices(sides.plantFoot)) };
}

function roleOf(i: number, h: Highlight): SegmentRole {
  if (h.arm.has(i)) return "arm";
  if (h.plant.has(i)) return "plant";
  return "body";
}

function segmentRole(a: number, b: number, h: Highlight): SegmentRole {
  if (h.arm.has(a) && h.arm.has(b)) return "arm";
  if (h.plant.has(a) && h.plant.has(b)) return "plant";
  return "body";
}

const isReliable = (lm: Landmark | undefined) => !!lm && lm.visibility >= MIN_RELIABLE_VISIBILITY;

/** Indices drawn as joints (face points other than the nose are skipped to reduce clutter). */
const DRAWN_POINTS = new Set(POSE_CONNECTIONS.flat());

/**
 * Build the list of lines/points to draw. Unreliable landmarks (visibility below
 * MIN_RELIABLE_VISIBILITY) are flagged; when `showUnreliable` is false they are omitted.
 */
export function buildSkeleton(
  landmarks: readonly Landmark[] | null,
  rect: Rect,
  opts: { showUnreliable: boolean; highlight: Highlight },
): SkeletonDrawList {
  if (!landmarks || rect.width <= 0 || rect.height <= 0) return { segments: [], points: [] };
  const segments: SkeletonSegment[] = [];
  for (const [a, b] of POSE_CONNECTIONS) {
    const la = landmarks[a];
    const lb = landmarks[b];
    if (!la || !lb) continue;
    const reliable = isReliable(la) && isReliable(lb);
    if (!reliable && !opts.showUnreliable) continue;
    const p1 = mapPoint(la, rect);
    const p2 = mapPoint(lb, rect);
    segments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, reliable, role: segmentRole(a, b, opts.highlight) });
  }
  const points: SkeletonPoint[] = [];
  landmarks.forEach((lm, index) => {
    if (!DRAWN_POINTS.has(index)) return;
    const reliable = isReliable(lm);
    if (!reliable && !opts.showUnreliable) return;
    const p = mapPoint(lm, rect);
    points.push({ index, x: p.x, y: p.y, reliable, role: roleOf(index, opts.highlight) });
  });
  return { segments, points };
}

/** Overlay colours (fixed, chosen to read on video; a text legend accompanies them in the UI). */
export const OVERLAY_COLORS: Record<SegmentRole, string> = {
  arm: "#f97316",
  plant: "#22d3ee",
  body: "#f8fafc",
};

/** Paint a draw list. `scale` = devicePixelRatio (draw list is in CSS pixels). */
export function paintSkeleton(ctx: CanvasRenderingContext2D, list: SkeletonDrawList, scale = 1, lineWidth = 3): void {
  ctx.save();
  ctx.scale(scale, scale);
  ctx.lineCap = "round";
  for (const s of list.segments) {
    const w = s.role === "body" ? lineWidth : lineWidth + 1.5;
    ctx.globalAlpha = s.reliable ? 1 : 0.4;
    ctx.setLineDash(s.reliable ? [] : [5, 5]);
    // dark outline for contrast on bright footage
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = w + 2;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
    ctx.strokeStyle = OVERLAY_COLORS[s.role];
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const p of list.points) {
    ctx.globalAlpha = p.reliable ? 1 : 0.4;
    ctx.fillStyle = OVERLAY_COLORS[p.role];
    ctx.strokeStyle = "rgba(0,0,0,0.7)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.role === "body" ? lineWidth : lineWidth + 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
