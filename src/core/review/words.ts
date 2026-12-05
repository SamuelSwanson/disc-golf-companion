/**
 * The plain-language wording of the review: how a measurement's value, its ideal band and its quality
 * are put into words. Pure text functions, no state; the review builder (build.ts) picks what to show.
 */
import { describeBands, describeTarget, IDEAL_RANGES, idealFor, rangeForStyle, VERDICT_WORDS, classifyIdeal, type Band, type IdealRange } from "../measurements/idealRanges";
import { isProvisionalTarget } from "../measurements/idealWords";
import type { Measurement, Quality } from "../measurements/types";
import { WINDOW_PARAMS } from "../measurements/windows";
import type { ThrowStyle } from "../pose/types";

export const CONFIDENCE_WORDS: Record<"high" | "moderate" | "low", string> = {
  high: "high confidence",
  moderate: "medium confidence",
  low: "low confidence",
};

function qualitySuffix(q: Quality): string {
  if (q === "moderate") return " Medium confidence.";
  if (q === "low") return " Low confidence — treat it as a rough guess.";
  return "";
}

/**
 * Hold times up to this are described as "a split second" on the review card: the edge of the
 * reach-back-hold TARGET band in the ideal-positions table. The words follow the same bands as the
 * "App target" sentence, so one hold never reads "a split second" and "outside the target" at once.
 */
export const REACH_BACK_SPLIT_SECOND_MS: number = IDEAL_RANGES["reach-back-hold"].target.max ?? Number.POSITIVE_INFINITY;

/** " — a split second" (target band), " — a touch long" (watch band) or " — held too long" (fault). */
export function reachBackHoldWords(ms: number): string {
  const verdict = classifyIdeal(IDEAL_RANGES["reach-back-hold"], ms);
  return verdict === "target" ? " — a split second" : verdict === "watch" ? " — a touch long" : " — held too long";
}

/**
 * Plain words for a plant-foot angle to the target line (90° = perpendicular), from where the value
 * sits in the plant-foot-angle range (target = perpendicular to slightly closed).
 */
export function footAngleWords(v: number): string {
  const r: IdealRange = IDEAL_RANGES["plant-foot-angle"];
  const verdict = classifyIdeal(r, v);
  const perpendicular = 90;
  if (verdict === "target")
    return Math.abs(v - perpendicular) <= r.scale ? "roughly perpendicular" : "toe turned slightly away from the target (slightly closed)";
  if (v < perpendicular) return verdict === "watch" ? "toe turned a little toward the target (slightly open)" : "toe turned toward the target (open)";
  return verdict === "watch" ? "toe turned away from the target (closed)" : "toe turned well away from the target (very closed)";
}

const pctHeight = (v: number) => `${Math.round(Math.abs(v) * 100)}% of your height`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
/** Length of the brace window (plant → this), from the window measurements' settings. */
const BRACE_MS = Math.round(WINDOW_PARAMS.braceWindowS * 1000);
/** The shoulder-arm-angle target (the owner's ~90°), from the ideal-positions table. */
const SA_TARGET_MIN = IDEAL_RANGES["shoulder-arm-angle"].target.min;
export const deg = (v: number) => `${Math.round(v)}°`;

/** Plain-language line for one measurement value (without the confidence suffix), or null to skip. */
function valueText(m: Measurement): string | null {
  const v = m.value;
  if (v === null || !Number.isFinite(v)) return null;
  switch (m.id) {
    case "elbow-angle-at-release":
      return `Elbow angle at release: about ${deg(v)} (as seen by the camera; 180° is a straight arm).`;
    case "max-elbow-extension":
      return `Straightest your elbow got before release: about ${deg(v)} (as seen by the camera).`;
    case "shoulder-arm-angle-power-pocket":
      return `Upper arm vs chest line: about ${deg(v)} (as seen by the camera).`;
    case "min-shoulder-arm-angle-pull":
      return `Smallest upper arm vs chest line angle during the pull: about ${deg(v)} (as seen by the camera).`;
    case "arm-torso-angle-power-pocket":
      return `Upper arm vs torso: about ${deg(v)} — a bigger angle means the elbow is further up and away from the body (as seen by the camera).`;
    case "min-arm-torso-angle-pull":
      return `Smallest upper arm vs torso angle during the pull: about ${deg(v)} (as seen by the camera).`;
    case "torso-lean-at-plant":
    case "torso-lean-at-release": {
      const when = m.id === "torso-lean-at-plant" ? "at plant" : "at release";
      if (Math.abs(v) < 3) return `Upper body ${when}: close to upright.`;
      return `Upper body ${when}: leaning about ${deg(Math.abs(v))} ${v > 0 ? "toward the target" : "back, away from the target"}.`;
    }
    case "plant-knee-angle-at-plant":
      return `Plant knee when your foot landed: about ${deg(v)} (180° is a straight leg).`;
    case "plant-knee-angle-at-release":
      return `Plant knee at release: about ${deg(v)} (180° is a straight leg).`;
    case "plant-knee-flex-change":
      if (Math.abs(v) < 3) return "Plant knee stayed about the same from plant to release.";
      return v < 0
        ? `Plant knee bent about ${deg(-v)} more between plant and release.`
        : `Plant knee straightened about ${deg(v)} between plant and release.`;
    case "stride-length":
      return `Last step: feet about ${pctHeight(v)} apart when you planted (estimate).`;
    case "plant-foot-drift":
      return `Plant foot moved about ${pctHeight(v)} between landing and release.`;
    case "head-drift":
      if (Math.abs(v) < 0.02) return "Head stayed roughly in place from plant to release.";
      return `Head moved about ${pctHeight(v)} ${v > 0 ? "toward the target" : "away from the target"} between plant and release.`;
    case "plant-foot-angle-at-plant":
      return `Plant foot about ${deg(v)} to the target line — ${footAngleWords(v)} (as seen by the camera).`;
    case "plant-foot-rotation-after-plant":
      if (Math.abs(v) < 5) return "Plant foot kept about the same direction from plant to release (as seen by the camera).";
      return `Plant foot turned about ${deg(Math.abs(v))} ${v > 0 ? "toward" : "away from"} the target between plant and release (as seen by the camera).`;
    case "reach-back-hold-time": {
      const r = m.frameRange;
      const frames = r && r[0] !== r[1] ? ` (frames ${r[0]}–${r[1]})` : r ? ` (frame ${r[0]})` : "";
      return `Full reach-back held for about ${Math.round(v)} ms${reachBackHoldWords(v)}${frames}.`;
    }
    case "reach-back-wrist-distance":
      return v > 0
        ? `Your throwing hand reached about ${pctHeight(v)} behind your hips.`
        : "Your throwing hand didn't get behind your hips (as seen by the camera).";
    case "interval-plant-to-pelvis-start":
      return timingLine(m, "Hips fired", "after your plant foot landed", "before your plant foot landed", "at about the same moment your plant foot landed");
    case "interval-reach-back-to-pelvis-start":
      return timingLine(m, "Hips fired", "after full reach-back", "before full reach-back", "at about the same moment as full reach-back");
    case "interval-pelvis-start-to-power-pocket":
      return v >= 0 ? `From hips fire to the power pocket: about ${Math.round(v)} ms${pm(m)}.` : `The power pocket came about ${Math.round(-v)} ms before the hips fired${pm(m)} — check both marks.`;
    case "interval-pelvis-to-torso-start":
      return timingLine(m, "Shoulders started turning", "after the hips", "before the hips", "at about the same moment as the hips");
    // ---- window (multi-frame) values
    case "hip-shoulder-separation-lag":
      return timingLine(m, "Over the whole turn, your shoulders turned", "after your hips", "before your hips", "at about the same moment as your hips");
    case "shoulder-arm-angle-pull-median":
      return `Upper arm vs chest line over the late pull: typically about ${deg(v)} (as seen by the camera).`;
    case "shoulder-arm-angle-pull-in-range":
      return `Upper arm at or past ${SA_TARGET_MIN !== undefined ? deg(SA_TARGET_MIN) : "the target angle"} to the chest line for ${pct(v)} of the late pull (as seen by the camera).`;
    case "arm-torso-angle-pull-median":
      return `Upper arm vs torso over the late pull: typically about ${deg(v)} (as seen by the camera).`;
    case "elbow-ahead-share-pull":
      return `Throwing elbow ahead of your chest (toward the target) for ${pct(v)} of the late pull.`;
    case "plant-foot-slide-early":
      return `Plant foot moved about ${pctHeight(v)} in the first ${BRACE_MS} ms after landing.`;
    case "plant-foot-turn-early":
      if (Math.abs(v) < 5) return `Plant foot kept about the same direction in the first ${BRACE_MS} ms after landing (as seen by the camera).`;
      return `Plant foot turned about ${deg(Math.abs(v))} ${v > 0 ? "toward" : "away from"} the target in the first ${BRACE_MS} ms after landing (as seen by the camera).`;
    case "plant-knee-give-early":
      if (Math.abs(v) < 3) return `Plant knee held its bend in the first ${BRACE_MS} ms after landing.`;
      return v < 0
        ? `Plant knee bent about ${deg(-v)} more in the first ${BRACE_MS} ms after landing.`
        : `Plant knee straightened about ${deg(v)} in the first ${BRACE_MS} ms after landing.`;
    case "head-sway-throw":
      return `From plant to release your head moved within a range of about ${pctHeight(v)}.`;
    case "follow-through-sway":
      return `While holding the finish your head swayed about ${pctHeight(v)}.`;
    default:
      // Other timing intervals and rotation proxies are left to the measurements table.
      return null;
  }
}

/** " (± 12 ms)" for a timing value with a known uncertainty. */
function pm(m: Measurement): string {
  return m.uncertaintyMs !== undefined && Number.isFinite(m.uncertaintyMs) ? ` (± ${Math.round(m.uncertaintyMs)} ms)` : "";
}

/**
 * One timing sentence: "<subject> about 40 ms <after|before> (± 6 ms)." A value within its own ±
 * uncertainty (or under 5 ms) reads as "at about the same moment" — the order can't be told apart.
 */
function timingLine(m: Measurement, subject: string, after: string, before: string, same: string): string {
  const v = m.value as number;
  const u = m.uncertaintyMs ?? 0;
  if (Math.abs(v) < 5 || Math.abs(v) <= u) return `${subject} ${same}${pm(m)}.`;
  return `${subject} about ${Math.round(Math.abs(v))} ms ${v > 0 ? after : before}${pm(m)}.`;
}

/**
 * Hip-timing intervals are signed; their bands read as "before / after" a reference moment.
 * `reversed`: + means the SUBJECT comes before the reference (power pocket − hips fire).
 */
const SIGNED_TIMING: Record<string, { subject: string; ref: string; reversed?: boolean }> = {
  "interval-plant-to-pelvis-start": { subject: "hips fire", ref: "plant" },
  "interval-reach-back-to-pelvis-start": { subject: "hips fire", ref: "full reach-back" },
  "interval-pelvis-start-to-power-pocket": { subject: "hips fire", ref: "the power pocket", reversed: true },
  "interval-pelvis-to-torso-start": { subject: "shoulders start turning", ref: "the hips" },
  "hip-shoulder-separation-lag": { subject: "shoulders turn", ref: "the hips" },
};

/** A signed ms band in before/after words, e.g. "from 20 ms before to 60 ms after plant". */
export function signedBandWords(b: Band, ref: string, reversed = false): string {
  const after = reversed ? "before" : "after";
  const before = reversed ? "after" : "before";
  const { min, max } = b;
  if (min !== undefined && max !== undefined) {
    if (min >= 0) return `${min} to ${max} ms ${after} ${ref}`;
    if (max <= 0) return `${-max} to ${-min} ms ${before} ${ref}`;
    return `from ${-min} ms ${before} to ${max} ms ${after} ${ref}`;
  }
  if (min !== undefined) return min > 0 ? `at least ${min} ms ${after} ${ref}` : min === 0 ? `at or ${after} ${ref}` : `no more than ${-min} ms ${before} ${ref}`;
  if (max !== undefined) return max > 0 ? `no more than ${max} ms ${after} ${ref}` : max === 0 ? `at or ${before} ${ref}` : `at least ${-max} ms ${before} ${ref}`;
  return "any time";
}

/**
 * The target sentence from the ideal-positions table (describeTarget) plus where this value sits.
 * Signed hip timing reads in before/after words with its watch band. Body-height values are stated
 * in % of height, like the value itself. Provisional targets say so.
 */
function idealSentence(m: Measurement, style: ThrowStyle): string {
  const v = m.value as number;
  const r = idealFor(m.id, style);
  if (!r) return "";
  const prov = isProvisionalTarget(r) ? " (provisional)" : "";
  const where = VERDICT_WORDS[classifyIdeal(r, v)];
  const signed = SIGNED_TIMING[m.id];
  // (The hips-fire card also lists all three bands of every hip-timing range: hipTimingBandLines.)
  if (signed && r.unit === "ms") return ` App target${prov}: ${signed.subject} ${signedBandWords(r.target, signed.ref, signed.reversed)} — this throw is ${where}.`;
  const target = r.unit === "bodyHeights" ? `${describeTarget({ ...r, unit: "ratio" })} of your height` : describeTarget(r);
  return ` App ${target}${prov} — ${where}.`;
}

export function keyValueLine(m: Measurement, style: ThrowStyle): string | null {
  const t = valueText(m);
  return t ? t + idealSentence(m, style) + qualitySuffix(m.quality) : null;
}

/** The hip-timing bands from the ideal-positions table (describeBands), one line each, for the hips-fire card (the style's own ranges). */
export function hipTimingBandLines(style: ThrowStyle = "backhand"): string[] {
  const keys = ["plant-to-hips-fire", "reach-back-to-hips-fire", "hips-fire-to-pocket", "hips-before-shoulders"] as const;
  return keys.map((k) => {
    const r: IdealRange = rangeForStyle(IDEAL_RANGES[k], style) ?? IDEAL_RANGES[k];
    const prov = isProvisionalTarget(r) ? " (provisional)" : r.source.edges === "provisional" ? " (watch / outside edges provisional)" : "";
    return `App hip timing — ${r.label}: ${describeBands(r)}${prov}.`;
  });
}

