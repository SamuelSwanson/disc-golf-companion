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
  targetDirection?: Extract<TargetDirection, "image-left" | "image-right">;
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
  /** Gaussian position noise SD in square units. */
  noiseSd?: number;
  seed?: number;
}

export interface SyntheticTruth {
  plantFrame: number;
  releaseFrame: number;
  /** Per frame: throwing-elbow interior angle, plant-knee angle, torso lean (+ toward target). */
  elbowDeg: number[];
  plantKneeDeg: number[];
  torsoLeanDeg: number[];
  /** Per frame apparent hip / shoulder width (square units). */
  hipWidth: number[];
  shoulderWidth: number[];
  /** Anatomical sides the generator used for the plant leg and throwing arm. */
  plantSide: "left" | "right";
  armSide: "left" | "right";
}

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

export const SYNTH_DEFAULTS = { plantS: 0.9, releaseS: 1.05, durationS: 1.5 } as const;

export function makeSyntheticThrow(opts: SyntheticOptions = {}): SyntheticClip {
  const style = opts.style ?? "backhand";
  const handedness = opts.handedness ?? "right";
  const view = opts.view ?? "side";
  const targetDirection = opts.targetDirection ?? "image-right";
  const fps = opts.fps ?? 120;
  const aspect = opts.aspect ?? 16 / 9;
  const durationS = opts.durationS ?? SYNTH_DEFAULTS.durationS;
  const P = opts.plantS ?? SYNTH_DEFAULTS.plantS;
  const R = opts.releaseS ?? SYNTH_DEFAULTS.releaseS;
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
    elbowDeg: [], plantKneeDeg: [], torsoLeanDeg: [], hipWidth: [], shoulderWidth: [],
    plantSide: sides.plant, armSide: sides.arm,
  };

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
      hipW = 0.03; shW = 0.03;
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
    const lean = -8 + 28 * sig((t - (P + 0.08)) / 0.04);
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
    const psi = 180 * sig((t - (P - 0.25)) / 0.06) - 180 * sig((t - R) / 0.03);
    const d = Math.sqrt(Lu * Lu + Lf * Lf - 2 * Lu * Lf * Math.cos(rad(theta)));
    const wrist = { X: armShoulder.X + d * Math.cos(rad(psi)) * fwd, Y: armShoulder.Y + d * Math.sin(rad(psi)) };
    const beta = Math.acos(Math.min(1, (Lu * Lu + d * d - Lf * Lf) / (2 * Lu * d)));
    const elbow = { X: armShoulder.X + Lu * Math.cos(rad(psi) + beta) * fwd, Y: armShoulder.Y + Lu * Math.sin(rad(psi) + beta) };
    const fa = { X: (wrist.X - elbow.X) / Lf, Y: (wrist.Y - elbow.Y) / Lf };

    // Off arm: hangs and swings a little after plant
    const psiOff = 70 + 40 * sig((t - (P + 0.1)) / 0.05);
    const offWrist = { X: offShoulder.X + 0.25 * Math.cos(rad(psiOff)) * fwd, Y: offShoulder.Y + 0.25 * Math.sin(rad(psiOff)) };
    const offElbow = { X: (offShoulder.X + offWrist.X) / 2 + 0.02 * fwd, Y: (offShoulder.Y + offWrist.Y) / 2 };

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

  return { frames, setup: { style, handedness, view, targetDirection }, fps, aspect, truth };
}
