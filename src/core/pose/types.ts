/**
 * Shared pose types. These are a CONTRACT used by several modules — change with care.
 *
 * Coordinates are MediaPipe "normalized image" coordinates: x and y in [0, 1] relative to
 * the video frame width/height (y grows downward). Left/right refer to the SUBJECT's
 * anatomical side as reported by the model (to be verified with labelled clips).
 */

export type ThrowStyle = "backhand" | "forehand";
export type Handedness = "right" | "left";
export type CameraView = "side" | "rear" | "front-oblique" | "other";

/** Which way the thrower faces / the target lies in the image, needed to define "forward". */
export type TargetDirection = "image-left" | "image-right" | "away-from-camera" | "toward-camera";

export interface ThrowSetup {
  style: ThrowStyle;
  handedness: Handedness;
  view: CameraView;
  targetDirection: TargetDirection;
}

export interface Landmark {
  x: number;
  y: number;
  /** Model-estimated depth, relative scale; NOT a measurement. */
  z: number;
  /** 0–1 likelihood the landmark is visible (not occluded). */
  visibility: number;
  /** 0–1 likelihood the landmark is present in frame. */
  presence: number;
}

export interface PoseFrame {
  frameIndex: number;
  /** Presentation time in milliseconds from the start of the video. */
  timeMs: number;
  /** 33 landmarks in MediaPipe order, or null when no person was detected. */
  landmarks: Landmark[] | null;
}

/** MediaPipe Pose Landmarker indices (33-point BlazePose topology). */
export const LM = {
  nose: 0,
  leftEyeInner: 1, leftEye: 2, leftEyeOuter: 3,
  rightEyeInner: 4, rightEye: 5, rightEyeOuter: 6,
  leftEar: 7, rightEar: 8,
  mouthLeft: 9, mouthRight: 10,
  leftShoulder: 11, rightShoulder: 12,
  leftElbow: 13, rightElbow: 14,
  leftWrist: 15, rightWrist: 16,
  leftPinky: 17, rightPinky: 18,
  leftIndex: 19, rightIndex: 20,
  leftThumb: 21, rightThumb: 22,
  leftHip: 23, rightHip: 24,
  leftKnee: 25, rightKnee: 26,
  leftAnkle: 27, rightAnkle: 28,
  leftHeel: 29, rightHeel: 30,
  leftFootIndex: 31, rightFootIndex: 32,
} as const;

export type LandmarkName = keyof typeof LM;

/** Skeleton connections for drawing overlays. */
export const POSE_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 29], [29, 31], [27, 31],
  [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
  [15, 17], [15, 19], [15, 21], [16, 18], [16, 20], [16, 22],
  [0, 11], [0, 12],
];

/** Visibility below this is treated as "not reliably observed". */
export const MIN_RELIABLE_VISIBILITY = 0.5;
