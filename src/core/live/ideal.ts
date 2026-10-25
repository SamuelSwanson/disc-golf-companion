/**
 * Live thresholds from the ideal-positions table (src/core/measurements/idealRanges.ts), so live
 * cues and video analysis agree on what "on target" means.
 *
 * A check opts in with `idealRangeId`. Then, for each session:
 *  - green (pass)  = inside the range's TARGET band,
 *  - amber (warn)  = inside its WATCH band but outside the target,
 *  - red (fail)    = outside the watch band.
 * The check's own `pass` / `warnMargin` are only a FALLBACK, used when the player's throwing style
 * isn't covered by the range (e.g. a backhand-only range in a forehand session).
 *
 * View notes are respected: a view the range doesn't list is rejected by the validator, and on a
 * view the range marks "rough" a value outside the watch band is shown amber, never red (the coach
 * doesn't call a fault it can only roughly see).
 */
import { IDEAL_RANGES, inBand, rangeForStyle, type Band, type IdealRange } from "../measurements/idealRanges";
import type { CameraView, ThrowStyle } from "../pose/types";
import type { CheckStatus, LiveCheckSpec, LiveUnit, LiveView } from "./types";
import type { Direction } from "./classify";

/** Live camera position → the video-analysis view whose notes apply. */
export const LIVE_TO_CAMERA_VIEW: Record<LiveView, CameraView> = { side: "side", rear: "rear", front: "front-oblique" };

/** The range unit that matches each live unit (null = no range uses it). */
const RANGE_UNIT: Partial<Record<LiveUnit, IdealRange["unit"]>> = { deg: "deg", ms: "ms", ratio: "ratio", bh: "bodyHeights" };

export function getIdealRange(id: string): IdealRange | undefined {
  return Object.prototype.hasOwnProperty.call(IDEAL_RANGES, id) ? (IDEAL_RANGES as Record<string, IdealRange>)[id] : undefined;
}

/** True when a live unit and a range unit measure the same thing. */
export function unitsMatch(live: LiveUnit, range: IdealRange["unit"]): boolean {
  return RANGE_UNIT[live] === range;
}

/** Thresholds for one check in one session (what classify() needs). */
export interface CheckThresholds {
  pass: Band;
  warnMargin: number;
  /** When set (from an ideal range), amber = inside this band; replaces warnMargin. */
  watch?: Band;
  /** The range marks this view "rough": red is shown as amber. */
  rough?: boolean;
}

/** A check with its session thresholds filled in. */
export type ResolvedCheck = LiveCheckSpec & {
  watch?: Band;
  rough?: boolean;
  /** Set when the thresholds came from an ideal range. */
  idealKey?: string;
};

/**
 * Fills in a check's thresholds for this style and view. Checks without `idealRangeId`, or whose
 * range doesn't cover the style or view, keep their own numbers.
 */
export function resolveLiveCheck(c: LiveCheckSpec, style: ThrowStyle, view: LiveView): ResolvedCheck {
  if (!c.idealRangeId) return c;
  // A style-specific sibling range (same measurement) counts too, e.g. the forehand hip timing.
  const base = getIdealRange(c.idealRangeId);
  const r = base && rangeForStyle(base, style);
  if (!r) return c;
  const note = r.views[LIVE_TO_CAMERA_VIEW[view]];
  if (!note) return c;
  return { ...c, pass: { ...r.target }, watch: { ...r.watch }, rough: note.visibility === "rough", idealKey: r.key };
}

/**
 * Classifies a value with ideal-range bands. Used by classify() when `watch` is set.
 */
export function classifyBands(value: number, target: Band, watch: Band, rough = false): { status: CheckStatus; direction: Direction } {
  if (inBand(target, value)) return { status: "pass", direction: null };
  const direction: Direction = target.min !== undefined && value < target.min ? "below" : "above";
  if (inBand(watch, value)) return { status: "warn", direction };
  return { status: rough ? "warn" : "fail", direction };
}
