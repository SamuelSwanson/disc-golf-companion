/**
 * Pure overlay geometry + a thin canvas painter. Landmarks are MediaPipe normalized image
 * coordinates (0–1 of the video frame). The <video> uses object-fit: contain, so the picture
 * is letterboxed/pillarboxed inside its box; `contentRect` finds where the picture really is.
 */
import { LM, MIN_RELIABLE_VISIBILITY, POSE_CONNECTIONS, type Landmark, type ThrowSetup } from "../../../core/pose/types";
import { getThrowSides, type Side } from "../../../core/pose/sides";
import type { MomentFlag, OverlayAnnotation } from "../../../core/review/types";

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

export interface OverlayLayout {
  /** Canvas backing-store size in device pixels. */
  pixelWidth: number;
  pixelHeight: number;
  /** Device pixels per CSS pixel actually used (backing width ÷ CSS width, so rounding can't skew it). */
  scale: number;
  /** Where the picture is, in CSS pixels of the canvas box. */
  rect: Rect;
}

/**
 * Canvas sizing + picture placement for one draw. Call with the canvas's CURRENT CSS size and
 * the video's intrinsic size (videoWidth/videoHeight) on every draw, so a resize, orientation
 * change or devicePixelRatio change can't leave a stale mapping (skeleton offset/stretched).
 */
export function overlayLayout(cssWidth: number, cssHeight: number, mediaW: number, mediaH: number, dpr: number): OverlayLayout {
  const d = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  if (!(cssWidth > 0) || !(cssHeight > 0)) return { pixelWidth: 0, pixelHeight: 0, scale: d, rect: { x: 0, y: 0, width: 0, height: 0 } };
  const pixelWidth = Math.max(1, Math.round(cssWidth * d));
  const pixelHeight = Math.max(1, Math.round(cssHeight * d));
  return { pixelWidth, pixelHeight, scale: pixelWidth / cssWidth, rect: contentRect(cssWidth, cssHeight, mediaW, mediaH) };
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

/** Paint a draw list. `scale` = devicePixelRatio (draw list is in CSS pixels); `opacity` fades the whole skeleton. */
export function paintSkeleton(ctx: CanvasRenderingContext2D, list: SkeletonDrawList, scale = 1, lineWidth = 3, opacity = 1): void {
  ctx.save();
  ctx.scale(scale, scale);
  ctx.lineCap = "round";
  for (const s of list.segments) {
    const w = s.role === "body" ? lineWidth : lineWidth + 1.5;
    ctx.globalAlpha = (s.reliable ? 1 : 0.4) * opacity;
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
    ctx.globalAlpha = (p.reliable ? 1 : 0.4) * opacity;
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

// ---------------------------------------------------------------------------------------------
// Review annotations (see src/core/review/types.ts): highlighted joints, an angle arc with its
// label, and "!" / "?" markers. Tone is always shown with a shape or symbol too, never colour only.
// ---------------------------------------------------------------------------------------------

/** Annotation colours by tone (chosen to read on video, paired with symbols/shapes). */
export const TONE_COLORS: Record<MomentFlag, string> = {
  "worth-a-look": "#fbbf24",
  unclear: "#c4b5fd",
  "nothing-flagged": "#2dd4bf",
  "not-marked": "#94a3b8",
};

/** Symbol drawn with each tone, so the meaning doesn't depend on colour. */
export const TONE_SYMBOLS: Record<MomentFlag, string> = {
  "worth-a-look": "!",
  unclear: "?",
  "nothing-flagged": "○",
  "not-marked": "–",
};

export interface HighlightDraw {
  tone: MomentFlag;
  segments: Array<{ x1: number; y1: number; x2: number; y2: number; reliable: boolean }>;
  points: Array<{ x: number; y: number; reliable: boolean }>;
}

export interface ArcDraw {
  tone: MomentFlag;
  cx: number;
  cy: number;
  radius: number;
  startAngle: number;
  endAngle: number;
  anticlockwise: boolean;
  label: string;
  labelX: number;
  labelY: number;
}

export interface MarkerDraw {
  tone: MomentFlag;
  x: number;
  y: number;
  symbol: string;
  text: string;
}

/** A straight line: solid for a body segment (e.g. heel → toe), dashed for a reference guide. */
export interface LineDraw {
  tone: MomentFlag;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dashed: boolean;
  label: string;
  labelX: number;
  labelY: number;
}

export interface AnnotationDrawList {
  highlights: HighlightDraw[];
  arcs: ArcDraw[];
  markers: MarkerDraw[];
  lines: LineDraw[];
}

/** Half-length of a guide line, as a fraction of the picture height (min 24 px). */
export const GUIDE_HALF_LENGTH = 0.06;

/**
 * Arc between rays b→a and b→c, the short way round (the interior angle). Angles are canvas
 * angles (radians, y down); pass the result straight to ctx.arc.
 */
export function arcBetween(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
): { startAngle: number; endAngle: number; anticlockwise: boolean; bisector: number } {
  const ta = Math.atan2(a.y - b.y, a.x - b.x);
  const tc = Math.atan2(c.y - b.y, c.x - b.x);
  let diff = tc - ta;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff <= -Math.PI) diff += 2 * Math.PI;
  return { startAngle: ta, endAngle: ta + diff, anticlockwise: diff < 0, bisector: ta + diff / 2 };
}

const dist = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y);

/** Map review annotations to box-pixel drawing instructions. Missing landmarks are skipped. */
export function buildAnnotations(
  landmarks: readonly Landmark[] | null,
  rect: Rect,
  annotations: readonly OverlayAnnotation[],
): AnnotationDrawList {
  const out: AnnotationDrawList = { highlights: [], arcs: [], markers: [], lines: [] };
  if (!landmarks || rect.width <= 0 || rect.height <= 0) return out;
  const at = (i: number) => {
    const l = landmarks[i];
    return l ? { ...mapPoint(l, rect), reliable: isReliable(l) } : null;
  };
  for (const ann of annotations) {
    if (ann.kind === "highlight") {
      const set = new Set(ann.landmarks);
      const h: HighlightDraw = { tone: ann.tone, segments: [], points: [] };
      for (const [a, b] of POSE_CONNECTIONS) {
        if (!set.has(a) || !set.has(b)) continue;
        const pa = at(a);
        const pb = at(b);
        if (pa && pb) h.segments.push({ x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, reliable: pa.reliable && pb.reliable });
      }
      for (const i of ann.landmarks) {
        const p = at(i);
        if (p) h.points.push(p);
      }
      if (h.segments.length || h.points.length) out.highlights.push(h);
    } else if (ann.kind === "angle-arc") {
      const pa = at(ann.a);
      const pb = at(ann.b);
      const pc = at(ann.c);
      if (!pa || !pb || !pc) continue;
      const shortest = Math.min(dist(pa, pb), dist(pc, pb));
      if (shortest < 1) continue;
      const radius = Math.max(8, Math.min(28, shortest * 0.45));
      const g = arcBetween(pa, pb, pc);
      const lr = radius + 16;
      out.arcs.push({
        tone: ann.tone,
        cx: pb.x,
        cy: pb.y,
        radius,
        startAngle: g.startAngle,
        endAngle: g.endAngle,
        anticlockwise: g.anticlockwise,
        label: ann.tone === "worth-a-look" || ann.tone === "unclear" ? `${TONE_SYMBOLS[ann.tone]} ${ann.label}` : ann.label,
        labelX: pb.x + Math.cos(g.bisector) * lr,
        labelY: pb.y + Math.sin(g.bisector) * lr,
      });
    } else if (ann.kind === "segment") {
      const pa = at(ann.from);
      const pb = at(ann.to);
      if (!pa || !pb || dist(pa, pb) < 1) continue;
      out.lines.push({ tone: ann.tone, x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, dashed: false, label: ann.label ?? "", labelX: pb.x + 8, labelY: pb.y + 14 });
    } else if (ann.kind === "guide-line") {
      const p = at(ann.through);
      if (!p) continue;
      const half = Math.max(24, rect.height * GUIDE_HALF_LENGTH);
      const a = (ann.angleDeg * Math.PI) / 180;
      const dx = Math.cos(a) * half, dy = Math.sin(a) * half;
      out.lines.push({ tone: ann.tone, x1: p.x - dx, y1: p.y - dy, x2: p.x + dx, y2: p.y + dy, dashed: true, label: ann.label, labelX: p.x + dx + 6, labelY: p.y + dy });
    } else {
      const p = at(ann.landmark);
      if (!p) continue;
      out.markers.push({ tone: ann.tone, x: p.x, y: p.y, symbol: TONE_SYMBOLS[ann.tone], text: ann.text });
    }
  }
  return out;
}

function pillText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, align: "left" | "center"): void {
  ctx.font = "600 12px system-ui, sans-serif";
  const w = ctx.measureText(text).width;
  const padX = 5;
  const h = 18;
  const left = align === "center" ? x - w / 2 - padX : x;
  ctx.fillStyle = "rgba(0,0,0,0.72)";
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(left, y - h / 2, w + padX * 2, h, 4);
  else ctx.rect(left, y - h / 2, w + padX * 2, h);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, left + padX, y + 0.5);
}

/**
 * Paint annotations. `layer` "under" draws highlight glows (call before paintSkeleton);
 * "over" draws arcs and markers (call after). `scale` = devicePixelRatio.
 */
export function paintAnnotations(ctx: CanvasRenderingContext2D, list: AnnotationDrawList, scale = 1, layer: "under" | "over" = "over"): void {
  ctx.save();
  ctx.scale(scale, scale);
  ctx.lineCap = "round";
  if (layer === "under") {
    for (const h of list.highlights) {
      const color = TONE_COLORS[h.tone];
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
      ctx.globalAlpha = 0.55;
      // Worth-a-look glows are dashed so the tone is readable without colour.
      ctx.setLineDash(h.tone === "worth-a-look" ? [10, 6] : []);
      ctx.lineWidth = 12;
      for (const s of h.segments) {
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      for (const p of h.points) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    for (const l of list.lines) {
      const color = TONE_COLORS[l.tone];
      // Dashed = reference guide, solid = a measured body line, so the meaning doesn't rely on colour.
      ctx.setLineDash(l.dashed ? [8, 6] : []);
      ctx.strokeStyle = "rgba(0,0,0,0.7)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = l.dashed ? 2 : 3;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (l.label) pillText(ctx, l.label, l.labelX, l.labelY, color, "left");
    }
    for (const a of list.arcs) {
      const color = TONE_COLORS[a.tone];
      ctx.strokeStyle = "rgba(0,0,0,0.7)";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(a.cx, a.cy, a.radius, a.startAngle, a.endAngle, a.anticlockwise);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(a.cx, a.cy, a.radius, a.startAngle, a.endAngle, a.anticlockwise);
      ctx.stroke();
      pillText(ctx, a.label, a.labelX, a.labelY, color, "center");
    }
    for (const m of list.markers) {
      const color = TONE_COLORS[m.tone];
      const cx = m.x + 14;
      const cy = m.y - 14;
      ctx.fillStyle = "rgba(0,0,0,0.75)";
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = "700 13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(m.symbol, cx, cy + 0.5);
      if (m.text) pillText(ctx, m.text, cx + 13, cy, color, "left");
    }
  }
  ctx.restore();
}
