/**
 * Framing: which body parts a camera view shows, which parts each source / check / event needs,
 * and how named body roles ("throw-elbow", "plant-knee") map to landmarks for a given thrower.
 */
import { getThrowSides, sideLandmarks, type Side } from "../pose/sides";
import { LM, type Handedness, type ThrowStyle } from "../pose/types";
import {
  isAngleSource,
  type CheckMeasure,
  type CheckWindow,
  type EventRef,
  type Framing,
  type JointPart,
  type JointRole,
  type LiveSourceId,
  type PoseCondition,
  type SourceRef,
} from "./types";

/** Side-independent body parts (both sides are needed: handedness isn't known when writing content). */
export const BODY_PARTS = ["head", "shoulders", "elbows", "wrists", "hips", "knees", "ankles", "feet"] as const;
export type BodyPart = (typeof BODY_PARTS)[number];

export const FRAMING_PARTS: Record<Framing, readonly BodyPart[]> = {
  "full-body": BODY_PARTS,
  "upper-body": ["head", "shoulders", "elbows", "wrists", "hips"],
  "lower-body": ["hips", "knees", "ankles", "feet"],
};

/** Plain words for each framing (shown and spoken during setup). */
export const FRAMING_TEXT: Record<Framing, { say: string; show: string }> = {
  "full-body": { say: "Frame your whole body, from your head to your feet.", show: "Whole body: head to feet" },
  "upper-body": { say: "Frame yourself from the head to the hips.", show: "Head to hips" },
  "lower-body": { say: "Frame yourself from the hips to the feet.", show: "Hips to feet" },
};

export const PART_LANDMARKS: Record<BodyPart, readonly number[]> = {
  head: [LM.nose],
  shoulders: [LM.leftShoulder, LM.rightShoulder],
  elbows: [LM.leftElbow, LM.rightElbow],
  wrists: [LM.leftWrist, LM.rightWrist],
  hips: [LM.leftHip, LM.rightHip],
  knees: [LM.leftKnee, LM.rightKnee],
  ankles: [LM.leftAnkle, LM.rightAnkle],
  feet: [LM.leftHeel, LM.rightHeel, LM.leftFootIndex, LM.rightFootIndex],
};

const JOINT_PART_TO_BODY: Record<JointPart, BodyPart> = {
  shoulder: "shoulders",
  elbow: "elbows",
  wrist: "wrists",
  hip: "hips",
  knee: "knees",
  ankle: "ankles",
  heel: "feet",
  toe: "feet",
};

export function rolePart(role: JointRole): BodyPart {
  if (role === "nose") return "head";
  return JOINT_PART_TO_BODY[role.split("-")[1] as JointPart];
}

const SOURCE_PARTS: Record<LiveSourceId, readonly BodyPart[]> = {
  "shoulder-arm-angle": ["shoulders", "elbows"],
  "arm-torso-angle": ["shoulders", "elbows", "hips"],
  "plant-foot-direction": ["feet"],
  "plant-knee-angle": ["hips", "knees", "ankles"],
  "plant-knee-ahead": ["knees", "ankles"],
  "knee-angle": ["hips", "knees", "ankles"],
  "trunk-lean": ["shoulders", "hips"],
  "knee-width-ratio": ["knees", "ankles"],
  "disc-line": ["wrists", "hips"],
  "facing-target": ["shoulders"],
  "shoulder-tilt": ["shoulders"],
  "head-ahead-of-plant": ["head", "feet"],
  "wrist-roll": ["wrists"],
  "hand-forward": ["wrists", "shoulders"],
  "stride-width": ["ankles"],
  "shoulder-width": ["shoulders"],
  "hip-width": ["hips"],
  "hip-position": ["hips"],
};

export function sourceParts(s: SourceRef): BodyPart[] {
  if (isAngleSource(s)) return [...new Set(s.angle.map(rolePart))];
  return [...SOURCE_PARTS[s]];
}

export function eventParts(e: EventRef): BodyPart[] {
  switch (e) {
    case "plant":
    case "last-foot-strike":
      return ["ankles", "feet"];
    case "hip-turn-start":
      return ["hips"];
    case "shoulder-turn-start":
      return ["shoulders"];
    case "reach-back":
      return ["wrists", "shoulders"];
    default:
      return []; // rep-start, rep-end, step:<id>
  }
}

export function windowParts(w: CheckWindow | undefined): BodyPart[] {
  if (!w) return [];
  return [...(w.from ? eventParts(w.from) : []), ...(w.to ? eventParts(w.to) : [])];
}

export function measureParts(m: CheckMeasure): BodyPart[] {
  switch (m.kind) {
    case "value":
    case "held":
      return sourceParts(m.source);
    case "steps":
      return ["ankles", "feet"];
    case "sway":
      return [m.point === "hip-mid" ? "hips" : m.point === "shoulder-mid" ? "shoulders" : "head"];
    case "gap":
      return [...eventParts(m.from), ...eventParts(m.to)];
    case "rate":
      return [m.line === "hip" ? "hips" : "shoulders"];
  }
}

export function conditionParts(c: PoseCondition): BodyPart[] {
  return sourceParts(c.source);
}

/** Parts in `needed` that the framing doesn't show. */
export function missingParts(framing: Framing, needed: readonly BodyPart[]): BodyPart[] {
  const have = FRAMING_PARTS[framing];
  return [...new Set(needed.filter((p) => !have.includes(p)))];
}

/** Landmark index for a body role, for this thrower. */
export function resolveRole(role: JointRole, style: ThrowStyle, handedness: Handedness): number {
  if (role === "nose") return LM.nose;
  const [side, part] = role.split("-") as [string, JointPart];
  const s = getThrowSides(style, handedness);
  const other = (x: Side): Side => (x === "left" ? "right" : "left");
  const physical: Side =
    side === "throw" ? s.throwingArm : side === "off" ? other(s.throwingArm) : side === "plant" ? s.plantFoot : side === "trail" ? other(s.plantFoot) : (side as Side);
  return sideLandmarks(physical)[part];
}

/** Plain name for a body role, e.g. "throwing elbow", "plant knee". */
export function roleName(role: JointRole): string {
  if (role === "nose") return "head";
  const [side, part] = role.split("-") as [string, JointPart];
  const sideWord = { throw: "throwing", off: "other", plant: "plant", trail: "back", left: "left", right: "right" }[side] ?? side;
  const partWord = part === "toe" ? "toes" : part;
  return `${sideWord} ${partWord}`;
}
