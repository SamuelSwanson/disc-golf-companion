/**
 * Follows ONE disc by its colour and calls the hit when it suddenly stops or bounces (issue #63).
 * EXPERIMENTAL: tuned on synthetic frames only.
 *
 * 1. learnDisc: the person taps the disc once; we remember its colour.
 * 2. findDisc: in each picture, the disc is the disc-sized patch of that colour that is also moving
 *    (a poster or a wall of the same colour does not move, so it is ignored).
 * 3. detectHit: a run of fast steps, then the disc stops, turns back or is gone for a moment = it hit
 *    the net. The hit is where it was last seen moving fast.
 */

/** A small colour picture: RGBA pixels, row by row. */
export interface ColorFrame {
  tMs: number;
  w: number;
  h: number;
  data: Uint8Array | Uint8ClampedArray;
}

export interface DiscProfile {
  r: number;
  g: number;
  b: number;
}

export interface Sighting {
  tMs: number;
  /** Picture coordinates, 0–1, y down. */
  x: number;
  y: number;
}

export const DISC_PARAMS = {
  /** A pixel is "the disc's colour" within this distance in RGB (0–441). */
  colorTol: 55,
  /** A pixel counts as moving when any colour channel changed by at least this. */
  changeThreshold: 24,
  /** At least this share of a patch must be moving. */
  minMovingShare: 0.25,
  /** A disc-sized patch covers between these shares of the picture. */
  minArea: 0.00015,
  maxArea: 0.02,
  /** Faster than this (picture heights per second) is flying. */
  fastSpeed: 0.25,
  /** A flight needs this many fast steps in a row. */
  minFastSteps: 3,
  /** Sightings further apart than this (ms) are not one flight. */
  maxGapMs: 120,
  /** The disc must have stopped, turned or vanished for this long (ms) before a hit is called. */
  settleMs: 150,
  /** Turning back by more than this (cosine of the angle between steps) ends the flight: a bounce. */
  reverseCos: -0.2,
} as const;

const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1]!;

/** The colour of the disc the person tapped: the median of a small window, so a tap on its edge still works. */
export function learnDisc(f: ColorFrame, x: number, y: number, radiusPx = 2): DiscProfile {
  const cx = Math.round(x * f.w - 0.5);
  const cy = Math.round(y * f.h - 0.5);
  const r: number[] = [], g: number[] = [], b: number[] = [];
  for (let yy = Math.max(0, cy - radiusPx); yy <= Math.min(f.h - 1, cy + radiusPx); yy++)
    for (let xx = Math.max(0, cx - radiusPx); xx <= Math.min(f.w - 1, cx + radiusPx); xx++) {
      const i = (yy * f.w + xx) * 4;
      r.push(f.data[i]!);
      g.push(f.data[i + 1]!);
      b.push(f.data[i + 2]!);
    }
  if (!r.length) return { r: 128, g: 128, b: 128 };
  return { r: median(r), g: median(g), b: median(b) };
}

/** Where the disc is in `cur` (compared with `prev` to see what moves), or null. */
export function findDisc(prev: ColorFrame, cur: ColorFrame, p: DiscProfile): { x: number; y: number } | null {
  const P = DISC_PARAMS;
  const { w, h } = cur;
  if (prev.w !== w || prev.h !== h) return null;
  const n = w * h;
  const match = new Uint8Array(n);
  const moving = new Uint8Array(n);
  const tol2 = P.colorTol * P.colorTol;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const dr = cur.data[o]! - p.r, dg = cur.data[o + 1]! - p.g, db = cur.data[o + 2]! - p.b;
    if (dr * dr + dg * dg + db * db <= tol2) match[i] = 1;
    const m = Math.max(Math.abs(cur.data[o]! - prev.data[o]!), Math.abs(cur.data[o + 1]! - prev.data[o + 1]!), Math.abs(cur.data[o + 2]! - prev.data[o + 2]!));
    if (m >= P.changeThreshold) moving[i] = 1;
  }
  const seen = new Uint8Array(n);
  const stack: number[] = [];
  let best: { x: number; y: number; moved: number } | null = null;
  for (let s = 0; s < n; s++) {
    if (!match[s] || seen[s]) continue;
    let area = 0, moved = 0, sx = 0, sy = 0;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop() as number;
      const x = i % w, y = (i - x) / w;
      area++;
      sx += x;
      sy += y;
      if (moving[i]) moved++;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && match[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    const share = area / n;
    if (share < P.minArea || share > P.maxArea || moved / area < P.minMovingShare) continue;
    if (!best || moved > best.moved) best = { x: (sx / area + 0.5) / w, y: (sy / area + 0.5) / h, moved };
  }
  return best && { x: best.x, y: best.y };
}

export interface HitOptions {
  /** Picture width ÷ height, so distances are in picture heights. */
  aspect: number;
  /** Only a hit within `radius` (picture heights) of this point counts. */
  near?: { x: number; y: number; radius: number };
  /** Ignore hits at or before this time (ms): already reported. */
  afterMs?: number;
}

/**
 * The latest finished flight in `sightings` (oldest first), or null. A flight is a run of fast steps;
 * it is a hit once the disc has stopped, turned back or gone for `settleMs`. Returns where it was last seen flying.
 */
export function detectHit(sightings: readonly Sighting[], nowMs: number, o: HitOptions): Sighting | null {
  const P = DISC_PARAMS;
  let result: Sighting | null = null;
  let fast = 0;
  let prevStep: { dx: number; dy: number } | null = null;
  let last: Sighting | null = null;
  const finish = () => {
    if (fast >= P.minFastSteps && last && nowMs - last.tMs >= P.settleMs && last.tMs > (o.afterMs ?? -Infinity)) {
      const ok = !o.near || Math.hypot((last.x - o.near.x) * o.aspect, last.y - o.near.y) <= o.near.radius;
      if (ok) result = last;
    }
    fast = 0;
    prevStep = null;
  };
  for (let k = 1; k < sightings.length; k++) {
    const a = sightings[k - 1]!, b = sightings[k]!;
    const dt = b.tMs - a.tMs;
    const dx = (b.x - a.x) * o.aspect, dy = b.y - a.y;
    const speed = dt > 0 ? Math.hypot(dx, dy) / (dt / 1000) : 0;
    const flying = dt > 0 && dt <= P.maxGapMs && speed >= P.fastSpeed;
    const turned = !!prevStep && (prevStep.dx * dx + prevStep.dy * dy) / (Math.hypot(prevStep.dx, prevStep.dy) * Math.hypot(dx, dy) || 1) < P.reverseCos;
    if (flying && !turned) {
      fast++;
      last = b;
      prevStep = { dx, dy };
    } else {
      finish();
      last = null;
    }
  }
  finish();
  return result;
}
