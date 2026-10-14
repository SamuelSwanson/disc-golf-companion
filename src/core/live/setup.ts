/**
 * Camera setup checks for the view's FRAMING (full-body: head to feet; upper-body: head to hips;
 * lower-body: hips to feet): is the needed part of the body in the picture, at a usable size,
 * roughly centred, seen clearly enough, and (side view) does the stance agree with the chosen
 * target side? Only what the framing needs is checked: an upper-body drill never asks for feet.
 * Pure: one frame in → a list of issues out. `SetupTracker` adds timing ("good for 1.5 s").
 */
import { LM, type Landmark } from "../pose/types";
import { median } from "./classify";
import { FRAMING_PARTS, PART_LANDMARKS, resolveRole } from "./framing";
import { detectTargetDir, frameBodyHeight, frameBodyScale, reliable, shoulderWidthBh } from "./metrics";
import type { Framing, JointRole, LiveContext } from "./types";

export type SetupIssue =
  | "no-person"
  | "too-close"
  | "too-far"
  | "head-cut"
  | "hips-cut"
  | "feet-cut"
  | "shift-image-left"
  | "shift-image-right"
  | "part-hidden"
  | "low-visibility"
  | "target-mismatch";

/** Priority order: the first issue in this list is the one we talk about. */
export const SETUP_ISSUE_ORDER: readonly SetupIssue[] = [
  "no-person",
  "too-close",
  "head-cut",
  "hips-cut",
  "feet-cut",
  "too-far",
  "shift-image-left",
  "shift-image-right",
  "part-hidden",
  "low-visibility",
  "target-mismatch",
];

/** Placeholder tuning (untested on real clips). */
export const SETUP_PARAMS = {
  /** Visible span (top edge to bottom edge of the framed part) as a fraction of the picture height. */
  span: {
    "full-body": { min: 0.42, max: 0.9 },
    "upper-body": { min: 0.38, max: 0.82 },
    "lower-body": { min: 0.35, max: 0.85 },
  } satisfies Record<Framing, { min: number; max: number }>,
  /** Head height above the nose, as a fraction of the body-height proxy (room for the top of the head). */
  headroomBh: 0.12,
  /** Room needed beyond the hips when they are the framed end (≈ to mid-thigh), body-heights. */
  hipRoomBh: 0.08,
  edge: 0.02,
  /** Body midpoint must be within this distance of the centre (fraction of width). */
  centreTolerance: 0.2,
  /** Mean visibility of the framing's key points. */
  minMeanVisibility: 0.65,
  /** Required points must be at least this visible. */
  minRequiredVisibility: 0.5,
  /** How long everything must stay good before setup is done. */
  goodForMs: 1500,
} as const;

const FEET: number[] = [LM.leftAnkle, LM.rightAnkle, LM.leftHeel, LM.rightHeel, LM.leftFootIndex, LM.rightFootIndex];

/** Key points whose mean visibility tells "can I see you clearly" for a framing. */
export function framingKeyPoints(framing: Framing): number[] {
  const parts = FRAMING_PARTS[framing].filter((p) => p !== "feet");
  return parts.flatMap((p) => [...PART_LANDMARKS[p]]);
}

export interface SetupOptions {
  needsTarget: boolean;
  /** Body roles setup must see clearly (from the script). */
  required?: readonly JointRole[];
}

export interface SetupFrameResult {
  issues: SetupIssue[];
  /** Framed span as a fraction of picture height (null when it can't be judged). */
  bodyFraction: number | null;
  bodyHeight: number | null;
  shoulderWidth: number | null;
  meanVisibility: number;
  /** Side view: target direction the stance suggests. */
  detectedTargetDir: 1 | -1 | null;
  /** Body midpoint x (raw image, 0–1), for drawing an arrow. */
  centreX: number | null;
  /** With "part-hidden": which required role is hidden. */
  hiddenRole: JointRole | null;
}

export function evaluateSetupFrame(l: Landmark[] | null, ctx: LiveContext, opts: SetupOptions): SetupFrameResult {
  const framing = ctx.framing ?? "full-body";
  const empty: SetupFrameResult = { issues: ["no-person"], bodyFraction: null, bodyHeight: null, shoulderWidth: null, meanVisibility: 0, detectedTargetDir: null, centreX: null, hiddenRole: null };
  if (!l || l.length < 33) return empty;
  const P = SETUP_PARAMS;
  const issues: SetupIssue[] = [];
  const keys = framingKeyPoints(framing);
  const meanVisibility = keys.reduce((s, i) => s + (l[i]?.visibility ?? 0), 0) / keys.length;
  if (meanVisibility < 0.2) return { ...empty, meanVisibility };

  const bh = frameBodyScale(l, ctx.aspect, framing) ?? frameBodyHeight(l, ctx.aspect);
  const bhOr = bh ?? 0.5;

  // Top edge of the framed part.
  let top: number | null = null;
  let topCut = false;
  if (framing === "lower-body") {
    const hy = hipsY(l);
    topCut = hy === null || hy - bhOr * P.hipRoomBh < P.edge;
    top = hy === null ? null : hy;
  } else {
    const nose = l[LM.nose]!;
    const headTop = nose.y - bhOr * P.headroomBh;
    topCut = nose.visibility < 0.3 || headTop < P.edge;
    top = topCut ? null : headTop;
  }

  // Bottom edge of the framed part.
  let bottom: number | null = null;
  let bottomCut = false;
  if (framing === "upper-body") {
    const hy = hipsY(l);
    bottomCut = hy === null || hy + bhOr * P.hipRoomBh > 1 - P.edge;
    bottom = hy;
  } else {
    const feetSeen = FEET.filter((i) => {
      const p = l[i]!;
      return p.visibility >= 0.3 && p.y <= 1 - P.edge && p.y >= 0;
    });
    bottomCut = feetSeen.length < 4;
    bottom = feetSeen.length > 0 ? Math.max(...feetSeen.map((i) => l[i]!.y)) : null;
  }
  const bodyFraction = !topCut && !bottomCut && top !== null && bottom !== null ? bottom - top : null;

  const topIssue: SetupIssue = framing === "lower-body" ? "hips-cut" : "head-cut";
  const bottomIssue: SetupIssue = framing === "upper-body" ? "hips-cut" : "feet-cut";
  if (topCut && bottomCut) issues.push("too-close");
  else {
    if (topCut) issues.push(topIssue);
    if (bottomCut) issues.push(bottomIssue);
  }
  const span = P.span[framing];
  if (bodyFraction !== null) {
    if (bodyFraction > span.max) issues.push("too-close");
    else if (bodyFraction < span.min) issues.push("too-far");
  }

  const centreX = bodyCentreX(l, framing);
  if (centreX !== null) {
    if (centreX < 0.5 - P.centreTolerance) issues.push("shift-image-right");
    else if (centreX > 0.5 + P.centreTolerance) issues.push("shift-image-left");
  }

  let hiddenRole: JointRole | null = null;
  for (const r of opts.required ?? []) {
    const p = l[resolveRole(r, ctx.style, ctx.handedness)];
    if (!p || p.visibility < P.minRequiredVisibility) {
      hiddenRole = r;
      issues.push("part-hidden");
      break;
    }
  }
  if (meanVisibility < P.minMeanVisibility) issues.push("low-visibility");

  const c: LiveContext = { ...ctx, bodyHeight: bh };
  const detectedTargetDir = ctx.view === "side" ? detectTargetDir(l, ctx) : null;
  if (opts.needsTarget && ctx.targetDir !== null && detectedTargetDir !== null && detectedTargetDir !== ctx.targetDir) issues.push("target-mismatch");

  issues.sort((a, b) => SETUP_ISSUE_ORDER.indexOf(a) - SETUP_ISSUE_ORDER.indexOf(b));
  return {
    issues: [...new Set(issues)],
    bodyFraction,
    bodyHeight: bh,
    shoulderWidth: framing === "lower-body" ? null : shoulderWidthBh(l, c),
    meanVisibility,
    detectedTargetDir,
    centreX,
    hiddenRole,
  };
}

function hipsY(l: Landmark[]): number | null {
  const lh = reliable(l, LM.leftHip, 0.3), rh = reliable(l, LM.rightHip, 0.3);
  if (lh && rh) return Math.max(lh.y, rh.y);
  return (lh ?? rh)?.y ?? null;
}

function bodyCentreX(l: Landmark[], framing: Framing): number | null {
  const lh = reliable(l, LM.leftHip, 0.3), rh = reliable(l, LM.rightHip, 0.3);
  const hip = lh && rh ? (lh.x + rh.x) / 2 : (lh ?? rh)?.x ?? null;
  if (framing !== "upper-body") return hip;
  const ls = reliable(l, LM.leftShoulder, 0.3), rs = reliable(l, LM.rightShoulder, 0.3);
  const sh = ls && rs ? (ls.x + rs.x) / 2 : (ls ?? rs)?.x ?? null;
  if (sh === null) return hip;
  return hip === null ? sh : (sh + hip) / 2;
}

export interface SetupState {
  /** Steadied issue list (an issue must persist ~0.5 s to show, so one bad frame doesn't nag). */
  issues: SetupIssue[];
  primary: SetupIssue | null;
  ready: boolean;
  /** 0–1 progress through the "hold still, all good" period. */
  progress: number;
  bodyHeight: number | null;
  maxShoulderWidth: number | null;
  detectedTargetDir: 1 | -1 | null;
  centreX: number | null;
  hiddenRole: JointRole | null;
}

/** Follows setup over time and calibrates body size / shoulder width once things look good. */
export class SetupTracker {
  private goodSince: number | null = null;
  private issueSince = new Map<SetupIssue, number>();
  private bh: number[] = [];
  private sw: number[] = [];
  private dirVotes: number[] = [];
  private readyFlag = false;

  constructor(
    private ctx: LiveContext,
    private readonly opts: SetupOptions & { persistMs?: number },
  ) {}

  setContext(ctx: LiveContext): void {
    this.ctx = ctx;
  }

  step(l: Landmark[] | null, t: number): SetupState {
    const r = evaluateSetupFrame(l, this.ctx, this.opts);
    const persist = this.opts.persistMs ?? 500;
    for (const i of r.issues) if (!this.issueSince.has(i)) this.issueSince.set(i, t);
    for (const i of [...this.issueSince.keys()]) if (!r.issues.includes(i)) this.issueSince.delete(i);
    const steady = r.issues.filter((i) => t - (this.issueSince.get(i) ?? t) >= persist || i === "no-person");
    steady.sort((a, b) => SETUP_ISSUE_ORDER.indexOf(a) - SETUP_ISSUE_ORDER.indexOf(b));

    // A target-side mismatch is only a warning: the model can swap left/right, so it must not
    // block setup forever. Everything else must be clear.
    if (r.issues.every((i) => i === "target-mismatch")) {
      if (this.goodSince === null) this.goodSince = t;
      if (r.bodyHeight) this.bh.push(r.bodyHeight);
      if (r.shoulderWidth) this.sw.push(r.shoulderWidth);
    } else {
      this.goodSince = null;
    }
    if (r.detectedTargetDir) this.dirVotes.push(r.detectedTargetDir);
    if (this.dirVotes.length > 30) this.dirVotes.shift();
    if (this.bh.length > 90) this.bh.shift();
    if (this.sw.length > 90) this.sw.shift();
    const good = this.goodSince === null ? 0 : t - this.goodSince;
    if (good >= SETUP_PARAMS.goodForMs) this.readyFlag = true;
    const votes = this.dirVotes.reduce((s, v) => s + v, 0);
    return {
      issues: steady,
      primary: steady[0] ?? null,
      ready: this.readyFlag,
      progress: Math.min(1, good / SETUP_PARAMS.goodForMs),
      bodyHeight: median(this.bh),
      maxShoulderWidth: this.sw.length ? percentile(this.sw, 0.9) : null,
      detectedTargetDir: Math.abs(votes) >= 5 ? (votes > 0 ? 1 : -1) : null,
      centreX: r.centreX,
      hiddenRole: r.hiddenRole,
    };
  }

  /** Start over (e.g. after the camera moved). */
  reset(): void {
    this.goodSince = null;
    this.issueSince.clear();
    this.bh = [];
    this.sw = [];
    this.dirVotes = [];
    this.readyFlag = false;
  }
}

function percentile(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
}

/**
 * Which way the person faces relative to the camera, from the raw image: a person facing the
 * camera has their LEFT shoulder on the image's RIGHT. "unclear" when side-on.
 * Used only to phrase "step to your left/right"; never for measurements.
 */
export function facing(l: Landmark[] | null, aspect: number): "toward" | "away" | "unclear" {
  const ls = reliable(l, LM.leftShoulder), rs = reliable(l, LM.rightShoulder), n = reliable(l, LM.nose);
  if (!ls || !rs) return "unclear";
  const bh = frameBodyHeight(l, aspect) ?? frameBodyScale(l, aspect, "upper-body") ?? 0.6;
  const d = ((ls.x - rs.x) * aspect) / bh;
  if (Math.abs(d) < 0.1) return "unclear";
  if (d > 0) return n && n.visibility > 0.7 ? "toward" : "unclear";
  return "away";
}
