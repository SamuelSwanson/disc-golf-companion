/**
 * TEST UTILITY — a person standing still, seen by a camera from a chosen angle, for the view guess.
 *
 * A small 3D stick figure is turned about its vertical axis and projected straight onto the
 * picture (no perspective). Camera coordinates: x right, y down, z away from the camera, like
 * MediaPipe's raw output. Angles:
 * - bodyDeg: where the chest points. 0 = at the camera, 90 = toward image-right, 180 = away.
 * - headDeg: where the face points, the same way. The face is "seen" when it points at the camera.
 * Facing the camera, the person's LEFT side is on the image RIGHT.
 */
import { LM, type Landmark, type LandmarkName } from "../../pose/types";

export interface StanceOptions {
  bodyDeg: number;
  headDeg: number;
  aspect?: number;
  /** Visibility of the nose, eyes and mouth; by default from how much the face points at the camera. */
  faceVisibility?: number;
  /** The pose model labels the whole body the wrong way round. */
  swapLabels?: boolean;
  /** Write the model's depth (z); false leaves z at 0, as some models do. Default true. */
  depth?: boolean;
  /** Position noise SD (fraction of picture height). */
  noiseSd?: number;
  seed?: number;
}

const PAIRS: [number, number][] = [
  [1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22],
  [23, 24], [25, 26], [27, 28], [29, 30], [31, 32],
];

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

/** Body points in metres: [left/right offset (+ = the person's left), height above the ground, forward of the body]. */
const BODY: Partial<Record<LandmarkName, [number, number, number]>> = {
  leftShoulder: [0.165, 1.42, 0], rightShoulder: [-0.165, 1.42, 0],
  leftElbow: [0.19, 1.12, 0], rightElbow: [-0.19, 1.12, 0],
  leftWrist: [0.2, 0.85, 0.03], rightWrist: [-0.2, 0.85, 0.03],
  leftPinky: [0.2, 0.8, 0.03], rightPinky: [-0.2, 0.8, 0.03],
  leftIndex: [0.2, 0.79, 0.04], rightIndex: [-0.2, 0.79, 0.04],
  leftThumb: [0.19, 0.81, 0.05], rightThumb: [-0.19, 0.81, 0.05],
  leftHip: [0.1, 0.95, 0], rightHip: [-0.1, 0.95, 0],
  leftKnee: [0.12, 0.5, 0.02], rightKnee: [-0.12, 0.5, 0.02],
  leftAnkle: [0.15, 0.08, 0], rightAnkle: [-0.15, 0.08, 0],
  leftHeel: [0.15, 0.03, -0.05], rightHeel: [-0.15, 0.03, -0.05],
  leftFootIndex: [0.16, 0.01, 0.15], rightFootIndex: [-0.16, 0.01, 0.15],
};
/** Head points, turned with the head (same layout). */
const HEAD: Partial<Record<LandmarkName, [number, number, number]>> = {
  nose: [0, 1.6, 0.1],
  leftEyeInner: [0.015, 1.63, 0.085], leftEye: [0.03, 1.63, 0.08], leftEyeOuter: [0.045, 1.63, 0.07],
  rightEyeInner: [-0.015, 1.63, 0.085], rightEye: [-0.03, 1.63, 0.08], rightEyeOuter: [-0.045, 1.63, 0.07],
  leftEar: [0.075, 1.6, 0], rightEar: [-0.075, 1.6, 0],
  mouthLeft: [0.025, 1.55, 0.085], mouthRight: [-0.025, 1.55, 0.085],
};
const FACE = new Set<number>([LM.nose, LM.leftEyeInner, LM.leftEye, LM.leftEyeOuter, LM.rightEyeInner, LM.rightEye, LM.rightEyeOuter, LM.mouthLeft, LM.mouthRight]);

/** One standing frame (33 landmarks). Index i varies the noise from frame to frame. */
export function makeStance(o: StanceOptions, i = 0): Landmark[] {
  const aspect = o.aspect ?? 16 / 9;
  const rnd = mulberry32((o.seed ?? 1) * 1000 + i);
  const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) * Math.cos(2 * Math.PI * rnd());
  const noise = o.noiseSd ?? 0;
  const scale = 0.35; // picture heights per metre: a 1.75 m person fills ≈ 60% of the height
  const rad = (d: number) => (d * Math.PI) / 180;
  /** Camera coordinates of a point given in a frame turned to `deg`. */
  const place = ([side, up, fwd]: [number, number, number], deg: number) => {
    const a = rad(deg);
    // Forward = (sin a, −cos a) in (x, z); the person's left = (cos a, sin a).
    return { X: side * Math.cos(a) + fwd * Math.sin(a), Y: -up, Z: side * Math.sin(a) - fwd * Math.cos(a) };
  };
  const faceToCamera = Math.cos(rad(o.headDeg)); // −1 … 1: 1 = face at the camera
  const faceVis = o.faceVisibility ?? (faceToCamera > 0.3 ? 0.95 : faceToCamera < -0.3 ? 0.2 : 0.85);
  const out: Landmark[] = new Array(33);
  for (const [name, idx] of Object.entries(LM) as [LandmarkName, number][]) {
    const head = HEAD[name];
    const p = head ? place(head, o.headDeg) : place(BODY[name]!, o.bodyDeg);
    const X = 0.5 * aspect + p.X * scale + noise * gauss();
    const Y = 0.95 + p.Y * scale + noise * gauss();
    const vis = FACE.has(idx) ? faceVis : 0.95;
    out[idx] = { x: X / aspect, y: Y, z: o.depth === false ? 0 : (p.Z * scale) / aspect, visibility: vis, presence: 0.99 };
  }
  if (o.swapLabels) for (const [a, b] of PAIRS) [out[a], out[b]] = [out[b]!, out[a]!];
  return out;
}

/** About a second of standing frames at 30 fps. */
export function makeStanceFrames(o: StanceOptions, n = 30): Landmark[][] {
  return Array.from({ length: n }, (_, i) => makeStance(o, i));
}
