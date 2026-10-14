/** Hand-built poses for live-coach tests. Raw image coordinates, aspect 1 unless stated. */
import { LM, type Landmark, type LandmarkName } from "../../pose/types";
import type { LiveContext } from "../types";

export type PosePatch = Partial<Record<LandmarkName, { x: number; y: number; visibility?: number }>>;

/** Standing figure facing the camera, centred, body-height proxy ≈ 0.68. Subject's LEFT is image-right. */
export const STANDING: Record<LandmarkName, { x: number; y: number }> = {
  nose: { x: 0.5, y: 0.2 },
  leftEyeInner: { x: 0.51, y: 0.19 }, leftEye: { x: 0.515, y: 0.19 }, leftEyeOuter: { x: 0.52, y: 0.19 },
  rightEyeInner: { x: 0.49, y: 0.19 }, rightEye: { x: 0.485, y: 0.19 }, rightEyeOuter: { x: 0.48, y: 0.19 },
  leftEar: { x: 0.53, y: 0.2 }, rightEar: { x: 0.47, y: 0.2 },
  mouthLeft: { x: 0.51, y: 0.22 }, mouthRight: { x: 0.49, y: 0.22 },
  leftShoulder: { x: 0.56, y: 0.3 }, rightShoulder: { x: 0.44, y: 0.3 },
  leftElbow: { x: 0.58, y: 0.42 }, rightElbow: { x: 0.42, y: 0.42 },
  leftWrist: { x: 0.58, y: 0.52 }, rightWrist: { x: 0.42, y: 0.52 },
  leftPinky: { x: 0.585, y: 0.54 }, rightPinky: { x: 0.415, y: 0.54 },
  leftIndex: { x: 0.58, y: 0.545 }, rightIndex: { x: 0.42, y: 0.545 },
  leftThumb: { x: 0.575, y: 0.535 }, rightThumb: { x: 0.425, y: 0.535 },
  leftHip: { x: 0.54, y: 0.55 }, rightHip: { x: 0.46, y: 0.55 },
  leftKnee: { x: 0.54, y: 0.72 }, rightKnee: { x: 0.46, y: 0.72 },
  leftAnkle: { x: 0.54, y: 0.88 }, rightAnkle: { x: 0.46, y: 0.88 },
  leftHeel: { x: 0.54, y: 0.9 }, rightHeel: { x: 0.46, y: 0.9 },
  leftFootIndex: { x: 0.545, y: 0.92 }, rightFootIndex: { x: 0.455, y: 0.92 },
};

export function makePose(patch: PosePatch = {}, visibility = 0.95): Landmark[] {
  const out: Landmark[] = new Array(33);
  for (const [name, idx] of Object.entries(LM) as [LandmarkName, number][]) {
    const p = patch[name] ?? STANDING[name];
    const vis = patch[name]?.visibility ?? visibility;
    out[idx] = { x: p.x, y: p.y, z: 0, visibility: vis, presence: vis };
  }
  return out;
}

/** Moves every point: scale about (0.5, 0.5) then shift. */
export function transformPose(l: Landmark[], scale: number, dx = 0, dy = 0): Landmark[] {
  return l.map((p) => ({ ...p, x: 0.5 + (p.x - 0.5) * scale + dx, y: 0.5 + (p.y - 0.5) * scale + dy }));
}

const PAIRS: [number, number][] = [
  [1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22],
  [23, 24], [25, 26], [27, 28], [29, 30], [31, 32],
];

/**
 * Mirror image (x → 1 − x) with left/right labels swapped: what a camera sees of the
 * opposite-handed thrower doing the same movement. Measurements must not change.
 */
export function mirrorPose(l: Landmark[]): Landmark[] {
  const out = l.map((p) => ({ ...p, x: 1 - p.x }));
  for (const [a, b] of PAIRS) [out[a], out[b]] = [out[b]!, out[a]!];
  return out;
}

export function ctx(over: Partial<LiveContext> = {}): LiveContext {
  return { style: "backhand", handedness: "right", view: "side", framing: "full-body", aspect: 1, targetDir: -1, bodyHeight: null, maxShoulderWidth: null, ...over };
}

/** Side-on squat pose with the given knee angle (deg) and trunk lean from vertical (deg). */
export function squatPose(knee: number, lean = 10): Landmark[] {
  const r = (d: number) => (d * Math.PI) / 180;
  const a = r((180 - knee) / 2);
  const A = { x: 0.5, y: 0.88 };
  const K = { x: A.x + 0.16 * Math.sin(a), y: A.y - 0.16 * Math.cos(a) };
  const H = { x: K.x - 0.17 * Math.sin(a), y: K.y - 0.17 * Math.cos(a) };
  const S = { x: H.x + 0.25 * Math.sin(r(lean)), y: H.y - 0.25 * Math.cos(r(lean)) };
  const N = { x: S.x + 0.02, y: S.y - 0.1 };
  return makePose({
    nose: N,
    leftShoulder: S, rightShoulder: { x: S.x + 0.01, y: S.y },
    leftHip: H, rightHip: { x: H.x + 0.01, y: H.y },
    leftKnee: K, rightKnee: { x: K.x + 0.01, y: K.y },
    leftAnkle: A, rightAnkle: { x: A.x + 0.01, y: A.y },
  });
}

/**
 * RHBH side view (target image-left, targetDir −1, body height 0.68), chest to the camera.
 * `hf` = where the throwing hand is along the target line in body-heights (hand-forward signal):
 * about −0.45 at reach-back, 0 by the chest (pocket), + toward the target.
 * `elbow` "ahead" keeps the elbow in front of the chest line, "behind" lets it collapse.
 */
export function armPose(hf: number, elbow: "ahead" | "behind" = "ahead"): Landmark[] {
  const midX = 0.525;
  const wx = midX - hf * 0.68;
  return makePose({
    rightShoulder: { x: 0.45, y: 0.3 },
    leftShoulder: { x: 0.6, y: 0.3 },
    rightHip: { x: 0.47, y: 0.55 },
    leftHip: { x: 0.57, y: 0.55 },
    rightElbow: elbow === "ahead" ? { x: 0.31, y: 0.33 } : { x: 0.5, y: 0.43 },
    rightWrist: { x: wx, y: 0.36 },
  });
}

/**
 * Rear view, RHBH. The plant (right) foot slides from x 0.46 to 0.30 until `plantS`, then stays.
 * Hips look edge-on (narrow) until `hipS`, then the hip line widens over 0.25 s.
 */
export function plantAndTurn(opts: { plantS: number; hipS: number | null; fps?: number; durS?: number }): { t: number; landmarks: Landmark[] }[] {
  const fps = opts.fps ?? 30, dur = opts.durS ?? 2.4;
  const frames: { t: number; landmarks: Landmark[] }[] = [];
  for (let i = 0; i * (1 / fps) <= dur; i++) {
    const t = i / fps;
    const k = Math.min(1, Math.max(0, (t - (opts.plantS - 0.3)) / 0.3));
    const fx = 0.46 - 0.16 * k;
    const h = opts.hipS === null ? 0 : Math.min(1, Math.max(0, (t - opts.hipS) / 0.25));
    const half = 0.01 + 0.06 * h;
    frames.push({
      t: t * 1000,
      landmarks: makePose({
        rightAnkle: { x: fx, y: 0.88 },
        rightHeel: { x: fx, y: 0.9 },
        rightFootIndex: { x: fx - 0.08, y: 0.9 },
        leftHip: { x: 0.5 + half, y: 0.55 },
        rightHip: { x: 0.5 - half, y: 0.55 },
      }),
    });
  }
  return frames;
}
