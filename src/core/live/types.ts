/**
 * Live Coach — shared types for the camera + voice guided drills.
 *
 * Everything in src/core/live is plain TypeScript (no browser APIs) so it can be unit-tested with
 * synthetic landmarks. The browser side (camera, pose model, speech, drawing) lives in
 * src/features/live-coach and only feeds frames in and reads results out.
 *
 * COORDINATES: landmarks are MediaPipe normalized image coordinates of the RAW camera frame
 * (x right, y down, 0–1). The front-camera preview is mirrored on screen only; nothing here is
 * ever mirrored, so left/right logic stays anatomical.
 *
 * How to write a script with these types: docs/LIVE-COACH-AUTHORING.md.
 *
 * ⚠ Every threshold used with these types is a hand-picked placeholder. Nothing here has been
 * checked against labelled clips yet, and every number is a 2D estimate of a 3D movement.
 */
import type { Handedness, ThrowStyle } from "../pose/types";

/** Camera positions a live drill can use. */
export const LIVE_VIEWS = ["side", "rear", "front"] as const;
export type LiveView = (typeof LIVE_VIEWS)[number];

/**
 * How much of the body the camera must show for a view.
 * - full-body: head to feet.
 * - upper-body: head to hips (ideally mid-thigh). Use when the legs don't matter (power pocket,
 *   arm path); the person can stand closer, so the arm looks bigger and tracks better.
 * - lower-body: hips to feet (plant foot, knee, stance width, steps).
 * A check may only use landmarks its view's framing includes (see framing.ts).
 */
export const FRAMINGS = ["full-body", "upper-body", "lower-body"] as const;
export type Framing = (typeof FRAMINGS)[number];

/**
 * - hold: get into a position and hold it (continuous live cues while holding).
 * - slow-rep: slow-motion reps (continuous live cues during the rep).
 * - full-speed-rep: real-speed reps; ONE short cue right after each rep (mid-throw cues are useless).
 * - workout-rep: counted fitness reps; the count plus at most one short cue after each rep.
 * - sequence: the coach calls each step of a movement and waits for the body to do it before
 *   calling the next (see SequenceSpec and sequence.ts).
 */
export const REP_TYPES = ["hold", "slow-rep", "full-speed-rep", "workout-rep", "sequence"] as const;
export type RepType = (typeof REP_TYPES)[number];

/** Sequence tempo. At game speed the coach only calls the first step and gives feedback after. */
export const TEMPOS = ["slow", "medium", "game"] as const;
export type Tempo = (typeof TEMPOS)[number];

// ---------------------------------------------------------------------------------------------
// Per-frame values ("sources")
// ---------------------------------------------------------------------------------------------

/**
 * Named per-frame measurements (see metrics.ts for exact definitions).
 * Units: deg = degrees, bh = body-heights (nose → ankles distance, or its equivalent from the
 * torso / leg length when the feet or head aren't in the picture), ratio = unitless.
 */
export const LIVE_METRIC_IDS = [
  "shoulder-arm-angle",
  "arm-torso-angle",
  "plant-foot-direction",
  "plant-knee-angle",
  "plant-knee-ahead",
  "knee-angle",
  "trunk-lean",
  "knee-width-ratio",
  // Lines and angles held through the throw (rear-view drills). See the end of metrics.ts.
  "disc-line",
  "facing-target",
  "shoulder-tilt",
  "head-ahead-of-plant",
  "wrist-roll",
] as const;
export type LiveMetricId = (typeof LIVE_METRIC_IDS)[number];

/** Named per-frame signals mostly used to detect reps and sequence steps (see metrics.ts). */
export const LIVE_SIGNAL_IDS = ["hand-forward", "stride-width", "shoulder-width", "hip-width", "knee-angle", "hip-position"] as const;
export type LiveSignalId = (typeof LIVE_SIGNAL_IDS)[number];

/** Every named source. */
export const LIVE_SOURCE_IDS = [...new Set<string>([...LIVE_METRIC_IDS, ...LIVE_SIGNAL_IDS])] as (LiveMetricId | LiveSignalId)[];
export type LiveSourceId = LiveMetricId | LiveSignalId;

/** Body points by role. throw/off = throwing / other arm; plant/trail = plant / other leg. */
export const JOINT_SIDES = ["throw", "off", "plant", "trail", "left", "right"] as const;
export const JOINT_PARTS = ["shoulder", "elbow", "wrist", "hip", "knee", "ankle", "heel", "toe"] as const;
export type JointSide = (typeof JOINT_SIDES)[number];
export type JointPart = (typeof JOINT_PARTS)[number];
export type JointRole = "nose" | `${JointSide}-${JointPart}`;
export const JOINT_ROLES: JointRole[] = ["nose", ...JOINT_SIDES.flatMap((s) => JOINT_PARTS.map((p) => `${s}-${p}` as JointRole))];

/** A generic joint angle: the interior angle at the middle point, 0–180°. */
export interface AngleSource {
  angle: [JointRole, JointRole, JointRole];
}

/** Anything that gives one number per frame. */
export type SourceRef = LiveSourceId | AngleSource;

/** Optional transform of a source: its rate of change per second (abs-rate = speed, any direction). */
export type SourceTransform = "rate" | "abs-rate";

export function isAngleSource(s: SourceRef): s is AngleSource {
  return typeof s === "object" && s !== null && "angle" in s;
}
export function sourceKey(s: SourceRef): string {
  return isAngleSource(s) ? `angle:${s.angle.join(",")}` : s;
}

export type LiveUnit = "deg" | "bh" | "ratio" | "ms" | "deg/s" | "bh/s" | "count";
export const SOURCE_UNITS: Record<LiveSourceId, LiveUnit> = {
  "shoulder-arm-angle": "deg",
  "arm-torso-angle": "deg",
  "plant-foot-direction": "deg",
  "plant-knee-angle": "deg",
  "plant-knee-ahead": "bh",
  "knee-angle": "deg",
  "trunk-lean": "deg",
  "knee-width-ratio": "ratio",
  "disc-line": "bh",
  "facing-target": "deg",
  "shoulder-tilt": "deg",
  "head-ahead-of-plant": "bh",
  "wrist-roll": "deg",
  "hand-forward": "bh",
  "stride-width": "bh",
  "shoulder-width": "bh",
  "hip-width": "bh",
  "hip-position": "bh",
};
export function sourceUnit(s: SourceRef, transform?: SourceTransform): LiveUnit {
  const u = isAngleSource(s) ? "deg" : SOURCE_UNITS[s];
  if (!transform) return u;
  return u === "deg" ? "deg/s" : "bh/s";
}

/** Views in which each named source can be computed at all (content may restrict further, never widen). */
export const SOURCE_VIEWS: Record<LiveSourceId, readonly LiveView[]> = {
  // Rear: the pocket angles lie in the body's front plane, which a rear camera sees face-on once the
  // back turns toward it. The metric refuses while the shoulders still look edge-on (metrics.ts).
  "shoulder-arm-angle": ["side", "rear"],
  "arm-torso-angle": ["side", "rear"],
  "plant-foot-direction": ["rear", "front"],
  "plant-knee-angle": ["side"],
  "plant-knee-ahead": ["side"],
  "knee-angle": ["side", "front", "rear"],
  "trunk-lean": ["side"],
  "knee-width-ratio": ["front", "rear"],
  "disc-line": ["rear"],
  "facing-target": ["side", "rear", "front"],
  "shoulder-tilt": ["side", "rear", "front"],
  "head-ahead-of-plant": ["side"],
  "wrist-roll": ["side", "rear", "front"],
  "hand-forward": ["side"],
  "stride-width": ["side", "front", "rear"],
  "shoulder-width": ["side", "front", "rear"],
  "hip-width": ["side", "front", "rear"],
  "hip-position": ["side", "front", "rear"],
};
/** @deprecated name kept for older imports. */
export const METRIC_VIEWS = SOURCE_VIEWS;

/** Sources that need the target side (side view only). */
export const SOURCES_NEEDING_TARGET: readonly LiveSourceId[] = ["hand-forward", "plant-knee-ahead", "head-ahead-of-plant"];

/**
 * Sources read from a few small, easily confused points: LOW CONFIDENCE. Use them only for gentle
 * cues, never to detect reps or sequence steps, and list their checks after all the others
 * (validate.ts enforces both). wrist-roll comes from the pose model's coarse hand points.
 */
export const LOW_CONFIDENCE_SOURCES: readonly LiveSourceId[] = ["wrist-roll"];

// ---------------------------------------------------------------------------------------------
// Sub-events and windows
// ---------------------------------------------------------------------------------------------

/**
 * Moments found in the frames of one rep (see events.ts). `step:<id>` is the moment a sequence
 * step was reached.
 * - rep-start / rep-end: the rep's boundaries.
 * - plant: plant foot lands and stays still (the landing closest to the hip turn, if any).
 * - hip-turn-start / shoulder-turn-start: the hip / shoulder line starts to turn quickly.
 * - reach-back: the throwing hand furthest back (side view, needs the target side).
 * - last-foot-strike: the last time either foot landed.
 */
export const LIVE_EVENT_IDS = ["rep-start", "rep-end", "plant", "hip-turn-start", "shoulder-turn-start", "reach-back", "last-foot-strike"] as const;
export type LiveEventId = (typeof LIVE_EVENT_IDS)[number];
export type EventRef = LiveEventId | `step:${string}`;

/** Which frames a check looks at. Default: the whole rep. Offsets move the edges (ms, + = later). */
export interface CheckWindow {
  from?: EventRef;
  to?: EventRef;
  startOffsetMs?: number;
  endOffsetMs?: number;
}

// ---------------------------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------------------------

export type Aggregate = "min" | "max" | "median" | "mean" | "range";

/**
 * What a check measures over its window of frames (checks.ts). The resulting single number is
 * compared with `pass`.
 * - value: a per-frame source combined over the window (min / max / median / mean / range).
 * - held: the longest time (ms) the source stayed inside `inRange` without a break.
 * - steps: how many times a foot landed (count).
 * - sway: how much a body point moved, 5th–95th percentile spread (bh). Balance / stillness.
 * - gap: time from one sub-event to another (ms). Negative = the second came first.
 * - rate: the fastest the hip or shoulder line widened (or narrowed), bh per second.
 */
export type CheckMeasure =
  | { kind: "value"; source: SourceRef; aggregate: Aggregate }
  | { kind: "held"; source: SourceRef; inRange: { min?: number; max?: number } }
  | { kind: "steps"; foot: "any" | "plant" | "trail" }
  | { kind: "sway"; point: "hip-mid" | "shoulder-mid" | "head"; axis: "x" | "y" | "both" }
  | { kind: "gap"; from: EventRef; to: EventRef }
  | { kind: "rate"; line: "hip" | "shoulder"; direction: "widen" | "narrow" };
export type CheckKind = CheckMeasure["kind"];

export interface LiveCheckCues {
  /** Said when the value is below `pass.min`. */
  belowMin?: string[];
  /** Said when the value is above `pass.max`. */
  aboveMax?: string[];
  /** Occasional praise when it passes. */
  pass: string[];
  /** Said once when a fault that was cued is fixed. */
  fixed: string;
  /** Said (rarely) when the camera can't see this check reliably. */
  cantSee: string;
}

export interface LiveCheckSpec {
  id: string;
  /** Short on-screen label, e.g. "Elbow ahead of chest line". */
  label: string;
  /** One sentence: what it measures and why it's (or isn't) visible from the chosen views. */
  measures: string;
  measure: CheckMeasure;
  /** Frames to judge. Default: the whole rep (or, for a check attached to a sequence step, that step). */
  window?: CheckWindow;
  pass: { min?: number; max?: number };
  /** Width of the amber "close" band just outside the pass range (same unit as the value). */
  warnMargin: number;
  views: LiveView[];
  cues: LiveCheckCues;
  /** Suggested drill when this is the most common fault. */
  tryDrillId?: string;
  /**
   * Take the thresholds from this IDEAL_RANGES entry (src/core/measurements/idealRanges.ts):
   * green = its target band, amber = its watch band, red = outside. `pass` / `warnMargin` are
   * then only the fallback for a throwing style the range doesn't cover. See ideal.ts.
   */
  idealRangeId?: string;
  /**
   * Coached-sequence drills: judge this check only at these tempos (free reps always judge it).
   * Default: every tempo, except that a timing ("gap") check spanning more than one called step is
   * skipped at slow tempo, where the coach's own pause between calls sits inside the gap.
   */
  tempos?: Tempo[];
  /** Coached-sequence drills: different limits at some tempos (replacing pass / warnMargin and any ideal range). */
  tempoPass?: Partial<Record<Tempo, { pass: { min?: number; max?: number }; warnMargin: number }>>;
}

/**
 * True for checks with a live per-frame value (shown and cued during hold / slow reps). All
 * other checks look at a window of frames and are judged when the rep (or step) ends.
 */
export function isLiveCheck(c: Pick<LiveCheckSpec, "measure" | "window">): boolean {
  return c.measure.kind === "value" && c.window === undefined;
}

export function checkUnit(m: CheckMeasure): LiveUnit {
  switch (m.kind) {
    case "value":
      return sourceUnit(m.source);
    case "held":
    case "gap":
      return "ms";
    case "steps":
      return "count";
    case "sway":
      return "bh";
    case "rate":
      return "bh/s";
  }
}

// ---------------------------------------------------------------------------------------------
// Reps and sequences
// ---------------------------------------------------------------------------------------------

/**
 * How a rep is detected from one signal, with hysteresis so it never double-counts:
 * 1. ARM: the signal must first reach the arm zone (`armBelow` / `armAbove`; none = always armed).
 * 2. ACTIVE: it then enters the active band [`activeMin`, `activeMax`].
 * 3. It counts when it leaves the band widened by `exitMargin` after at least `minActiveMs`
 *    — or, with `holdMs`, as soon as it has stayed in the band that long.
 * 4. The next rep needs the arm zone again.
 */
export interface RepSpec {
  signal: SourceRef;
  /** Use the signal's rate of change instead (e.g. abs-rate of hip-position = travel speed). */
  transform?: SourceTransform;
  armBelow?: number;
  armAbove?: number;
  activeMin?: number;
  activeMax?: number;
  exitMargin: number;
  minActiveMs: number;
  holdMs?: number;
}

/**
 * A pose condition with hysteresis: it turns ON when the value is inside [min, max] and only
 * turns OFF again once it is outside the range widened by `hysteresis`. It is "reached" once it
 * has been ON for `holdMs`.
 */
export interface PoseCondition {
  source: SourceRef;
  transform?: SourceTransform;
  min?: number;
  max?: number;
  hysteresis: number;
  holdMs?: number;
}

export interface SequenceStepSpec {
  id: string;
  /** Called out to start this step. Keep it to a few words: speech has latency. */
  cue: string;
  /** Gentle re-cue when the step isn't seen in time (defaults to `cue`). */
  reCue?: string;
  /** When the body has done this step. */
  detect: PoseCondition;
  /**
   * The same step seen from another camera: a detector per view, used instead of `detect` in that
   * view (e.g. from behind, the hips widen as they open instead of narrowing). The step's id, calls
   * and checks stay the same, so `step:<id>` events mean the same moment in every view. See
   * sequenceForView in sequence.ts.
   */
  detectByView?: Partial<Record<LiveView, PoseCondition>>;
  /** How long to wait (after the cue has been said) before re-cueing. */
  timeoutMs: number;
  /** Checks judged over this step (from the previous step to this one). */
  checks?: string[];
  /**
   * A position you only pass through (e.g. full reach-back, which lasts a split second): the next
   * call follows straight away, with no tempo pause after this step. Default false.
   */
  passThrough?: boolean;
}

export interface SequenceSpec {
  steps: SequenceStepSpec[];
  /** Start position to be in before step 1 is called (none = just be in the picture and still). */
  ready?: PoseCondition;
  /** Spoken once when waiting for the start position, e.g. "Set up side-on". */
  readyCue?: string;
  /** Per-view start position, used instead of `ready` in that view. */
  readyByView?: Partial<Record<LiveView, PoseCondition>>;
  /** Per-view ready cue, used instead of `readyCue` in that view. */
  readyCueByView?: Partial<Record<LiveView, string>>;
  /** Pause after the feedback before the next rep is called (ms). */
  restMs: number;
  defaultTempo: Tempo;
}

export interface LiveViewSpec {
  view: LiveView;
  /** How much of the body this view needs (default full-body). */
  framing?: Framing;
  /** Extra points setup must see clearly (on top of what the checks need). */
  requiredLandmarks?: JointRole[];
  repTarget: number;
  /** Where to put the phone for this drill and view (shown + spoken). */
  placement: string;
  /** Spoken instructions before the reps start. */
  instructions: string;
  /** Rep detection (not used by sequence drills). */
  rep?: RepSpec;
  /** True when the checks need to know which way the target is (side view). */
  needsTarget: boolean;
}

export interface LiveScript {
  repType: RepType;
  /** Short spoken intro. */
  intro: string;
  /** One spoken safety line. */
  safety: string;
  /** Honest statement of what the camera can and can't judge in this drill. */
  limits: string;
  /** Recommended order: the first view is the most useful. */
  views: LiveViewSpec[];
  /** In priority order: when several fail, the first one is cued. */
  checks: LiveCheckSpec[];
  /** Required when repType is "sequence". */
  sequence?: SequenceSpec;
  /** Suggested next drill when nothing stands out. */
  nextDrillId?: string;
}

export function viewFraming(v: Pick<LiveViewSpec, "framing">): Framing {
  return v.framing ?? "full-body";
}

/** What the per-frame maths needs to know about the session. */
export interface LiveContext {
  style: ThrowStyle;
  handedness: Handedness;
  view: LiveView;
  /** How much of the body is in the picture; decides how body size is measured. */
  framing: Framing;
  /** Video width ÷ height. */
  aspect: number;
  /** Side view: raw-image x direction toward the target (+1 = image-right). Null when unknown/not needed. */
  targetDir: 1 | -1 | null;
  /** Calibrated body-height proxy (image heights), from setup. */
  bodyHeight: number | null;
  /** Widest the shoulders looked while facing the camera (body-heights), learned during setup. */
  maxShoulderWidth: number | null;
}

export type CheckStatus = "pass" | "warn" | "fail" | "unknown";

/** Why a value couldn't be produced. Mapped to plain-language text in the UI. */
export type BlockReason =
  | "not-visible"
  | "turned"
  | "arm-toward-camera"
  | "no-target"
  | "no-scale"
  | "wrong-view"
  | "out-of-frame"
  | "direction-unclear"
  | "fps-too-low"
  | "no-plant"
  | "no-hip-turn"
  | "no-event"
  | "too-noisy"
  | "too-short"
  /** Not judged at this coached tempo (see LiveCheckSpec.tempos). */
  | "tempo";

export interface MetricValue {
  value: number | null;
  reason?: BlockReason;
}
