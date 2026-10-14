import type { ThrowEventType } from "../events/types";
import type { MeasurementId } from "../measurements/catalog";
import type { IdealKey } from "../measurements/idealRanges";
import type { CameraView, ThrowStyle } from "../pose/types";

/**
 * A coaching rule is DATA: which measurements/events it needs, where it applies, a declarative
 * trigger, and wording for each interpretation-confidence level. The engine (engine.ts) is generic.
 *
 * NOTE: every threshold in a rule is a PLACEHOLDER HEURISTIC chosen by hand for the MVP. None is a
 * validated norm. Thresholds must be revisited once real labelled clips exist. They live in ONE
 * place — src/core/measurements/idealRanges.ts — and rules build triggers with `idealTrigger`.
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
  /**
   * The ideal range (idealRanges.ts) the threshold was taken from. Set by `idealTrigger`; the engine
   * uses it to show the app's target next to the value, and a test checks the number matches.
   */
  ideal?: IdealKey;
  /** Show this trigger's value as a percentage (shares of frames). idealTrigger sets it for "ratio" ranges. */
  percent?: boolean;
}

/**
 * A MULTI-FRAME version of a rule. The engine evaluates it INSTEAD of the rule's single-frame
 * triggers when its required (window) measurements are usable and either the single-frame value is
 * unusable or one of `anchorEvents` (the events the single-frame value is read at) is missing,
 * only estimated, or detected with low confidence. Everything not given here comes from the rule.
 */
export interface WindowVariant {
  anchorEvents: ThrowEventType[];
  requiredMeasurements: MeasurementId[];
  optionalMeasurements?: MeasurementId[];
  requiredEvents: ThrowEventType[];
  triggers: RuleTrigger[];
  triggerMode?: "all" | "any";
  wording: CoachingRule["wording"];
  /** Plain words for the window, e.g. "the late part of the pull". */
  windowWords: string;
  followUpCheck?: string;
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
  /**
   * Timing rules: only conclude when the value is past the threshold by MORE than the measurement's
   * ± uncertainty (Measurement.uncertaintyMs). Otherwise the observation is "insufficient evidence"
   * ("too close to call at this frame rate").
   */
  needsMarginBeyondUncertainty?: boolean;
  /** Display the first trigger value as a percentage (for ratios like detection rate). */
  displayAsPercent?: boolean;
  /** Multi-frame alternative, preferred when the single-frame event is unreliable (see WindowVariant). */
  windowVariant?: WindowVariant;
}
