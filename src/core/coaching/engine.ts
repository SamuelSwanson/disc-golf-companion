// CONTRACT (owned by the coaching/drills agent): signature must stay as-is.
//
// Rule-based coaching engine. Generic: all coaching knowledge lives in rules (src/content/rules)
// and drills (src/content/drills). Pure and deterministic — same input, same output.
//
// Confidence policy (docs/ARCHITECTURE.md Q5):
//  - Evidence quality = the lowest of: each required measurement's quality, each required event's
//    confidence, and (for timing measurements) a frame-rate cap (≥120 fps high, ≥60 moderate, else low).
//  - high → "supported", moderate → "possible", low → "insufficient-evidence".
//  - "technique" (causal / interpretive) rules are capped at "possible": one throw is not a pattern.
//    Only "direct" observations of what the video shows can be "supported".
//  - Thresholds in the rules are PLACEHOLDER heuristics taken from the ideal-positions table
//    (src/core/measurements/idealRanges.ts); the result says so in `limitations`.
//  - Window (multi-frame) variants: a rule with a `windowVariant` is evaluated on its window
//    measurements instead when the single-frame value is unusable or the event it is read at is
//    missing, estimated or low-confidence (see pickVariant).
import { COACHING_RULES } from "../../content/rules";
import { getDrill } from "../../content/drills";
import { THROW_EVENT_LABELS, type DetectedEvent, type EventConfidence, type ThrowEventType } from "../events/types";
import { MEASUREMENT_CATALOG, type MeasurementId } from "../measurements/catalog";
import { describeTarget, IDEAL_RANGES } from "../measurements/idealRanges";
import type { Measurement, Quality } from "../measurements/types";
import type { CoachingRule } from "./ruleTypes";
import type { CoachingInput, CoachingResult, EvidenceRef, InterpretationConfidence, Observation, Recommendation } from "./types";

/** At most this many observations are returned, so users aren't overwhelmed. */
export const MAX_OBSERVATIONS = 2;
/** At most this many drills per observation. */
export const MAX_DRILLS_PER_OBSERVATION = 2;

/** CoachingResult plus the number of observations hidden by the top-N limit. Assignable to CoachingResult. */
export interface CoachingReport extends CoachingResult {
  additionalObservationCount: number;
}

export const LIMITATION_PLACEHOLDER_THRESHOLDS =
  "The thresholds behind these observations are placeholder heuristics, not validated norms. Treat them as prompts to look, not verdicts.";
export const LIMITATION_SINGLE_THROW = "This is one throw. One throw is not a pattern — analyse several throws before changing anything big.";
export const LIMITATION_NO_USABLE_MEASUREMENTS =
  "No usable measurements were found in this clip, so no observations can be made. Check the filming guide and mark the key events.";

/** Limitation line added when observations are hidden by the top-N limit. */
export function hiddenObservationsLimitation(n: number): string {
  return `${n} other observation${n === 1 ? " was" : "s were"} found but not shown, so you can focus on the top ${MAX_OBSERVATIONS} first.`;
}

const SINGLE_THROW_NOTE = "One throw is not a pattern — film a few more to see whether it repeats.";

const EVENT_LIMITATION: Partial<Record<ThrowEventType, string>> = {
  release: "Release not marked — mark it to get arm and timing observations.",
  "plant-foot-contact": "Plant-foot contact not marked — mark it to get plant, brace and posture observations.",
  "brace-established": "Brace not marked — mark it to get a plant → brace timing observation.",
  "pelvis-rotation-start": "Hips fire (pelvis rotation start) not marked — mark it to get hip-timing and sequencing observations.",
  "torso-rotation-start": "Torso rotation start not marked — mark it to get sequencing observations.",
  "arm-acceleration": "Upper-arm acceleration not marked — mark it to get arm-timing observations.",
};

const QUALITY_RANK: Record<Quality, number> = { insufficient: 0, low: 1, moderate: 2, high: 3 };
const EVENT_CONF_QUALITY: Record<EventConfidence, Quality> = { high: "high", moderate: "moderate", low: "low" };
const CONFIDENCE_RANK: Record<InterpretationConfidence, number> = { "insufficient-evidence": 0, possible: 1, supported: 2 };

function minQuality(a: Quality, b: Quality): Quality {
  return QUALITY_RANK[a] <= QUALITY_RANK[b] ? a : b;
}

/** Timing precision cap from frame rate (Q4 fps policy). */
export function fpsQualityCap(fps: number): Quality {
  if (fps >= 120) return "high";
  if (fps >= 60) return "moderate";
  return "low";
}

function labelOf(id: string): string {
  return (MEASUREMENT_CATALOG as Record<string, { label: string }>)[id]?.label ?? id;
}

function isTiming(m: Measurement): boolean {
  return m.unit === "ms";
}

export function formatValue(m: Pick<Measurement, "unit" | "value">, asPercent = false, absolute = false): string {
  if (m.value === null) return "—";
  const v = absolute ? Math.abs(m.value) : m.value;
  if (asPercent) return `${Math.round(v * 100)}%`;
  switch (m.unit) {
    case "deg":
      return `${Math.round(v)}°`;
    case "ms":
      return `${Math.round(v)} ms`;
    case "px":
      return `${Math.round(v)} px`;
    case "bodyHeights":
      return `${v.toFixed(2)} body heights`;
    default:
      return v.toFixed(2);
  }
}

function findEvent(events: DetectedEvent[], type: ThrowEventType): DetectedEvent | undefined {
  return events.find((e) => e.type === type && e.status !== "not-detected" && e.frame !== null);
}

function qualityToConfidence(q: Quality): InterpretationConfidence {
  if (q === "high") return "supported";
  if (q === "moderate") return "possible";
  return "insufficient-evidence";
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => vars[key] ?? whole);
}

/** True when an event can't be trusted to pick one frame: missing, estimated, or automatic with low confidence. */
function weakEvent(events: DetectedEvent[], type: ThrowEventType): boolean {
  const e = findEvent(events, type);
  return !e || e.status === "estimated" || (e.status !== "manual" && e.confidence === "low");
}

/**
 * The rule to evaluate: its window variant when that is usable and the single-frame version is not
 * (or is read at a weak event), otherwise the rule itself. `note` says why the window was used.
 */
export function pickVariant(
  rule: CoachingRule,
  events: DetectedEvent[],
  usable: (id: MeasurementId) => boolean,
): { rule: CoachingRule; note: string | null } {
  const v = rule.windowVariant;
  if (!v || !v.requiredMeasurements.every(usable) || !v.requiredEvents.every((t) => findEvent(events, t))) return { rule, note: null };
  const baseOk = rule.requiredMeasurements.every(usable) && rule.requiredEvents.every((t) => findEvent(events, t));
  const weak = v.anchorEvents.filter((t) => weakEvent(events, t));
  if (baseOk && weak.length === 0) return { rule, note: null };
  const names = weak.map((t) => THROW_EVENT_LABELS[t].toLowerCase());
  const note = baseOk
    ? `(Read over ${v.windowWords} rather than at one frame, because the ${names.join(" and ")} ${names.length === 1 ? "was" : "were"} only estimated or uncertain.)`
    : `(Read over ${v.windowWords}, because the single-frame value wasn't available.)`;
  return {
    rule: {
      ...rule,
      requiredMeasurements: v.requiredMeasurements,
      optionalMeasurements: v.optionalMeasurements ?? [],
      requiredEvents: v.requiredEvents,
      triggers: v.triggers,
      triggerMode: v.triggerMode ?? "all",
      wording: v.wording,
      followUpCheck: v.followUpCheck ?? rule.followUpCheck,
    },
    note,
  };
}

interface Candidate {
  rule: CoachingRule;
  observation: Observation;
  severity: number;
}

/** Ordered, de-duplicated list. */
class OrderedSet {
  private items: string[] = [];
  add(s: string) {
    if (s && !this.items.includes(s)) this.items.push(s);
  }
  toArray() {
    return [...this.items];
  }
}

export function runCoaching(input: CoachingInput, rules: CoachingRule[] = COACHING_RULES): CoachingReport {
  const { setup, fps, events, measurements } = input;
  const limitations = new OrderedSet();

  // Index measurements by id (first occurrence wins, for determinism).
  const byId = new Map<string, Measurement>();
  for (const m of measurements) if (!byId.has(m.id)) byId.set(m.id, m);

  const isUsable = (m: Measurement | undefined): boolean =>
    !!m && m.value !== null && Number.isFinite(m.value) && m.quality !== "insufficient" && m.view === setup.view;

  const usableCount = [...byId.values()].filter(isUsable).length;
  if (usableCount === 0) {
    limitations.add(LIMITATION_NO_USABLE_MEASUREMENTS);
  }

  const candidates: Candidate[] = [];
  let evaluatedRules = 0;
  let usedTiming = false;

  for (const baseRule of rules) {
    if (!baseRule.styles.includes(setup.style)) continue; // not relevant to this throwing style
    if (!baseRule.views.includes(setup.view)) {
      limitations.add(baseRule.viewHint);
      continue;
    }
    const { rule, note: windowNote } = pickVariant(baseRule, events, (id) => isUsable(byId.get(id)));

    const missingEvents = rule.requiredEvents.filter((t) => !findEvent(events, t));
    if (missingEvents.length > 0) {
      for (const t of missingEvents) limitations.add(EVENT_LIMITATION[t] ?? `${THROW_EVENT_LABELS[t]} not marked — mark it to get more observations.`);
      continue;
    }

    let missingMeasurement = false;
    for (const id of rule.requiredMeasurements) {
      const m = byId.get(id);
      if (isUsable(m)) continue;
      missingMeasurement = true;
      if (!m || m.value === null) {
        // Only explain absences when there is something to analyse at all.
        if (usableCount > 0) limitations.add(`${labelOf(id)} could not be measured in this clip.`);
      } else if (m.view !== setup.view) {
        limitations.add(`${labelOf(id)} was measured from a different camera view and is not used here.`);
      } else {
        const reason = m.qualityReasons[0];
        limitations.add(`${labelOf(id)}: measurement quality too low to use${reason ? ` (${reason})` : ""}.`);
      }
    }
    if (missingMeasurement) continue;
    evaluatedRules++;

    // Evaluate triggers: all must fire (default), or in "any" mode at least one usable one.
    const anyMode = rule.triggerMode === "any";
    let severity = 0;
    let fired = true;
    const firedIds: MeasurementId[] = [];
    /** Fired triggers whose margin past the threshold is within the measurement's ± uncertainty. */
    const tooClose: string[] = [];
    for (const t of rule.triggers) {
      const m = byId.get(t.measurementId);
      const v = isUsable(m) ? m!.value : null;
      let hit = false;
      let margin = 0;
      if (v !== null && v !== undefined) {
        if (t.above !== undefined && v > t.above) { margin = v - t.above; severity += margin / t.scale; hit = true; }
        else if (t.below !== undefined && v < t.below) { margin = t.below - v; severity += margin / t.scale; hit = true; }
      }
      const u = m?.uncertaintyMs;
      if (hit && rule.needsMarginBeyondUncertainty && u !== undefined && Number.isFinite(u) && margin <= u)
        tooClose.push(`${m!.label || labelOf(t.measurementId)} is ${formatValue(m!)} ± ${Math.round(u)} ms — too close to the ${t.above !== undefined ? t.above : t.below} ms limit to call at this precision.`);
      if (hit) firedIds.push(t.measurementId);
      else if (!anyMode) {
        fired = false;
        break;
      }
    }
    if (anyMode && firedIds.length === 0) fired = false;
    if (!fired) continue;

    // Evidence quality: required measurements, plus optional ones whose trigger fired.
    let quality: Quality = "high";
    const evidence: EvidenceRef[] = [];
    const evidenceIds = [...rule.requiredMeasurements, ...firedIds.filter((id) => !rule.requiredMeasurements.includes(id))];
    for (const id of evidenceIds) {
      const m = byId.get(id)!;
      const trig = rule.triggers.find((t) => t.measurementId === id && t.ideal);
      const target = trig?.ideal ? ` — app ${describeTarget(IDEAL_RANGES[trig.ideal])}` : "";
      let q = m.quality;
      if (isTiming(m)) {
        usedTiming = true;
        q = minQuality(q, fpsQualityCap(fps));
      }
      quality = minQuality(quality, q);
      evidence.push({
        kind: "measurement",
        id,
        summary: `${m.label || labelOf(id)}: ${formatValue(m, (rule.displayAsPercent && id === rule.triggers[0]?.measurementId) || !!trig?.percent || !!rule.triggers.find((t) => t.measurementId === id)?.percent)} (${m.quality} quality${m.kind === "estimate" ? ", estimate" : ""})${target}`,
        frame: m.frameRange ? m.frameRange[0] : null,
      });
    }
    for (const t of rule.requiredEvents) {
      const e = findEvent(events, t)!;
      quality = minQuality(quality, EVENT_CONF_QUALITY[e.confidence]);
      evidence.push({
        kind: "event",
        id: t,
        summary: `${THROW_EVENT_LABELS[t]}: frame ${e.frame} (${e.status}, ${e.confidence} confidence)`,
        frame: e.frame,
      });
    }

    if (rule.needsMarginBeyondUncertainty && tooClose.length > 0 && tooClose.length === firedIds.length) {
      quality = minQuality(quality, "low");
      for (const t of tooClose) limitations.add(t);
    }
    let confidence = qualityToConfidence(quality);
    if (rule.claimType === "technique" && confidence === "supported") confidence = "possible";
    if (confidence === "supported" && !rule.wording.supported) confidence = "possible";

    const first = byId.get(rule.triggers[0]!.measurementId)!;
    const secondId = rule.triggers[1]?.measurementId;
    const second = secondId ? byId.get(secondId) : undefined;
    const vars = {
      value2: second && isUsable(second) ? formatValue(second, !!rule.triggers[1]?.percent) : "not measured",
      value: formatValue(first, rule.displayAsPercent || !!rule.triggers[0]?.percent),
      abs: formatValue(first, rule.displayAsPercent || !!rule.triggers[0]?.percent, true),
      label: first.label || labelOf(first.id),
    };
    const template =
      confidence === "supported" ? rule.wording.supported! : confidence === "possible" ? rule.wording.possible : rule.wording.insufficient;
    const parts = [fill(template, vars)];
    if (windowNote) parts.push(windowNote);
    if (confidence !== "insufficient-evidence") {
      if (rule.claimType === "technique") parts.push(SINGLE_THROW_NOTE);
      if (rule.caveat) parts.push(rule.caveat);
    }
    const viewCaveat = rule.viewCaveats?.[setup.view];
    if (viewCaveat) parts.push(viewCaveat);

    candidates.push({
      rule,
      severity,
      observation: {
        id: rule.id,
        ruleId: rule.id,
        title: rule.title,
        explanation: parts.join(" "),
        confidence,
        evidence,
      },
    });
  }

  candidates.sort(
    (a, b) =>
      CONFIDENCE_RANK[b.observation.confidence] - CONFIDENCE_RANK[a.observation.confidence] ||
      b.rule.priority - a.rule.priority ||
      b.severity - a.severity ||
      a.rule.id.localeCompare(b.rule.id),
  );

  const shown = candidates.slice(0, MAX_OBSERVATIONS);
  const additionalObservationCount = candidates.length - shown.length;

  const recommendations: Recommendation[] = [];
  const usedDrills = new Set<string>();
  for (const { rule, observation } of shown) {
    if (observation.confidence === "insufficient-evidence") continue; // don't prescribe on weak evidence
    const drills = rule.drillIds
      .map((id) => getDrill(id))
      .filter((d): d is NonNullable<typeof d> => !!d && d.styles.includes(setup.style) && !usedDrills.has(d.id))
      .slice(0, MAX_DRILLS_PER_OBSERVATION);
    for (const d of drills) {
      usedDrills.add(d.id);
      recommendations.push({ observationId: observation.id, drillId: d.id, why: rule.why, followUpCheck: rule.followUpCheck });
    }
  }

  if (additionalObservationCount > 0) {
    limitations.add(hiddenObservationsLimitation(additionalObservationCount));
  }
  if (usableCount > 0 && evaluatedRules > 0 && candidates.length === 0) {
    limitations.add("None of the current checks flagged anything in this clip. That doesn't mean there's nothing to improve — only that these specific checks didn't fire.");
  }
  if (usedTiming && fps < 120) {
    const perEvent = Math.round(1000 / fps);
    limitations.add(`At ${Math.round(fps)} fps each event is only precise to about ±${perEvent} ms, so timing observations are downgraded. Slow motion (120 fps or more) helps.`);
  }
  if (usableCount > 0) {
    limitations.add(LIMITATION_SINGLE_THROW);
    limitations.add(LIMITATION_PLACEHOLDER_THRESHOLDS);
  }

  return { observations: shown.map((c) => c.observation), recommendations, limitations: limitations.toArray(), additionalObservationCount };
}

/** Exposed for tests/UI: measurement ids any rule depends on. */
export function measurementIdsUsedByRules(rules: CoachingRule[] = COACHING_RULES): MeasurementId[] {
  const ids = (r: Pick<CoachingRule, "requiredMeasurements" | "optionalMeasurements" | "triggers">) => [...r.requiredMeasurements, ...(r.optionalMeasurements ?? []), ...r.triggers.map((t) => t.measurementId)];
  return [...new Set(rules.flatMap((r) => [...ids(r), ...(r.windowVariant ? ids(r.windowVariant) : [])]))];
}
