/**
 * Guided Session — "Your angles" (issues #54, #61): the test throws at five key positions
 * (reach-back, plant, power pocket, release, finish), each with up to four angle rows (foot, leg,
 * hips, shoulders, arm) and the pose drawn as a stick figure.
 *
 * Nothing new is measured here: every row is an ideal range (idealRanges.ts) in degrees, read at the
 * moment that range belongs to.
 * - Approved ranges come from the score's items (score.ts scoreThrow). PROPOSED ranges (not yet
 *   approved by the owner, issue #61) are judged the same way by proposedItems, shown with
 *   `proposed: true`, and never touch the score; they are never the "main fix" either.
 * - A row's value is the MEDIAN of its per-throw values, from the view that sees the range best
 *   (bestRangeView, like the combined score); it is judged with classifyIdeal.
 * - A position without a range for a body part simply has no row for it.
 * - The figure is one throw's pose at that moment: from the view most of the position's rows came
 *   from (the side view when it has none), the throw whose value for the first row is closest to the
 *   median (else the throw with the median score).
 * - "Hips" is a real hip angle where there is one: the hip turn (reach-back), hips vs shoulders
 *   (plant), hips over the front foot (finish). The upper-body lean (hip midpoint → shoulder midpoint
 *   against vertical) is shown as "Shoulders", with the shoulder turn.
 * - Close / Fix rows link to a drill: the drills of the coaching rules (src/content/rules) whose
 *   triggers use that range, or, for a range no rule uses, the rule on the same joint (DRILL_RANGE).
 *
 * Pure. All values are 2D estimates from one camera, like the measurements they come from.
 */
import { getDrill } from "../../content/drills";
import { COACHING_RULES } from "../../content/rules";
import type { DetectedEvent, ThrowEventType } from "../events/types";
import { jointAngleDeg, type Point2 } from "../geometry/angles";
import { median } from "../live/classify";
import { classifyIdeal, IDEAL_RANGES, type Band, type IdealKey, type IdealRange, type IdealVerdict } from "../measurements/idealRanges";
import type { Measurement } from "../measurements/types";
import { setupLandmarks } from "../pose/sides";
import { LM, type CameraView, type Landmark, type PoseFrame, type ThrowSetup, type ThrowStyle } from "../pose/types";
import { bestRangeView, proposedItems, type ScoreItem, type ThrowScore } from "./score";

export const KEY_POSITIONS = ["reach-back", "plant", "power-pocket", "release", "finish"] as const;
export type KeyPosition = (typeof KEY_POSITIONS)[number];

export const KEY_POSITION_LABELS: Record<KeyPosition, string> = {
  "reach-back": "Reach-back",
  plant: "Plant",
  "power-pocket": "Power pocket",
  release: "Release",
  finish: "Finish",
};

/** The detected moment each position is drawn at. */
export const KEY_POSITION_EVENTS: Record<KeyPosition, ThrowEventType> = {
  "reach-back": "max-reach-back",
  plant: "plant-foot-contact",
  "power-pocket": "power-pocket",
  release: "release",
  finish: "follow-through",
};

/** Bottom to top, the order rows are shown in. */
export const BODY_PARTS = ["foot", "leg", "hips", "shoulders", "arm"] as const;
export type BodyPart = (typeof BODY_PARTS)[number];

export const BODY_PART_LABELS: Record<BodyPart, string> = { foot: "Foot", leg: "Leg", hips: "Hips", shoulders: "Shoulders", arm: "Arm" };

/**
 * The ideal ranges shown at each position, per body part, first usable wins (a range only counts for
 * the styles it lists). Only angle ("deg") ranges read at that moment: a change over time (knee give,
 * foot turn) can't be drawn on one frame. At most four rows per position.
 */
export const POSITION_RANGES: Record<KeyPosition, Partial<Record<BodyPart, readonly IdealKey[]>>> = {
  "reach-back": {
    hips: ["hip-turn-at-reach-back", "hip-turn-at-reach-back-forehand"],
    shoulders: ["shoulder-turn-at-reach-back", "shoulder-turn-at-reach-back-forehand"],
    arm: ["elbow-at-reach-back", "elbow-at-reach-back-forehand"],
  },
  plant: {
    foot: ["plant-foot-angle", "plant-foot-angle-forehand"],
    leg: ["plant-knee-at-plant"],
    hips: ["hip-shoulder-separation-at-plant", "hip-shoulder-separation-at-plant-forehand"],
    shoulders: ["torso-lean-at-plant"],
  },
  "power-pocket": { arm: ["arm-torso-angle", "arm-torso-angle-forehand", "shoulder-arm-angle"] },
  release: { shoulders: ["torso-lean-at-release"], arm: ["elbow-at-release", "elbow-at-release-forehand"] },
  finish: { leg: ["plant-knee-at-finish"], hips: ["hips-over-plant-foot-at-finish"] },
};

/** Short plain name per range. */
export const RANGE_NAMES: Partial<Record<IdealKey, string>> = {
  "hip-turn-at-reach-back": "Hip turn (still side-on)",
  "hip-turn-at-reach-back-forehand": "Hip turn (starting to open)",
  "shoulder-turn-at-reach-back": "Shoulder coil",
  "shoulder-turn-at-reach-back-forehand": "Shoulder turn (still closed)",
  "elbow-at-reach-back": "Arm long at the back",
  "elbow-at-reach-back-forehand": "Elbow bent at the back",
  "plant-foot-angle": "Foot across the target line",
  "plant-foot-angle-forehand": "Foot toward the target",
  "plant-knee-at-plant": "Front-knee bend",
  "hip-shoulder-separation-at-plant": "Hips ahead of the shoulders",
  "hip-shoulder-separation-at-plant-forehand": "Hips ahead of the shoulders",
  "torso-lean-at-plant": "Upper-body lean",
  "torso-lean-at-release": "Upper-body lean",
  "arm-torso-angle": "Elbow up, away from the body",
  "arm-torso-angle-forehand": "Elbow away from the body",
  "shoulder-arm-angle": "Elbow ahead of the chest",
  "elbow-at-release": "Arm straight through",
  "elbow-at-release-forehand": "Forearm through",
  "plant-knee-at-finish": "Front leg posted",
  "hips-over-plant-foot-at-finish": "Hips over the front foot",
};

/** Signed ranges, shown in words: leans ("° forward" / "° back"), turns ("° open" / "° past side-on"). */
const SIGNED_WORDS: Partial<Record<IdealKey, { pos: string; neg: string; zero: string }>> = {};
for (const k of ["torso-lean-at-plant", "torso-lean-at-release", "hips-over-plant-foot-at-finish"] as const) SIGNED_WORDS[k] = { pos: "forward", neg: "back", zero: "0°" };
for (const k of ["hip-turn-at-reach-back", "hip-turn-at-reach-back-forehand", "shoulder-turn-at-reach-back", "shoulder-turn-at-reach-back-forehand"] as const)
  SIGNED_WORDS[k] = { pos: "open", neg: "past side-on", zero: "side-on" };

/** Ranges no coaching rule uses: the drill comes from the rule on the same joint (or movement). */
export const DRILL_RANGE: Partial<Record<IdealKey, IdealKey>> = {
  "plant-knee-at-plant": "plant-knee-give",
  "torso-lean-at-plant": "torso-lean-at-release",
  "elbow-at-reach-back": "reach-back-distance",
  "elbow-at-reach-back-forehand": "arm-torso-angle-forehand",
  "hip-turn-at-reach-back": "plant-to-hips-fire",
  "hip-turn-at-reach-back-forehand": "plant-to-hips-fire",
  "shoulder-turn-at-reach-back": "hips-before-shoulders",
  "shoulder-turn-at-reach-back-forehand": "hips-before-shoulders",
  "hip-shoulder-separation-at-plant": "hips-before-shoulders",
  "hip-shoulder-separation-at-plant-forehand": "hips-before-shoulders",
  "plant-knee-at-finish": "plant-knee-give",
  "hips-over-plant-foot-at-finish": "follow-through-sway",
};

/**
 * What the figure draws for a row:
 * - "joint": an arc at the joint the angle is measured at (three landmarks);
 * - "lean": an arc from straight up at the hips to the shoulder midpoint (upper-body lean);
 * - "lean-from": an arc from straight up at a landmark (the plant ankle) to the hip midpoint;
 * - "foot": an arc at the plant ankle from the target direction in the picture to the toe;
 * - "lines": the hip and/or shoulder line highlighted (a turn is seen from above; the picture can't
 *   show it as an angle).
 */
export type ArcJoint =
  | { kind: "joint"; a: number; b: number; c: number }
  | { kind: "lean" }
  | { kind: "lean-from"; base: number }
  | { kind: "foot"; ankle: number; toe: number; target: Point2 }
  | { kind: "lines"; lines: readonly (readonly [number, number])[] };

const HIP_LINE = [LM.leftHip, LM.rightHip] as const;
const SHOULDER_LINE = [LM.leftShoulder, LM.rightShoulder] as const;

/** The target direction as a picture direction (y down): away from a rear camera is up. */
function targetInPicture(setup: ThrowSetup): Point2 {
  switch (setup.targetDirection) {
    case "image-right":
      return { x: 1, y: 0 };
    case "image-left":
      return { x: -1, y: 0 };
    case "toward-camera":
      return { x: 0, y: 1 };
    default:
      return { x: 0, y: -1 };
  }
}

export function arcJoint(key: IdealKey, setup: ThrowSetup): ArcJoint {
  const { arm, offArm, plant } = setupLandmarks(setup);
  switch (key) {
    case "plant-knee-at-plant":
    case "plant-knee-at-finish":
      return { kind: "joint", a: plant.hip, b: plant.knee, c: plant.ankle };
    case "arm-torso-angle":
    case "arm-torso-angle-forehand":
      return { kind: "joint", a: arm.hip, b: arm.shoulder, c: arm.elbow };
    case "shoulder-arm-angle":
      return { kind: "joint", a: offArm.shoulder, b: arm.shoulder, c: arm.elbow };
    case "elbow-at-release":
    case "elbow-at-release-forehand":
    case "elbow-at-reach-back":
    case "elbow-at-reach-back-forehand":
      return { kind: "joint", a: arm.shoulder, b: arm.elbow, c: arm.wrist };
    case "plant-foot-angle":
    case "plant-foot-angle-forehand":
      return { kind: "foot", ankle: plant.ankle, toe: plant.toe, target: targetInPicture(setup) };
    case "hips-over-plant-foot-at-finish":
      return { kind: "lean-from", base: plant.ankle };
    case "hip-turn-at-reach-back":
    case "hip-turn-at-reach-back-forehand":
      return { kind: "lines", lines: [HIP_LINE] };
    case "shoulder-turn-at-reach-back":
    case "shoulder-turn-at-reach-back-forehand":
      return { kind: "lines", lines: [SHOULDER_LINE] };
    case "hip-shoulder-separation-at-plant":
    case "hip-shoulder-separation-at-plant-forehand":
      return { kind: "lines", lines: [HIP_LINE, SHOULDER_LINE] };
    default:
      return { kind: "lean" };
  }
}

// ---------- wording ----------

function fmtNum(v: number): string {
  return String(Math.round(v)).replace("-", "−");
}

/** "152°", for a lean "12° forward" / "8° back" / "0°", for a turn "20° open" / "30° past side-on" / "side-on". */
export function formatAngle(key: IdealKey, v: number): string {
  const w = SIGNED_WORDS[key];
  if (!w) return `${fmtNum(v)}°`;
  const r = Math.round(v);
  return r === 0 ? w.zero : `${Math.abs(r)}° ${r > 0 ? w.pos : w.neg}`;
}

/** The target band in a few words: "aim 130–175°", "aim 155° or more", "aim 20° back to 5° forward". */
export function aimText(key: IdealKey, band: Band = IDEAL_RANGES[key].target): string {
  const { min, max } = band;
  const w = SIGNED_WORDS[key];
  if (min !== undefined && max !== undefined) {
    if (w && (min < 0 || max < 0)) return `aim ${formatAngle(key, min)} to ${formatAngle(key, max)}`;
    return `aim ${fmtNum(min)}–${fmtNum(max)}°${w ? ` ${w.pos}` : ""}`;
  }
  if (min !== undefined) return `aim ${formatAngle(key, min)} or more`;
  if (max !== undefined) return `aim ${w && max > 0 ? `up to ${formatAngle(key, max)}` : `${formatAngle(key, max)} or less`}`;
  return "any angle";
}

// ---------- drills ----------

/** Drills that work on a range, for a style: from the coaching rules that judge it, most relevant first. */
export function drillsForRange(key: IdealKey, style: ThrowStyle): string[] {
  const k = DRILL_RANGE[key] ?? key;
  const out: string[] = [];
  for (const rule of COACHING_RULES) {
    if (!rule.styles.includes(style)) continue;
    const triggers = [...rule.triggers, ...(rule.windowVariant?.triggers ?? [])];
    if (!triggers.some((t) => t.ideal === k)) continue;
    for (const id of rule.drillIds) if (!out.includes(id) && getDrill(id)?.styles.includes(style)) out.push(id);
  }
  return out;
}

// ---------- the positions ----------

/** One test throw, as the session holds it. */
export interface KeyPositionThrow {
  view: CameraView;
  setup: ThrowSetup;
  frames: readonly PoseFrame[];
  events: readonly DetectedEvent[];
  measurements: readonly Measurement[];
  score: ThrowScore;
}

export interface AngleRow {
  part: BodyPart;
  key: IdealKey;
  name: string;
  /** The view the value comes from (the one that sees it best). */
  view: CameraView;
  /** Median over that view's throws, degrees. */
  value: number;
  verdict: IdealVerdict;
  /** e.g. "aim 130–175°". */
  aim: string;
  /** How many throws the median is over. */
  throws: number;
  /** A drill that works on it, for Close / Fix rows (null when on target or none fits). */
  drillId: string | null;
  /** The range is a proposal the owner hasn't approved: shown, but not in the score and never the main fix. */
  proposed: boolean;
}

/** A point of the figure, in figure units (see StickFigure). */
export interface FigurePoint extends Point2 {
  /** The model's visibility, 0–1. */
  vis: number;
}

export interface FigureArc {
  part: BodyPart;
  verdict: IdealVerdict;
  /** "arc": an angle wedge at `vertex`; "lines": `segments` highlighted (a turn; `vertex` is the first one's middle). */
  shape: "arc" | "lines";
  vertex: Point2;
  /** The two arms of the angle, as points on them (figure units). For a lean, `from` is straight up. */
  from: Point2;
  to: Point2;
  /** "lines" only: the highlighted segments (figure units). */
  segments: readonly (readonly [Point2, Point2])[];
  /** The angle as drawn on this pose, degrees (0–180); null for "lines". */
  degrees: number | null;
}

/** A pose fitted into a box `width` × `height` (figure units, y down), ready to draw. */
export interface StickFigure {
  width: number;
  height: number;
  points: Partial<Record<number, FigurePoint>>;
  bones: readonly (readonly [number, number])[];
  head: { x: number; y: number; r: number } | null;
  arcs: FigureArc[];
}

export interface PositionFigure {
  view: CameraView;
  /** Index of the throw in the input. */
  throwIndex: number;
  frameIndex: number;
  figure: StickFigure;
}

export interface KeyPositionResult {
  position: KeyPosition;
  label: string;
  rows: AngleRow[];
  /** The worst row's verdict, or null without rows. */
  worst: IdealVerdict | null;
  figure: PositionFigure | null;
}

const VERDICT_RANK: Record<IdealVerdict, number> = { target: 0, watch: 1, fault: 2 };

export function worstVerdict(vs: readonly IdealVerdict[]): IdealVerdict | null {
  return vs.reduce<IdealVerdict | null>((w, v) => (w === null || VERDICT_RANK[v] > VERDICT_RANK[w] ? v : w), null);
}

/** Bones of the stick figure: shoulders, arms, torso, legs and feet (no face or fingers). */
export const FIGURE_BONES: readonly (readonly [number, number])[] = [
  [LM.leftShoulder, LM.rightShoulder],
  [LM.leftShoulder, LM.leftElbow], [LM.leftElbow, LM.leftWrist],
  [LM.rightShoulder, LM.rightElbow], [LM.rightElbow, LM.rightWrist],
  [LM.leftShoulder, LM.leftHip], [LM.rightShoulder, LM.rightHip], [LM.leftHip, LM.rightHip],
  [LM.leftHip, LM.leftKnee], [LM.leftKnee, LM.leftAnkle], [LM.leftAnkle, LM.leftFootIndex],
  [LM.rightHip, LM.rightKnee], [LM.rightKnee, LM.rightAnkle], [LM.rightAnkle, LM.rightFootIndex],
];

const FIGURE_LANDMARKS = [...new Set([LM.nose, ...FIGURE_BONES.flat()])];

/** Figure height in figure units, and the margin around the body. */
export const FIGURE_PARAMS = { height: 100, pad: 8, minPresence: 0.3 } as const;

function mid(p: FigurePoint | undefined, q: FigurePoint | undefined): Point2 | null {
  return p && q ? { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } : null;
}

/** Fits a pose into a box `FIGURE_PARAMS.height` tall (aspect = video width ÷ height) and adds the arcs. */
export function stickFigure(lms: readonly Landmark[], aspect: number, arcs: readonly { part: BodyPart; verdict: IdealVerdict; joint: ArcJoint }[]): StickFigure | null {
  const raw = new Map<number, FigurePoint>();
  for (const i of FIGURE_LANDMARKS) {
    const l = lms[i];
    if (!l || !Number.isFinite(l.x) || !Number.isFinite(l.y) || (l.presence ?? 1) < FIGURE_PARAMS.minPresence) continue;
    raw.set(i, { x: l.x * aspect, y: l.y, vis: l.visibility });
  }
  if (raw.size < 4) return null;
  const xs = [...raw.values()].map((p) => p.x), ys = [...raw.values()].map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const spanY = Math.max(...ys) - y0, spanX = Math.max(...xs) - x0;
  const span = Math.max(spanY, 1e-6);
  const { height, pad } = FIGURE_PARAMS;
  const k = (height - 2 * pad) / span;
  const points: Partial<Record<number, FigurePoint>> = {};
  for (const [i, p] of raw) points[i] = { x: pad + (p.x - x0) * k, y: pad + (p.y - y0) * k, vis: p.vis };
  const width = Math.max(2 * pad + spanX * k, height * 0.5);

  const shoulders = mid(points[LM.leftShoulder], points[LM.rightShoulder]);
  const hips = mid(points[LM.leftHip], points[LM.rightHip]);
  const torso = shoulders && hips ? Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y) : height / 4;
  const nose = points[LM.nose];
  const head = nose ? { x: nose.x, y: nose.y, r: Math.max(3, torso * 0.22) } : null;

  const out: FigureArc[] = [];
  const xy = (p: FigurePoint): Point2 => ({ x: p.x, y: p.y });
  const wedge = (part: BodyPart, verdict: IdealVerdict, vertex: Point2, from: Point2, to: Point2) => {
    const deg = jointAngleDeg(from, vertex, to);
    if (Number.isFinite(deg)) out.push({ part, verdict, shape: "arc", vertex, from, to, segments: [], degrees: deg });
  };
  for (const { part, verdict, joint } of arcs) {
    switch (joint.kind) {
      case "lean":
        if (hips && shoulders) wedge(part, verdict, hips, { x: hips.x, y: hips.y - torso }, shoulders);
        break;
      case "lean-from": {
        const base = points[joint.base];
        if (base && hips) wedge(part, verdict, xy(base), { x: base.x, y: base.y - Math.max(torso, Math.hypot(hips.x - base.x, hips.y - base.y)) }, hips);
        break;
      }
      case "foot": {
        const ankle = points[joint.ankle], toe = points[joint.toe];
        if (!ankle || !toe) break;
        const len = Math.max(torso * 0.5, Math.hypot(toe.x - ankle.x, toe.y - ankle.y));
        wedge(part, verdict, xy(ankle), { x: ankle.x + joint.target.x * len, y: ankle.y + joint.target.y * len }, xy(toe));
        break;
      }
      case "lines": {
        const segments = joint.lines.flatMap(([p, q]) => {
          const a = points[p], b = points[q];
          return a && b ? [[xy(a), xy(b)] as const] : [];
        });
        const first = segments[0];
        if (!first) break;
        const vertex = { x: (first[0].x + first[1].x) / 2, y: (first[0].y + first[1].y) / 2 };
        out.push({ part, verdict, shape: "lines", vertex, from: first[0], to: first[1], segments, degrees: null });
        break;
      }
      default: {
        const a = points[joint.a], b = points[joint.b], c = points[joint.c];
        if (a && b && c) wedge(part, verdict, xy(b), xy(a), xy(c));
      }
    }
  }
  return { width, height, points, bones: FIGURE_BONES.filter(([p, q]) => points[p] && points[q]), head, arcs: out };
}

/** The pose frame for a frame number, or the nearest one with a person within ±`slack` frames. */
function poseAt(frames: readonly PoseFrame[], frame: number, slack = 2): PoseFrame | null {
  let best: PoseFrame | null = null;
  for (const f of frames) {
    if (!f.landmarks || Math.abs(f.frameIndex - frame) > slack) continue;
    if (!best || Math.abs(f.frameIndex - frame) < Math.abs(best.frameIndex - frame)) best = f;
  }
  return best;
}

/** A throw with every range judged on it: the score's items plus the proposed ranges (proposedItems). */
type Judged = KeyPositionThrow & { judged: readonly ScoreItem[] };

/** The frame a position is drawn at in one throw: its event, else the frame the first row's value came from. */
function positionFrame(t: Judged, position: KeyPosition, key: IdealKey | undefined): number | null {
  const type = KEY_POSITION_EVENTS[position];
  const e = t.events.find((x) => x.type === type && x.status !== "not-detected" && x.frame !== null);
  if (e) return e.frame;
  if (!key) return null;
  const item = t.judged.find((i) => i.key === key);
  const m = item && t.measurements.find((x) => x.id === item.measurementId);
  return m?.frameRange?.[0] ?? null;
}

const VIEW_ORDER: readonly CameraView[] = ["side", "rear", "front-oblique", "other"];

function rowsAt(position: KeyPosition, throws: readonly Judged[], style: ThrowStyle, preferredDrills: readonly string[]): AngleRow[] {
  const rows: AngleRow[] = [];
  for (const part of BODY_PARTS) {
    for (const key of POSITION_RANGES[position][part] ?? []) {
      const r: IdealRange = IDEAL_RANGES[key];
      if (!r.styles.includes(style)) continue;
      const perView = new Map<CameraView, number[]>();
      for (const t of throws)
        for (const i of t.judged) if (i.key === key) perView.set(t.view, [...(perView.get(t.view) ?? []), i.value]);
      const view = bestRangeView(key, [...perView].map(([v, xs]) => ({ view: v, n: xs.length })));
      const values = view ? perView.get(view) : undefined;
      if (!view || !values?.length) continue;
      const value = median(values)!;
      const verdict = classifyIdeal(r, value);
      const drills = verdict === "target" ? [] : drillsForRange(key, style);
      const drillId = drills.find((d) => preferredDrills.includes(d)) ?? drills[0] ?? null;
      rows.push({ part, key, name: RANGE_NAMES[key] ?? r.label, view, value, verdict, aim: aimText(key), throws: values.length, drillId, proposed: !!r.proposed });
      break;
    }
  }
  return rows;
}

function figureAt(position: KeyPosition, rows: readonly AngleRow[], throws: readonly Judged[], aspect: number): PositionFigure | null {
  // The view most rows came from (ties: the first row's view), else side → rear → …
  const counts = new Map<CameraView, number>();
  for (const r of rows) counts.set(r.view, (counts.get(r.view) ?? 0) + 1);
  const order = rows.length
    ? [...new Set([...rows.map((r) => r.view)].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))), ...VIEW_ORDER]
    : VIEW_ORDER;
  for (const view of order) {
    const primary = rows.find((r) => r.view === view);
    const cands = throws
      .map((t, i) => ({ t, i, frame: t.view === view ? positionFrame(t, position, primary?.key) : null }))
      .flatMap((c) => {
        const pose = c.frame === null ? null : poseAt(c.t.frames, c.frame);
        return pose ? [{ ...c, pose }] : [];
      });
    if (!cands.length) continue;
    // The median throw: by the first row's value, else by score.
    const metric = (t: Judged): number | null => (primary ? (t.judged.find((x) => x.key === primary.key)?.value ?? null) : t.score.score);
    const known = cands.map((c) => metric(c.t)).filter((x): x is number => x !== null);
    const m = median(known);
    const dist = (t: Judged) => {
      const v = metric(t);
      return v === null || m === null ? Infinity : Math.abs(v - m);
    };
    const pick = [...cands].sort((a, b) => dist(a.t) - dist(b.t) || a.i - b.i)[0]!;
    const arcs = rows.filter((r) => r.view === view).map((r) => ({ part: r.part, verdict: r.verdict, joint: arcJoint(r.key, pick.t.setup) }));
    const figure = stickFigure(pick.pose.landmarks!, aspect, arcs);
    if (figure) return { view, throwIndex: pick.i, frameIndex: pick.pose.frameIndex, figure };
  }
  return null;
}

/**
 * The five key positions for a set of test throws (see the header). Only scored throws count, like
 * the session score; without any, every throw does. `preferredDrills` (e.g. the session's planned
 * drills) wins when it is one of a row's drills.
 */
export function keyPositions(throws: readonly KeyPositionThrow[], aspect: number, preferredDrills: readonly string[] = []): KeyPositionResult[] {
  const scored = throws.filter((t) => t.score.score !== null);
  const kept = scored.length ? scored : throws;
  const used: Judged[] = kept.map((t) => ({ ...t, judged: [...t.score.items, ...proposedItems(t.measurements, t.setup)] }));
  const style = used[0]?.setup.style ?? "backhand";
  return KEY_POSITIONS.map((position) => {
    const rows = rowsAt(position, used, style, preferredDrills);
    const fig = figureAt(position, rows, used, aspect);
    // Report the throw's index in the caller's list, not in the filtered one.
    const figure = fig ? { ...fig, throwIndex: throws.indexOf(kept[fig.throwIndex]!) } : null;
    return { position, label: KEY_POSITION_LABELS[position], rows, worst: worstVerdict(rows.map((r) => r.verdict)), figure };
  });
}

/** How far outside the target band a value is, in the range's own scale units (0 inside). */
function distanceOutside(key: IdealKey, v: number): number {
  const r = IDEAL_RANGES[key];
  const { min, max } = r.target;
  const d = min !== undefined && v < min ? min - v : max !== undefined && v > max ? v - max : 0;
  return d / r.scale;
}

/**
 * The one thing to fix first: the worst Close / Fix row (Fix before Close, then the furthest off).
 * Rows on PROPOSED ranges never are: their aims aren't approved yet.
 */
export function mainFix(positions: readonly KeyPositionResult[]): { position: KeyPositionResult; row: AngleRow } | null {
  let best: { position: KeyPositionResult; row: AngleRow } | null = null;
  for (const position of positions)
    for (const row of position.rows) {
      if (row.verdict === "target" || row.proposed) continue;
      if (
        !best ||
        VERDICT_RANK[row.verdict] > VERDICT_RANK[best.row.verdict] ||
        (row.verdict === best.row.verdict && distanceOutside(row.key, row.value) > distanceOutside(best.row.key, best.row.value))
      )
        best = { position, row };
    }
  return best;
}
