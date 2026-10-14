/**
 * TEST UTILITY — synthetic PoseFrame sequences with known ground truth.
 *
 * These clips are deliberately simple kinematic cartoons, built so that detectors and
 * measurements can be checked for SOFTWARE CORRECTNESS (right landmarks, right sides, right
 * units, honest gaps). They say nothing about biomechanical validity on real throws.
 *
 * Geometry is built in "square units" (1.0 = frame height, x scaled the same as y) and
 * converted to MediaPipe normalized coordinates with x = X / aspect.
 *
 * Handedness is applied by moving the anatomically correct landmarks: the generator has its
 * OWN style × hand table (independent of src/core/pose/sides.ts) deciding which leg plants and
 * which arm throws.
 */
import { LM, type CameraView, type Handedness, type Landmark, type PoseFrame, type TargetDirection, type ThrowSetup, type ThrowStyle } from "../../pose/types";

export interface SyntheticOptions {
  style?: ThrowStyle;
  handedness?: Handedness;
  view?: CameraView;
  /**
   * "image-left" mirrors the picture. "away-from-camera" / "toward-camera" (for rear and
   * front-oblique clips) only change the setup and the drawn plant foot: the cartoon body is drawn
   * as for "image-right".
   */
  targetDirection?: TargetDirection;
  /**
   * Plant-foot angle on the ground to the target line (deg; 90 = perpendicular, > 90 = toe turned
   * away from the target, < 90 = toward it), constant or per time. When given, the plant heel and
   * toe are redrawn for the camera view with a foot length of 0.15 × the clip's body-height proxy
   * (see truth.footLength): side view — along-target part in x, sideways part squashed into y;
   * rear / front view — sideways part in x, along-target part squashed (× 0.3) into y.
   */
  plantFootAngleDeg?: number | ((tS: number) => number);
  /**
   * Keeps the throwing arm at full reach-back for this long (s) before it swings forward (the
   * default 0 gives the brief, springy peak).
   */
  reachBackHoldS?: number;
  fps?: number;
  aspect?: number;
  durationS?: number;
  /** Plant-foot contact time (s). */
  plantS?: number;
  /** Release time (s) — truth only; release is never auto-detected. */
  releaseS?: number;
  /** Raw visibility per landmark; default 0.95. */
  visibility?: (frameIdx: number, landmark: number, tS: number) => number;
  /** Frames for which no person is reported (landmarks: null). */
  dropFrame?: (frameIdx: number) => boolean;
  /**
   * Side view only: apparent shoulder width (square units) instead of the default near edge-on
   * 0.03, e.g. to mimic a chest turned toward the camera.
   */
  sideShoulderWidth?: number;
  /**
   * Rotates the throwing ELBOW about the throwing shoulder by this many degrees, in the direction
   * of the cartoon's arm-line angle (forward → down → back), for frames where it returns non-zero.
   * The wrist is left where it was, so this changes the upper-arm angles (and the elbow angle,
   * which truth.elbowDeg then reports from the drawn points) without moving the hand.
   */
  elbowLagDeg?: (frameIdx: number, tS: number) => number;
  /**
   * Opt-in, more throw-like pull for the power-pocket tests (default false keeps the original
   * windmill arm). After full reach-back the throwing hand scoops down and forward and passes
   * closest to the chest (shoulder midpoint) at truth.powerPocketFrame with the ELBOW AHEAD of the
   * hand (toward the target) and the elbow bent; the elbow then extends to release. Positions are
   * piecewise-linear between key poses, chosen so the closest-to-chest point is the pocket key pose.
   */
  pocketArm?: boolean;
  /**
   * Side view only, opt-in: the hip line looks wide before plant (hips closed, hip line along the
   * target line) and narrows as the hips open (fastest change at plant + 0.03 s), like a side-on
   * backhand. Default false keeps the near edge-on 0.03 width.
   */
  sideHipTurn?: boolean;
  /** Gaussian position noise SD in square units. */
  noiseSd?: number;
  seed?: number;
}

export interface SyntheticTruth {
  plantFrame: number;
  releaseFrame: number;
  /** Frame where the throwing wrist is furthest behind the hip midpoint (full reach-back). */
  reachBackFrame: number;
  /** Per frame: throwing-elbow interior angle, plant-knee angle, torso lean (+ toward target). */
  elbowDeg: number[];
  plantKneeDeg: number[];
  torsoLeanDeg: number[];
  /** Per frame apparent hip / shoulder width (square units). */
  hipWidth: number[];
  shoulderWidth: number[];
  /**
   * Per frame, in the image plane: angle at the throwing shoulder between the other (lead)
   * shoulder and the throwing elbow, and between the throwing-side hip and the throwing elbow.
   */
  shoulderArmDeg: number[];
  armTorsoDeg: number[];
  /** Anatomical sides the generator used for the plant leg and throwing arm. */
  plantSide: "left" | "right";
  armSide: "left" | "right";
  /** Per frame: throwing wrist distance behind the hip midpoint (square units, + = behind). */
  wristBehind: number[];
  /** Frame of the power-pocket key pose (pocketArm only), else null. */
  powerPocketFrame: number | null;
  /** Plant heel → toe length (square units) when plantFootAngleDeg was given, else null. */
  footLength: number | null;
  /** Per frame plant-foot angle drawn (deg), when plantFootAngleDeg was given. */
  plantFootDeg: number[];
}

/** Rear-view image side (+1 right, −1 left) the plant toe points to when perpendicular — the generator's own table. */
const REAR_TOE_SIDE: Record<ThrowStyle, Record<Handedness, 1 | -1>> = {
  backhand: { right: -1, left: 1 },
  forehand: { right: 1, left: -1 },
};
/** Rear/front views: how much the along-target part of the foot is squashed in the picture. */
export const SYNTH_FOOT_DEPTH_SQUASH = 0.3;

export interface SyntheticClip {
  frames: PoseFrame[];
  setup: ThrowSetup;
  fps: number;
  aspect: number;
  truth: SyntheticTruth;
}

// Independent table (anatomy): backhand plants the throwing-side foot; forehand the opposite.
const TABLE: Record<ThrowStyle, Record<Handedness, { arm: "left" | "right"; plant: "left" | "right" }>> = {
  backhand: { right: { arm: "right", plant: "right" }, left: { arm: "left", plant: "left" } },
  forehand: { right: { arm: "right", plant: "left" }, left: { arm: "left", plant: "right" } },
};

const IDX = {
  left: { shoulder: 11, elbow: 13, wrist: 15, pinky: 17, index: 19, thumb: 21, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31, eyeInner: 1, eye: 2, eyeOuter: 3, ear: 7, mouth: 9 },
  right: { shoulder: 12, elbow: 14, wrist: 16, pinky: 18, index: 20, thumb: 22, hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32, eyeInner: 4, eye: 5, eyeOuter: 6, ear: 8, mouth: 10 },
} as const;

const sig = (u: number) => 1 / (1 + Math.exp(-u));
const rad = (d: number) => (d * Math.PI) / 180;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Piecewise path: still at p0 until t0, linear to p1 over [t0, t1], still after. Lift arc in Y. */
function step(t: number, t0: number, t1: number, p0: number, p1: number): { x: number; lift: number } {
  if (t <= t0) return { x: p0, lift: 0 };
  if (t >= t1) return { x: p1, lift: 0 };
  const u = (t - t0) / (t1 - t0);
  return { x: p0 + (p1 - p0) * u, lift: 0.04 * Math.sin(Math.PI * u) };
}

type P = { X: number; Y: number };

/** Two-link IK: places the middle joint between a and c with link lengths l1, l2, bending toward +bendX. */
function twoLink(a: P, c: P, l1: number, l2: number, bendSign: number): { mid: P; angleDeg: number } {
  let d = Math.hypot(c.X - a.X, c.Y - a.Y);
  d = Math.min(d, l1 + l2 - 1e-6);
  const base = Math.atan2(c.Y - a.Y, c.X - a.X);
  const alpha = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  const c1 = { X: a.X + l1 * Math.cos(base + alpha), Y: a.Y + l1 * Math.sin(base + alpha) };
  const c2 = { X: a.X + l1 * Math.cos(base - alpha), Y: a.Y + l1 * Math.sin(base - alpha) };
  const mid = (c1.X - c2.X) * bendSign >= 0 ? c1 : c2;
  const angleDeg = (Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2)))) * 180) / Math.PI;
  return { mid, angleDeg };
}

/** Interior angle a–b–c at b, degrees (square units). */
function angleAt(a: P, b: P, c: P): number {
  const v1 = { X: a.X - b.X, Y: a.Y - b.Y }, v2 = { X: c.X - b.X, Y: c.Y - b.Y };
  const cos = (v1.X * v2.X + v1.Y * v2.Y) / (Math.hypot(v1.X, v1.Y) * Math.hypot(v2.X, v2.Y));
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

/** pocketArm: the power pocket comes this fraction of the way from leaving full reach-back to release. */
export const POCKET_FRACTION = 0.6;
/** pocketArm: wrist and elbow at the power pocket, relative to the chest (square units, X toward the target, Y down). */
export const POCKET_KEY = { wrist: { X: 0, Y: 0.07 }, elbow: { X: 0.1, Y: 0.1 } } as const;

/** The original windmill arm's wrist and elbow relative to the chest at time t (pocketArm start pose). */
function windmillArm(t: number, o: { peakT: number; hold: number; P: number; R: number; Lu: number; Lf: number; shW: number }): { w: P; e: P } {
  const theta = 90 + 80 * sig((t - (o.R - 0.03)) / 0.025);
  const fromPeak = t < o.peakT ? t - o.peakT : t > o.peakT + o.hold ? t - o.peakT - o.hold : 0;
  const back = 160 + 20 * Math.exp(-((fromPeak / 0.035) ** 2));
  const psi = back * (sig((t - (o.P - 0.25)) / 0.06) - sig((t - o.R) / 0.03));
  const d = Math.sqrt(o.Lu * o.Lu + o.Lf * o.Lf - 2 * o.Lu * o.Lf * Math.cos(rad(theta)));
  const beta = Math.acos(Math.min(1, (o.Lu * o.Lu + d * d - o.Lf * o.Lf) / (2 * o.Lu * d)));
  const sx = o.shW / 2;
  return {
    w: { X: sx + d * Math.cos(rad(psi)), Y: d * Math.sin(rad(psi)) },
    e: { X: sx + o.Lu * Math.cos(rad(psi) + beta), Y: o.Lu * Math.sin(rad(psi) + beta) },
  };
}

/** Piecewise-linear interpolation between key poses (held after the last one). */
function interpKeys(keys: Array<{ t: number; w: P; e: P }>, t: number): { w: P; e: P } {
  const last = keys[keys.length - 1]!;
  for (let k = 0; k < keys.length - 1; k++) {
    const a = keys[k]!, b = keys[k + 1]!;
    if (t <= b.t) {
      const u = b.t > a.t ? Math.max(0, (t - a.t) / (b.t - a.t)) : 1;
      const lerp = (p: P, q: P): P => ({ X: p.X + (q.X - p.X) * u, Y: p.Y + (q.Y - p.Y) * u });
      return { w: lerp(a.w, b.w), e: lerp(a.e, b.e) };
    }
  }
  return { w: last.w, e: last.e };
}

export const SYNTH_DEFAULTS = { plantS: 0.9, releaseS: 1.05, durationS: 1.5 } as const;

/** Full reach-back (wrist furthest behind the hips) comes this long after plant (s). */
export const REACH_PEAK_AFTER_PLANT_S = 0.03;

export function makeSyntheticThrow(opts: SyntheticOptions = {}): SyntheticClip {
  const style = opts.style ?? "backhand";
  const handedness = opts.handedness ?? "right";
  const view = opts.view ?? "side";
  const targetDirection = opts.targetDirection ?? "image-right";
  const fps = opts.fps ?? 120;
  const aspect = opts.aspect ?? 16 / 9;
  const durationS = opts.durationS ?? SYNTH_DEFAULTS.durationS;
  const P = opts.plantS ?? SYNTH_DEFAULTS.plantS;
  // A held reach-back (reachBackHoldS) delays everything after the peak: the torso lean and, by default, release.
  const R = opts.releaseS ?? SYNTH_DEFAULTS.releaseS + Math.max(0, opts.reachBackHoldS ?? 0);
  const sides = TABLE[style][handedness];
  const trailSide = sides.plant === "left" ? "right" : "left";
  const offSide = sides.arm === "left" ? "right" : "left";
  const rnd = mulberry32(opts.seed ?? 1);
  const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) * Math.cos(2 * Math.PI * rnd());
  const noise = opts.noiseSd ?? 0;
  const W = 1.5; // mirror width for image-left clips
  const fwd = 1; // geometry built facing +X; mirrored at the end for image-left
  const ground = 0.92;

  const n = Math.round(durationS * fps) + 1;
  const frames: PoseFrame[] = [];
  const truth: SyntheticTruth = {
    plantFrame: Math.round(P * fps),
    releaseFrame: Math.round(R * fps),
    reachBackFrame: 0,
    elbowDeg: [], plantKneeDeg: [], torsoLeanDeg: [], hipWidth: [], shoulderWidth: [], shoulderArmDeg: [], armTorsoDeg: [],
    plantSide: sides.plant, armSide: sides.arm,
    wristBehind: [], footLength: null, plantFootDeg: [], powerPocketFrame: null,
  };
  const hold = Math.max(0, opts.reachBackHoldS ?? 0);
  const peakT = P + REACH_PEAK_AFTER_PLANT_S;
  // pocketArm key times: leave full reach-back at pullT, mid-scoop, power pocket, release.
  const pullT = peakT + hold;
  const pocketT = pullT + POCKET_FRACTION * (R - pullT);
  const midT = pullT + 0.5 * (pocketT - pullT);
  if (opts.pocketArm) truth.powerPocketFrame = Math.round(pocketT * fps);

  let bestBehind = -Infinity;
  for (let i = 0; i < n; i++) {
    const t = i / fps;
    const pts = new Map<number, P>();
    // Pelvis
    const vx = 0.6;
    const pelvisX = t < P ? 0.3 + vx * t : 0.3 + vx * P + 0.048 * (1 - Math.exp(-(t - P) / 0.08));
    const hipY = 0.55 + 0.01 * Math.sin(2 * Math.PI * 3 * t);
    // Feet
    const pl = (() => {
      if (t < 0.4) return step(t, 0.1, 0.35, 0.25, 0.55);
      return step(t, P - 0.25, P, 0.55, 0.3 + vx * P + 0.2);
    })();
    const tr = (() => {
      if (t < P) return step(t, 0.35, P - 0.25, 0.4, 0.6);
      return step(t, P + 0.1, P + 0.4, 0.6, 0.85);
    })();
    const plantAnkle = { X: pl.x, Y: ground - pl.lift }, trailAnkle = { X: tr.x, Y: ground - tr.lift };

    // Rotation (apparent widths)
    let hipW: number, shW: number;
    if (view === "rear" || view === "front-oblique") {
      hipW = 0.16 * Math.sin(rad(90 * sig((t - (P + 0.03)) / 0.04)));
      shW = 0.2 * Math.sin(rad(90 * sig((t - (P + 0.08)) / 0.04)));
    } else {
      hipW = opts.sideHipTurn && view === "side" ? 0.03 + 0.12 * (1 - sig((t - (P + 0.03)) / 0.04)) : 0.03;
      shW = opts.sideShoulderWidth ?? 0.03;
    }
    truth.hipWidth.push(hipW);
    truth.shoulderWidth.push(shW);
    // Offsets are by ROLE (plant/trail, throwing/off) so left- and right-handed clips are exact
    // anatomical mirrors: the same motion, carried by the opposite-side landmarks.
    const plantHip = { X: pelvisX + hipW / 2, Y: hipY };
    const trailHip = { X: pelvisX - hipW / 2, Y: hipY };

    // Legs
    const L = 0.23;
    const plantLeg = twoLink(plantHip, plantAnkle, L, L, fwd);
    const trailLeg = twoLink(trailHip, trailAnkle, L, L, fwd);
    truth.plantKneeDeg.push(plantLeg.angleDeg);

    // Torso
    const lean = -8 + 28 * sig((t - (P + 0.08 + hold)) / 0.04);
    truth.torsoLeanDeg.push(lean);
    const up = { X: Math.sin(rad(lean)) * fwd, Y: -Math.cos(rad(lean)) };
    const shMid = { X: pelvisX + 0.24 * up.X, Y: hipY + 0.24 * up.Y };
    const nose = { X: shMid.X + 0.1 * up.X + 0.02 * fwd, Y: shMid.Y + 0.1 * up.Y };
    const armShoulder = { X: shMid.X + shW / 2, Y: shMid.Y };
    const offShoulder = { X: shMid.X - shW / 2, Y: shMid.Y };

    // Throwing arm: interior elbow angle theta, arm-line direction psi (0 = forward, 90 = down)
    const Lu = 0.15, Lf = 0.15;
    const theta = 90 + 80 * sig((t - (R - 0.03)) / 0.025);
    truth.elbowDeg.push(theta);
    // The arm swings back from P − 0.25 s and reaches FULL reach-back just after plant
    // (REACH_PEAK_AFTER_PLANT_S), before the pull through; it then swings forward to release.
    // With reachBackHoldS the peak is a plateau of that length starting at the usual peak time.
    const fromPeak = t < peakT ? t - peakT : t > peakT + hold ? t - peakT - hold : 0;
    const back = 160 + 20 * Math.exp(-((fromPeak / 0.035) ** 2));
    const psi = back * (sig((t - (P - 0.25)) / 0.06) - sig((t - R) / 0.03));
    const d = Math.sqrt(Lu * Lu + Lf * Lf - 2 * Lu * Lf * Math.cos(rad(theta)));
    let wrist = { X: armShoulder.X + d * Math.cos(rad(psi)) * fwd, Y: armShoulder.Y + d * Math.sin(rad(psi)) };
    const beta = Math.acos(Math.min(1, (Lu * Lu + d * d - Lf * Lf) / (2 * Lu * d)));
    const lag = opts.elbowLagDeg?.(i, t) ?? 0;
    let elbow = { X: armShoulder.X + Lu * Math.cos(rad(psi + lag) + beta) * fwd, Y: armShoulder.Y + Lu * Math.sin(rad(psi + lag) + beta) };
    if (opts.pocketArm && t > pullT) {
      // Key poses relative to the chest (shoulder midpoint), X toward the target, Y down.
      const start = windmillArm(pullT, { peakT, hold, P, R, Lu, Lf, shW });
      const rel = interpKeys(
        [
          { t: pullT, w: start.w, e: start.e },
          { t: midT, w: { X: -0.1, Y: 0.12 }, e: { X: 0.0, Y: 0.12 } },
          { t: pocketT, w: POCKET_KEY.wrist, e: POCKET_KEY.elbow },
          { t: R, w: { X: 0.29, Y: 0.1 }, e: { X: 0.15, Y: 0.08 } },
        ],
        t,
      );
      wrist = { X: shMid.X + rel.w.X * fwd, Y: shMid.Y + rel.w.Y };
      elbow = { X: shMid.X + rel.e.X * fwd, Y: shMid.Y + rel.e.Y };
      truth.elbowDeg[i] = angleAt(armShoulder, elbow, wrist);
    }
    if (lag) truth.elbowDeg[i] = angleAt(armShoulder, elbow, wrist); // the lagged elbow changes the elbow angle too
    const behind = -(wrist.X - pelvisX) * fwd;
    truth.wristBehind.push(behind);
    if (behind > bestBehind) { bestBehind = behind; truth.reachBackFrame = i; }
    const fa = { X: (wrist.X - elbow.X) / Lf, Y: (wrist.Y - elbow.Y) / Lf };

    // Off arm: hangs and swings a little after plant
    const psiOff = 70 + 40 * sig((t - (P + 0.1)) / 0.05);
    const offWrist = { X: offShoulder.X + 0.25 * Math.cos(rad(psiOff)) * fwd, Y: offShoulder.Y + 0.25 * Math.sin(rad(psiOff)) };
    const offElbow = { X: (offShoulder.X + offWrist.X) / 2 + 0.02 * fwd, Y: (offShoulder.Y + offWrist.Y) / 2 };

    // The throwing-side hip is the plant hip for backhand, the trail hip for forehand.
    const armHip = sides.arm === sides.plant ? plantHip : trailHip;
    truth.shoulderArmDeg.push(angleAt(offShoulder, armShoulder, elbow));
    truth.armTorsoDeg.push(angleAt(armHip, armShoulder, elbow));

    const set = (idx: number, p: P) => pts.set(idx, p);
    const A = IDX[sides.arm], O = IDX[offSide], PL = IDX[sides.plant], TR = IDX[trailSide];
    set(LM.nose, nose);
    for (const s of [IDX.left, IDX.right]) {
      for (const k of [s.eyeInner, s.eye, s.eyeOuter]) set(k, { X: nose.X - 0.01 * fwd, Y: nose.Y - 0.015 });
      set(s.ear, { X: nose.X - 0.04 * fwd, Y: nose.Y - 0.01 });
      set(s.mouth, { X: nose.X - 0.005 * fwd, Y: nose.Y + 0.02 });
    }
    set(A.shoulder, armShoulder); set(A.elbow, elbow); set(A.wrist, wrist);
    for (const k of [A.pinky, A.index, A.thumb]) set(k, { X: wrist.X + 0.03 * fa.X, Y: wrist.Y + 0.03 * fa.Y });
    set(O.shoulder, offShoulder); set(O.elbow, offElbow); set(O.wrist, offWrist);
    for (const k of [O.pinky, O.index, O.thumb]) set(k, { X: offWrist.X, Y: offWrist.Y + 0.03 });
    set(PL.hip, plantHip); set(PL.knee, plantLeg.mid); set(PL.ankle, plantAnkle);
    set(PL.heel, { X: plantAnkle.X - 0.02 * fwd, Y: plantAnkle.Y + 0.02 }); set(PL.toe, { X: plantAnkle.X + 0.05 * fwd, Y: plantAnkle.Y + 0.03 });
    set(TR.hip, trailHip); set(TR.knee, trailLeg.mid); set(TR.ankle, trailAnkle);
    set(TR.heel, { X: trailAnkle.X - 0.02 * fwd, Y: trailAnkle.Y + 0.02 }); set(TR.toe, { X: trailAnkle.X + 0.05 * fwd, Y: trailAnkle.Y + 0.03 });

    const dropped = opts.dropFrame?.(i) ?? false;
    let landmarks: Landmark[] | null = null;
    if (!dropped) {
      landmarks = [];
      for (let k = 0; k < 33; k++) {
        const p = pts.get(k) as P;
        let X = p.X + (noise ? noise * gauss() : 0);
        const Y = p.Y + (noise ? noise * gauss() : 0);
        if (targetDirection === "image-left") X = W - X;
        landmarks.push({ x: X / aspect, y: Y, z: 0, visibility: opts.visibility ? opts.visibility(i, k, t) : 0.95, presence: 0.99 });
      }
    }
    frames.push({ frameIndex: i, timeMs: (i * 1000) / fps, landmarks });
  }

  if (opts.plantFootAngleDeg !== undefined) drawPlantFoot(frames, truth, opts.plantFootAngleDeg, { style, handedness, view, targetDirection, aspect, fps, plant: IDX[sides.plant] });

  return { frames, setup: { style, handedness, view, targetDirection }, fps, aspect, truth };
}

/** Post-pass: redraw the plant heel and toe (final image coordinates) at a known ground angle. */
function drawPlantFoot(
  frames: PoseFrame[],
  truth: SyntheticTruth,
  angle: number | ((tS: number) => number),
  o: { style: ThrowStyle; handedness: Handedness; view: CameraView; targetDirection: TargetDirection; aspect: number; fps: number; plant: { ankle: number; heel: number; toe: number } },
): void {
  // The generator's own body-height proxy: median nose → ankle-midpoint distance (square units).
  const spans: number[] = [];
  for (const f of frames) {
    const l = f.landmarks;
    if (!l) continue;
    const n = l[LM.nose]!, la = l[LM.leftAnkle]!, ra = l[LM.rightAnkle]!;
    if (n.visibility < 0.5 || la.visibility < 0.5 || ra.visibility < 0.5) continue;
    spans.push(Math.hypot((n.x - (la.x + ra.x) / 2) * o.aspect, n.y - (la.y + ra.y) / 2));
  }
  spans.sort((a, b) => a - b);
  const m = Math.floor(spans.length / 2);
  const proxy = spans.length === 0 ? 0.7 : spans.length % 2 ? spans[m]! : (spans[m - 1]! + spans[m]!) / 2;
  const F = 0.15 * proxy;
  truth.footLength = F;
  const front = o.targetDirection === "toward-camera" || (o.view === "front-oblique" && o.targetDirection !== "away-from-camera");
  frames.forEach((f, i) => {
    const th = typeof angle === "number" ? angle : angle(i / o.fps);
    truth.plantFootDeg.push(th);
    const l = f.landmarks;
    if (!l) return;
    const ank = l[o.plant.ankle]!;
    const along = F * Math.cos(rad(th)), side = F * Math.sin(rad(th));
    let vX: number, vY: number;
    if (o.view === "rear" || o.view === "front-oblique") {
      const up = front ? -1 : 1;
      vX = up * REAR_TOE_SIDE[o.style][o.handedness] * side;
      vY = -up * SYNTH_FOOT_DEPTH_SQUASH * along;
    } else {
      vX = (o.targetDirection === "image-left" ? -1 : 1) * along;
      vY = -0.15 * side; // the sideways part points into the picture: squashed, and ignored by the side-view method
    }
    const hX = ank.x * o.aspect - 0.3 * vX, hY = ank.y + 0.02 - 0.3 * vY;
    l[o.plant.heel] = { ...l[o.plant.heel]!, x: hX / o.aspect, y: hY };
    l[o.plant.toe] = { ...l[o.plant.toe]!, x: (hX + vX) / o.aspect, y: hY + vY };
  });
}
