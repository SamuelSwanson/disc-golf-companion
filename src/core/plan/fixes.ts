/** What the plan works on: the throw test's top fixes, with what their coaching rules know. */
import type { CoachingRule } from "../coaching/ruleTypes";
import type { PlanFix } from "./generate";

/** The measurements a rule reads (its window variant's too). */
export function ruleMeasurements(rule: CoachingRule): string[] {
  const w = rule.windowVariant;
  return [
    ...new Set([...rule.requiredMeasurements, ...(rule.optionalMeasurements ?? []), ...(w?.requiredMeasurements ?? []), ...(w?.optionalMeasurements ?? [])]),
  ];
}

/** Fixes for the plan, in the order given; ones whose rule is unknown are left out. */
export function planFixes(focus: readonly { ruleId: string; title: string }[], rules: readonly CoachingRule[]): PlanFix[] {
  return focus.flatMap((f) => {
    const rule = rules.find((r) => r.id === f.ruleId);
    return rule ? [{ ruleId: f.ruleId, title: f.title, drillIds: rule.drillIds, measurementIds: ruleMeasurements(rule) }] : [];
  });
}
