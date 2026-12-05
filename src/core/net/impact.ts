/**
 * Finds where a thrown disc reached the net from a short run of small greyscale pictures (issue #63).
 * EXPERIMENTAL: tuned on synthetic frames only. It only ever SUGGESTS a point; the app lets the person
 * accept or tap the real one.
 *
 * The idea: the disc is a small compact patch that changes between pictures and travels in a steady
 * direction; the thrower's arm and the net's flutter are big, spread-out changes. So: per pair of
 * pictures find the compact changed patches, link them into a track, and call the last patch of the
 * first steady track the hit.
 */

export interface GreyFrame {
  /** Time of the picture, ms. */
  tMs: number;
  /** Greyscale pixels, row by row, width × height. */
  data: Uint8Array | Uint8ClampedArray;
}

export const IMPACT_PARAMS = {
  /** A pixel counts as changed when it differs by at least this (0–255). */
  changeThreshold: 28,
  /** A disc-sized patch covers between these shares of the picture. */
  minArea: 0.0004,
  maxArea: 0.02,
  /** Patches in one track are at most this far apart between pictures (picture heights). */
  maxJump: 0.25,
  /** A track needs at least this many patches, moving at least this far overall (picture heights). */
  minTrackLength: 3,
  minTravel: 0.04,
} as const;

export interface ImpactSuggestion {
  /** Picture coordinates, 0–1, y down. */
  x: number;
  y: number;
  /** The index of the picture the disc was last seen in. */
  frame: number;
  /** How many patches made the track (more = surer). */
  trackLength: number;
}

interface Patch {
  x: number;
  y: number;
  frame: number;
}

/** Compact changed patches between two pictures: 4-connected components of changed pixels, disc-sized only. */
function patchesBetween(a: GreyFrame, b: GreyFrame, w: number, h: number, frame: number): Patch[] {
  const P = IMPACT_PARAMS;
  const changed = new Uint8Array(w * h);
  for (let i = 0; i < changed.length; i++) changed[i] = Math.abs((b.data[i] as number) - (a.data[i] as number)) >= P.changeThreshold ? 1 : 0;
  const seen = new Uint8Array(w * h);
  const out: Patch[] = [];
  const stack: number[] = [];
  for (let start = 0; start < changed.length; start++) {
    if (!changed[start] || seen[start]) continue;
    let n = 0, sx = 0, sy = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop() as number;
      const x = i % w, y = (i - x) / w;
      n++;
      sx += x;
      sy += y;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j >= 0 && changed[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    const share = n / (w * h);
    if (share >= P.minArea && share <= P.maxArea) out.push({ x: (sx / n + 0.5) / w, y: (sy / n + 0.5) / h, frame });
  }
  return out;
}

/**
 * The suggested hit point, or null when no steady disc-sized track was seen. `aspect` is the
 * picture's width ÷ height (distances are in picture heights).
 */
export function suggestImpact(frames: readonly GreyFrame[], w: number, h: number, aspect: number): ImpactSuggestion | null {
  const P = IMPACT_PARAMS;
  if (frames.length < P.minTrackLength + 1 || w < 4 || h < 4) return null;
  const perPair: Patch[][] = [];
  for (let i = 1; i < frames.length; i++) perPair.push(patchesBetween(frames[i - 1]!, frames[i]!, w, h, i));

  // Link patches in neighbouring pairs into tracks, nearest first.
  const dist = (p: Patch, q: Patch) => Math.hypot((p.x - q.x) * aspect, p.y - q.y);
  const tracks: Patch[][] = [];
  const open: Patch[][] = [];
  for (const patches of perPair) {
    const taken = new Set<Patch>();
    const next: Patch[][] = [];
    for (const t of open) {
      const last = t[t.length - 1]!;
      let best: Patch | null = null, bestD: number = P.maxJump;
      for (const p of patches) {
        if (taken.has(p)) continue;
        const d = dist(last, p);
        if (d <= bestD) { best = p; bestD = d; }
      }
      if (best) {
        taken.add(best);
        t.push(best);
        next.push(t);
      }
    }
    for (const p of patches) if (!taken.has(p)) { const t = [p]; tracks.push(t); next.push(t); }
    open.length = 0;
    open.push(...next);
  }

  const steady = tracks.filter((t) => t.length >= P.minTrackLength && dist(t[0]!, t[t.length - 1]!) >= P.minTravel);
  if (!steady.length) return null;
  // The first steady track in time is the throw; the thrower's follow-through and the net's swing come after.
  steady.sort((a, b) => a[0]!.frame - b[0]!.frame);
  const t = steady[0]!;
  const last = t[t.length - 1]!;
  return { x: last.x, y: last.y, frame: last.frame, trackLength: t.length };
}

/** A square of side `size` greyscale pixels, centred at (cx, cy), drawn into `data` (test and demo helper). */
export function drawPatch(data: Uint8Array, w: number, cx: number, cy: number, size: number, value: number): void {
  for (let y = Math.round(cy - size / 2); y < Math.round(cy + size / 2); y++)
    for (let x = Math.round(cx - size / 2); x < Math.round(cx + size / 2); x++) if (x >= 0 && y >= 0 && x < w && y * w + x < data.length) data[y * w + x] = value;
}
