/** 2D geometry in image space. All angles in degrees. */

export interface Point2 {
  x: number;
  y: number;
}

/**
 * Interior angle ABC at vertex B, 0–180°. Computed in the image plane, so it is the
 * PROJECTED angle — the true 3D joint angle may differ when the limb is not parallel to the image.
 * `aspect` = width/height, so normalized coordinates are converted to square pixels first.
 */
export function jointAngleDeg(a: Point2, b: Point2, c: Point2, aspect = 1): number {
  const v1x = (a.x - b.x) * aspect, v1y = a.y - b.y;
  const v2x = (c.x - b.x) * aspect, v2y = c.y - b.y;
  const n1 = Math.hypot(v1x, v1y), n2 = Math.hypot(v2x, v2y);
  if (n1 === 0 || n2 === 0) return NaN;
  const cos = Math.min(1, Math.max(-1, (v1x * v2x + v1y * v2y) / (n1 * n2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Orientation of the line from p to q relative to image horizontal, (-180, 180]. Up is positive. */
export function lineAngleDeg(p: Point2, q: Point2, aspect = 1): number {
  return (Math.atan2(-(q.y - p.y), (q.x - p.x) * aspect) * 180) / Math.PI;
}

/** Lean of the segment from `lower` to `upper` away from image vertical, degrees (0 = upright). Signed: + toward image-right. */
export function leanFromVerticalDeg(lower: Point2, upper: Point2, aspect = 1): number {
  return (Math.atan2((upper.x - lower.x) * aspect, -(upper.y - lower.y)) * 180) / Math.PI;
}
