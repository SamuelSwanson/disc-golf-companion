/**
 * Plant-foot angle to the target line ("plant-foot-angle-v1"). Pure per-frame geometry; see
 * docs/MEASUREMENTS.md for the plain-language description.
 *
 * Convention: 90° = the foot (heel → toe) is perpendicular to the target line; > 90° = the toe is
 * turned AWAY from the target ("closed"); < 90° = the toe is turned TOWARD the target ("open").
 *
 * 2D video only shows the foot's direction partly, so this is always an ESTIMATE:
 * - Rear view (target away from the camera) / front-oblique (target toward the camera): the
 *   SIDEWAYS part of the foot is seen at true size, the toward/away-from-target part is squashed
 *   by depth. So |sin(angle)| = sideways heel→toe length ÷ expected foot length, and whether the toe
 *   points toward or away from the target comes from whether it sits further from or nearer to the
 *   camera than the heel (higher or lower in the picture).
 * - Side view (target across the picture): the ALONG-THE-TARGET part is seen at true size, the
 *   toward/away-from-camera part is hidden. So cos(angle) = (heel→toe distance along the target
 *   direction) ÷ expected foot length: a perpendicular foot looks short, an open foot looks long
 *   with the toe ahead of the heel. Toe-toward-camera and toe-away-from-camera look the same, but
 *   both mean "not pointing at the target", so for this angle it doesn't matter.
 * The expected foot length is FOOT_ANGLE_PARAMS.footLengthBodyHeights × the body-height proxy,
 * raised to the longest the feet actually appeared in the clip when that is longer.
 */
import type { CameraView, Handedness, ThrowStyle } from "../pose/types";

/** Placeholder tuning (untested on real clips). */
export const FOOT_ANGLE_PARAMS = {
  /**
   * Assumed heel → toe length as a fraction of the body-height proxy (nose → ankles). Real feet are
   * about 0.15 of standing height; the proxy is ~0.87 of standing height and the heel/toe landmarks
   * sit a little inside the foot's ends, which roughly cancel out. Untested assumption.
   */
  footLengthBodyHeights: 0.15,
  /** Percentile of the per-frame longest apparent foot length used to raise the assumed length. */
  calibrationPercentile: 0.9,
  /** Brace window after plant over which the reported median is taken (s). */
  braceWindowS: 0.1,
  /**
   * Rear/front-oblique: the toe's height difference from the heel (as a fraction of the foot length)
   * below which "toward vs away from the target" can't be told apart.
   */
  depthDeadband: 0.03,
  /** Rear/front-oblique: toe pointing the "wrong" way sideways by more than this fraction of the foot length. */
  wrongSideFraction: 0.35,
  /** Apparent ÷ expected length above this means the foot-length assumption doesn't fit this clip. */
  maxRatio: 1.25,
} as const;

/** Image side (+1 image-right, −1 image-left) the plant toe points toward when the foot is perpendicular, seen from BEHIND. */
export function rearToeSide(style: ThrowStyle, handedness: Handedness): 1 | -1 {
  // RHBH: side-on with the chest facing left of the target line → toe toward image-left from behind.
  const s = style === "backhand" ? -1 : 1;
  return (handedness === "right" ? s : -s) as 1 | -1;
}

export interface FootAngleGeometry {
  view: CameraView;
  /** Side view: +1 target image-right, −1 image-left. */
  dir: 1 | -1 | null;
  /** Rear/front-oblique: +1 when "toward the target" is UP in the picture (target away from camera), −1 when DOWN. */
  depthUp: 1 | -1;
  /** Rear/front-oblique: image side the toe points to when perpendicular (rearToeSide, mirrored for a front view). */
  toeSide: 1 | -1;
  aspect: number;
  /** Expected heel → toe length in image-height units. */
  footLength: number;
}

export interface FootAngleFrame {
  /** Degrees, 0–180. */
  value: number;
  /** Apparent (true-size component) ÷ expected length, before clamping. */
  ratio: number;
  /** Rear/front-oblique: couldn't tell whether the toe points toward or away from the target. */
  signUnclear: boolean;
  /** Rear/front-oblique: toe points sideways the opposite way from usual for this style. */
  wrongSide: boolean;
}

const deg = (r: number) => (r * 180) / Math.PI;

/** Angle for one frame from the plant heel and toe (normalized image coordinates). */
export function footAngleFrame(heel: { x: number; y: number }, toe: { x: number; y: number }, g: FootAngleGeometry): FootAngleFrame | null {
  if (!(g.footLength > 0)) return null;
  const dx = (toe.x - heel.x) * g.aspect;
  const dy = toe.y - heel.y;
  if (g.view === "side") {
    if (g.dir === null) return null;
    const along = (g.dir * dx) / g.footLength; // + = toe ahead of the heel, toward the target
    const c = Math.max(-1, Math.min(1, along));
    return { value: deg(Math.acos(c)), ratio: Math.abs(along), signUnclear: false, wrongSide: false };
  }
  const side = (g.toeSide * dx) / g.footLength; // + = toe toward the usual side
  const s = Math.min(1, Math.abs(side));
  const toward = -g.depthUp * dy; // + = toe further toward the target than the heel
  const signUnclear = Math.abs(dy) < FOOT_ANGLE_PARAMS.depthDeadband * g.footLength;
  const fromTarget = deg(Math.asin(s)); // 0..90 from the target line
  const value = toward >= 0 ? fromTarget : 180 - fromTarget;
  return { value, ratio: Math.abs(side), signUnclear, wrongSide: side < -FOOT_ANGLE_PARAMS.wrongSideFraction };
}

/**
 * Longest TRUE-SIZE heel → toe component of a foot in one frame (image-height units): its sideways
 * (x) extent. In a side view that is the along-the-target part, in a rear view the sideways part;
 * either way it can't be longer than the real foot, so the longest seen in a clip is a lower bound
 * on the foot length.
 */
export function apparentFootLength(heel: { x: number }, toe: { x: number }, aspect: number): number {
  return Math.abs(toe.x - heel.x) * aspect;
}
