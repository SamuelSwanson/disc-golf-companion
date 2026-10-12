import { LM, type Handedness, type ThrowSetup, type ThrowStyle } from "./types";

export type Side = "left" | "right";

export interface ThrowSides {
  /** Arm holding the disc. */
  throwingArm: Side;
  /** Front foot at the final plant (the "brace" leg). */
  plantFoot: Side;
}

/**
 * Lead/trail side lookup. Backhand: plant foot is on the throwing-arm side
 * (RHBH plants the right foot). Forehand: plant foot is opposite the throwing arm
 * (RHFH plants the left foot). This is anatomy, NOT a mirrored label set.
 */
export function getThrowSides(style: ThrowStyle, handedness: Handedness): ThrowSides {
  const opposite: Side = handedness === "right" ? "left" : "right";
  return {
    throwingArm: handedness,
    plantFoot: style === "backhand" ? handedness : opposite,
  };
}

/** Landmark indices for one side of the body. */
export function sideLandmarks(side: Side) {
  return side === "left"
    ? { shoulder: LM.leftShoulder, elbow: LM.leftElbow, wrist: LM.leftWrist, index: LM.leftIndex, hip: LM.leftHip, knee: LM.leftKnee, ankle: LM.leftAnkle, heel: LM.leftHeel, toe: LM.leftFootIndex }
    : { shoulder: LM.rightShoulder, elbow: LM.rightElbow, wrist: LM.rightWrist, index: LM.rightIndex, hip: LM.rightHip, knee: LM.rightKnee, ankle: LM.rightAnkle, heel: LM.rightHeel, toe: LM.rightFootIndex };
}

/** Convenience: landmark sets for the throwing arm and plant leg of a setup. */
export function setupLandmarks(setup: ThrowSetup) {
  const sides = getThrowSides(setup.style, setup.handedness);
  return {
    sides,
    arm: sideLandmarks(sides.throwingArm),
    plant: sideLandmarks(sides.plantFoot),
    trailLeg: sideLandmarks(sides.plantFoot === "left" ? "right" : "left"),
    offArm: sideLandmarks(sides.throwingArm === "left" ? "right" : "left"),
  };
}
