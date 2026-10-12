import type { ThrowEventType } from "../events/types";
import type { MeasurementId } from "../measurements/catalog";
import type { CameraView, ThrowStyle } from "../pose/types";

/**
 * A coaching rule is DATA: which measurements/events it needs, where it applies, a declarative
 * trigger, and wording for each interpretation-confidence level. The engine (engine.ts) is generic.
 *
 * NOTE: every threshold in a rule is a PLACEHOLDER HEURISTIC chosen by hand for the MVP. None is a
 * validated norm. Thresholds must be revisited once real labelled clips exist.
 */
export interface RuleTrigger {
  measurementId: MeasurementId;
  /** Fires when value > above. */
  above?: number;
  /** Fires when value < below. */
  below?: number;
  /**
   * Typical size of a meaningful difference in the measurement's unit. Used only to rank how far
   * past the threshold a value is (severity), so rules with different units can be compared.
   */
  scale: number;
}

export interface CoachingRule {
  id: string;
  title: string;
  /**
   * "direct" = describes what the video shows (e.g. "the plant foot slid"); may reach "supported".
   * "technique" = a causal / technique interpretation; capped at "possible" for a single throw.
   */
  claimType: "direct" | "technique";
  /** Measurements that must ALL be present and usable. The first trigger(s) come from these. */
  requiredMeasurements: MeasurementId[];
  /**
   * Measurements a trigger may use when they are usable, without being required (e.g. a
   * "smallest during the pull" value that backs up the main one). Used as evidence only when
   * their trigger fires.
   */
  optionalMeasurements?: MeasurementId[];
  /** Events that must be marked/detected, used for "mark X to get Y" limitations. */
  requiredEvents: ThrowEventType[];
  styles: ThrowStyle[];
  views: CameraView[];
  /** Shown as a limitation when the clip's view isn't in `views`. */
  viewHint: string;
  /** ALL triggers must fire (default), or with triggerMode "any", at least one usable trigger. */
  triggers: RuleTrigger[];
  triggerMode?: "all" | "any";
  /** Higher = shown first when confidence ties. 1–10. */
  priority: number;
  /**
   * Wording per confidence level. Placeholders: {value} (formatted first trigger value),
   * {value2} (second trigger's value, or "not measured"), {label} (measurement label). Direct rules must provide `supported`.
   */
  wording: {
    supported?: string;
    possible: string;
    insufficient: string;
  };
  /** Appended to every explanation, e.g. "This video does not establish that this caused lower distance." */
  caveat?: string;
  /** Extra caveat appended (at every confidence level) when the clip was filmed from this view. */
  viewCaveats?: Partial<Record<CameraView, string>>;
  /** Candidate drills in preference order; filtered by throwing style at run time. */
  drillIds: string[];
  why: string;
  followUpCheck: string;
  /** Display the first trigger value as a percentage (for ratios like detection rate). */
  displayAsPercent?: boolean;
}
