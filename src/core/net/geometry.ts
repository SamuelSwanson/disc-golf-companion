/**
 * Net accuracy geometry (issue #63). The phone stands behind the thrower facing a practice net.
 * The thrower taps two opposite corners of the area they want to hit on the picture; that area is a
 * grid of equal square cells (1 × 1 for a single target). A throw's hit point is another tap.
 *
 * Points are normalised picture coordinates (0–1, y down). Distances are worked out in "picture
 * heights" so a square stays square on a wide picture, then converted to feet from the cell size
 * the person says it is. This ignores perspective, which is small when the phone is behind and
 * roughly square-on to the net; it is an estimate and is labelled as one.
 */

export interface Point {
  x: number;
  y: number;
}

export interface TargetZone {
  /** Middle of the whole zone. */
  center: Point;
  cols: number;
  rows: number;
  /** One cell's side, in picture heights. */
  cell: number;
  /** One cell's real side, in feet (default 1). */
  cellFt: number;
  /** Picture width ÷ height, to keep squares square. */
  aspect: number;
}

export interface ZoneOptions {
  cols?: number;
  rows?: number;
  cellFt?: number;
  aspect?: number;
}

/** The smallest zone worth scoring: a cell side under this many picture heights is a stray tap. */
export const MIN_CELL = 0.01;

/** Builds the zone from two opposite corner taps. Null when the taps are too close together. */
export function zoneFromCorners(a: Point, b: Point, opts: ZoneOptions = {}): TargetZone | null {
  const cols = Math.max(1, Math.round(opts.cols ?? 1));
  const rows = Math.max(1, Math.round(opts.rows ?? 1));
  const aspect = opts.aspect && opts.aspect > 0 ? opts.aspect : 1;
  const w = Math.abs(b.x - a.x) * aspect;
  const h = Math.abs(b.y - a.y);
  const cell = (w / cols + h / rows) / 2;
  if (cell < MIN_CELL) return null;
  return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, cols, rows, cell, cellFt: opts.cellFt ?? 1, aspect };
}

/** A cell's middle, as a picture point. col 0 is the left column, row 0 the top row. */
export function cellCenter(z: TargetZone, col: number, row: number): Point {
  return {
    x: z.center.x + ((col - (z.cols - 1) / 2) * z.cell) / z.aspect,
    y: z.center.y + (row - (z.rows - 1) / 2) * z.cell,
  };
}

export interface Hit {
  /** The disc's hit point is inside the cell that was aimed at. */
  hit: boolean;
  /** Feet right (+) or left (−) of the cell's middle, as the thrower sees it. */
  dxFt: number;
  /** Feet above (+) or below (−) the cell's middle. */
  dyFt: number;
  /** Straight-line miss from the middle, in feet. */
  distFt: number;
}

/** Where a hit point landed against the cell that was aimed at. */
export function scoreHit(z: TargetZone, col: number, row: number, p: Point): Hit {
  const c = cellCenter(z, col, row);
  const ftPerUnit = z.cellFt / z.cell;
  const dxFt = (p.x - c.x) * z.aspect * ftPerUnit;
  const dyFt = -(p.y - c.y) * ftPerUnit;
  const half = z.cellFt / 2;
  return { hit: Math.abs(dxFt) <= half && Math.abs(dyFt) <= half, dxFt, dyFt, distFt: Math.hypot(dxFt, dyFt) };
}

/** Which cell of the zone a point is in, or null outside it (to let a tap choose the aimed cell). */
export function cellAt(z: TargetZone, p: Point): { col: number; row: number } | null {
  const col = Math.floor(((p.x - z.center.x) * z.aspect) / z.cell + z.cols / 2);
  const row = Math.floor((p.y - z.center.y) / z.cell + z.rows / 2);
  return col >= 0 && col < z.cols && row >= 0 && row < z.rows ? { col, row } : null;
}

const INCH = 12;

/** "6 in left, 2 in high", or "On target" for a hit near the middle. Inches under a foot, feet and inches above. */
export function missWords(h: Hit): string {
  const parts: string[] = [];
  const horiz = Math.round(Math.abs(h.dxFt) * INCH);
  const vert = Math.round(Math.abs(h.dyFt) * INCH);
  if (horiz > 0) parts.push(`${horiz} in ${h.dxFt < 0 ? "left" : "right"}`);
  if (vert > 0) parts.push(`${vert} in ${h.dyFt < 0 ? "low" : "high"}`);
  return parts.length ? parts.join(", ") : "dead centre";
}

/** The cell's name for the voice: "top left", "centre", "bottom". A 1 × 1 zone is just "the target". */
export function cellName(z: Pick<TargetZone, "cols" | "rows">, col: number, row: number): string {
  if (z.cols === 1 && z.rows === 1) return "the target";
  const v = z.rows === 1 ? "" : row === 0 ? "top" : row === z.rows - 1 ? "bottom" : "middle";
  const h = z.cols === 1 ? "" : col === 0 ? "left" : col === z.cols - 1 ? "right" : "centre";
  if (v === "middle" && (h === "centre" || h === "")) return "centre";
  if (h === "centre" && v === "") return "centre";
  return [v, h].filter(Boolean).join(" ");
}
