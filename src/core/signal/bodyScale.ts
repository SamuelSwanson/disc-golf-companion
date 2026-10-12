/**
 * Body-size normalization. Distances are divided by a body-height PROXY so that results do not
 * depend on how far the camera was from the thrower.
 *
 * Proxy: distance from the nose to the midpoint of the two ankles (aspect-corrected), median
 * over all frames where all three landmarks are reliable. Because it stops at the nose and the
 * ankles, it is roughly 0.85–0.9 of standing height, and it shrinks when the thrower crouches or
 * leans; the median over the clip reduces (but does not remove) that effect.
 */
import { LM, MIN_RELIABLE_VISIBILITY, type PoseFrame } from "../pose/types";

export interface BodyScale {
  /** Body-height proxy in image-height units. */
  value: number;
  framesUsed: number;
}

/** Minimum number of reliable frames needed before a body scale is reported. */
export const MIN_BODY_SCALE_FRAMES = 3;

export function bodyHeightScale(frames: PoseFrame[], aspect: number): BodyScale | null {
  const spans: number[] = [];
  for (const f of frames) {
    const l = f.landmarks;
    if (!l) continue;
    const nose = l[LM.nose], la = l[LM.leftAnkle], ra = l[LM.rightAnkle];
    if (!nose || !la || !ra) continue;
    if (nose.visibility < MIN_RELIABLE_VISIBILITY || la.visibility < MIN_RELIABLE_VISIBILITY || ra.visibility < MIN_RELIABLE_VISIBILITY) continue;
    const mx = (la.x + ra.x) / 2, my = (la.y + ra.y) / 2;
    const d = Math.hypot((nose.x - mx) * aspect, nose.y - my);
    if (Number.isFinite(d) && d > 0) spans.push(d);
  }
  if (spans.length < MIN_BODY_SCALE_FRAMES) return null;
  spans.sort((a, b) => a - b);
  const mid = Math.floor(spans.length / 2);
  const value = spans.length % 2 ? (spans[mid] as number) : ((spans[mid - 1] as number) + (spans[mid] as number)) / 2;
  return { value, framesUsed: spans.length };
}
