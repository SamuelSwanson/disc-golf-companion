/**
 * Builds rule triggers from the ideal-positions table (src/core/measurements/idealRanges.ts), so
 * coaching thresholds live in one place.
 *
 * `fireWhen`:
 *  - "leaves-target": fires as soon as the value is outside the TARGET band (used where the owner's
 *    own definition is the target edge, e.g. shoulder collapse below ~90° in the power pocket);
 *  - "fault": fires only outside the WATCH band (the usual choice: the watch band is the "worth a
 *    look" margin and doesn't produce a finding on its own).
 * `side` picks the low or high edge; it can be left out when the band has only one edge.
 */
import type { MeasurementId } from "../measurements/catalog";
import { IDEAL_RANGES, type IdealKey, type IdealRange } from "../measurements/idealRanges";
import type { RuleTrigger } from "./ruleTypes";

export type FireWhen = "leaves-target" | "fault";

export function idealTrigger(key: IdealKey, measurementId: MeasurementId, fireWhen: FireWhen, side?: "low" | "high"): RuleTrigger {
  const r: IdealRange = IDEAL_RANGES[key];
  if (!(r.measurementIds as readonly string[]).includes(measurementId)) throw new Error(`Ideal range "${key}" does not judge "${measurementId}".`);
  const band = fireWhen === "leaves-target" ? r.target : r.watch;
  const s = side ?? (band.min !== undefined && band.max === undefined ? "low" : band.max !== undefined && band.min === undefined ? "high" : null);
  if (s === null) throw new Error(`Ideal range "${key}" has two edges — say which side the trigger uses.`);
  const edge = s === "low" ? band.min : band.max;
  if (edge === undefined) throw new Error(`Ideal range "${key}" has no ${s} edge in its ${fireWhen === "leaves-target" ? "target" : "watch"} band.`);
  const percent = r.unit === "ratio" ? { percent: true } : {};
  return s === "low" ? { measurementId, below: edge, scale: r.scale, ideal: key, ...percent } : { measurementId, above: edge, scale: r.scale, ideal: key, ...percent };
}
