/**
 * Cross-field rules for a live script that a plain schema can't express. Used by the content
 * schema (src/content/liveSchema.ts) and the content tests. Returns plain-English problems.
 *
 * The main rule: everything a view uses (checks, rep signal, sequence detectors, required points)
 * must only need body parts its FRAMING shows, and must be measurable from that camera position.
 */
import { getIdealRange, LIVE_TO_CAMERA_VIEW, unitsMatch } from "./ideal";
import { sequenceForView } from "./sequence";
import { conditionParts, measureParts, missingParts, rolePart, sourceParts, windowParts, type BodyPart } from "./framing";
import {
  checkUnit,
  isAngleSource,
  LIVE_EVENT_IDS,
  LOW_CONFIDENCE_SOURCES,
  SOURCE_VIEWS,
  SOURCES_NEEDING_TARGET,
  viewFraming,
  type EventRef,
  type LiveCheckSpec,
  type LiveScript,
  type LiveView,
  type LiveViewSpec,
  type SourceRef,
} from "./types";

function sourceOk(s: SourceRef, view: LiveView): boolean {
  return isAngleSource(s) || SOURCE_VIEWS[s].includes(view);
}
function needsTarget(s: SourceRef): boolean {
  return !isAngleSource(s) && SOURCES_NEEDING_TARGET.includes(s);
}
function lowConfidence(s: SourceRef): boolean {
  return !isAngleSource(s) && LOW_CONFIDENCE_SOURCES.includes(s);
}
/** The step id an event refers to: `step:<id>` (step reached) or `step:<id>:end` (its hold done). */
function stepOfEvent(e: EventRef): string | null {
  return e.startsWith("step:") ? e.slice(5).replace(/:end$/, "") : null;
}

function checkSources(c: LiveCheckSpec): SourceRef[] {
  return c.measure.kind === "value" || c.measure.kind === "held" ? [c.measure.source] : [];
}
function checkEvents(c: LiveCheckSpec): EventRef[] {
  const out: EventRef[] = [];
  if (c.window?.from) out.push(c.window.from);
  if (c.window?.to) out.push(c.window.to);
  if (c.measure.kind === "gap") out.push(c.measure.from, c.measure.to);
  return out;
}

/** Body parts a check needs. */
export function checkParts(c: LiveCheckSpec): BodyPart[] {
  return [...new Set([...measureParts(c.measure), ...windowParts(c.window)])];
}

/** True when the check can be judged with this view's framing. */
export function checkFitsView(c: LiveCheckSpec, v: Pick<LiveViewSpec, "framing" | "view">): boolean {
  return missingParts(viewFraming(v), checkParts(c)).length === 0;
}

/** Problems with a check's `idealRangeId` (see ideal.ts). */
function idealProblems(c: LiveCheckSpec): string[] {
  const out: string[] = [];
  const r = getIdealRange(c.idealRangeId!);
  if (!r) return [`Check ${c.id} refers to unknown ideal range ${c.idealRangeId}`];
  const unit = checkUnit(c.measure);
  if (!unitsMatch(unit, r.unit)) out.push(`Check ${c.id}: ideal range ${r.key} is in ${r.unit}, but the check measures ${unit}`);
  for (const v of c.views) {
    if (!r.views[LIVE_TO_CAMERA_VIEW[v]]) out.push(`Check ${c.id}: ideal range ${r.key} can't be judged from the ${v} view`);
  }
  if (r.target.min !== undefined && !c.cues.belowMin) out.push(`Check ${c.id}: ideal range ${r.key} has a lower limit, so it needs belowMin cues`);
  if (r.target.max !== undefined && !c.cues.aboveMax) out.push(`Check ${c.id}: ideal range ${r.key} has an upper limit, so it needs aboveMax cues`);
  return out;
}

export function validateLiveScript(s: LiveScript): string[] {
  const out: string[] = [];
  const views = s.views.map((v) => v.view);
  if (new Set(views).size !== views.length) out.push("Each view may appear once");
  const ids = s.checks.map((c) => c.id);
  if (new Set(ids).size !== ids.length) out.push("Check ids must be unique within a drill");
  const stepIds = s.sequence?.steps.map((st) => st.id) ?? [];
  if (new Set(stepIds).size !== stepIds.length) out.push("Sequence step ids must be unique");

  if (s.repType === "sequence" && !s.sequence) out.push("A sequence drill needs `sequence`");
  if (s.repType !== "sequence" && s.sequence) out.push("`sequence` is only used when repType is \"sequence\"");
  for (const st of s.sequence?.steps ?? []) {
    for (const cid of st.checks ?? []) if (!ids.includes(cid)) out.push(`Sequence step ${st.id} lists unknown check ${cid}`);
    for (const v of Object.keys(st.detectByView ?? {})) {
      if (!views.includes(v as LiveView)) out.push(`Sequence step ${st.id} has a detector for the ${v} view, which the drill doesn't use`);
    }
  }
  for (const v of [...Object.keys(s.sequence?.readyByView ?? {}), ...Object.keys(s.sequence?.readyCueByView ?? {})]) {
    if (!views.includes(v as LiveView)) out.push(`The sequence has a start position or cue for the ${v} view, which the drill doesn't use`);
  }

  // Low-confidence values are for gentle cues only, so their checks come after all the others.
  const firstLow = s.checks.findIndex((c) => checkSources(c).some(lowConfidence));
  if (firstLow >= 0 && s.checks.slice(firstLow).some((c) => !checkSources(c).some(lowConfidence))) {
    out.push(`Check ${s.checks[firstLow]!.id} uses a low-confidence value, so it must come after all the other checks`);
  }

  for (const c of s.checks) {
    if (!c.views.some((v) => views.includes(v))) out.push(`Check ${c.id} is not valid in any of the drill's views`);
    for (const src of checkSources(c)) {
      for (const v of c.views) if (!sourceOk(src, v)) out.push(`Check ${c.id}: its value can't be measured from the ${v} view`);
    }
    for (const e of checkEvents(c)) {
      const step = stepOfEvent(e);
      if (step !== null) {
        if (s.repType !== "sequence" || !stepIds.includes(step)) out.push(`Check ${c.id} refers to unknown sequence step ${e}`);
      } else if (!(LIVE_EVENT_IDS as readonly string[]).includes(e)) out.push(`Check ${c.id} refers to unknown event ${e}`);
      if (e === "reach-back" && c.views.some((v) => v !== "side")) out.push(`Check ${c.id}: reach-back can only be found from the side view`);
    }
    if (c.pass.min === undefined && c.pass.max === undefined) out.push(`Check ${c.id} needs pass.min and/or pass.max`);
    if (c.pass.min !== undefined && !c.cues.belowMin) out.push(`Check ${c.id}: pass.min needs belowMin cues`);
    if (c.pass.max !== undefined && !c.cues.aboveMax) out.push(`Check ${c.id}: pass.max needs aboveMax cues`);
    if (c.idealRangeId !== undefined) out.push(...idealProblems(c));
  }

  for (const v of s.views) {
    const framing = viewFraming(v);
    const vc = s.checks.filter((c) => c.views.includes(v.view));
    if (vc.length === 0) out.push(`View ${v.view} has no checks`);
    for (const c of vc) {
      const miss = missingParts(framing, checkParts(c));
      if (miss.length) out.push(`Check ${c.id} needs the ${miss.join(", ")}, which ${framing} framing doesn't show (${v.view} view)`);
      const target = checkSources(c).some(needsTarget) || checkEvents(c).includes("reach-back");
      if (target && !v.needsTarget) out.push(`Check ${c.id} needs the target side (${v.view} view: set needsTarget)`);
    }
    for (const r of v.requiredLandmarks ?? []) {
      if (missingParts(framing, [rolePart(r)]).length) out.push(`Required point ${r} is outside ${framing} framing (${v.view} view)`);
    }
    if (s.repType === "sequence") {
      // Each view runs the sequence with its own detectors (detectByView / readyByView).
      const seq = s.sequence ? sequenceForView(s.sequence, v.view) : null;
      const conds = [...(seq?.steps.map((st) => st.detect) ?? []), ...(seq?.ready ? [seq.ready] : [])];
      for (const cond of conds) {
        if (lowConfidence(cond.source)) out.push(`A sequence detector uses a low-confidence value (${v.view} view); use it only in checks`);
        const miss = missingParts(framing, conditionParts(cond));
        if (miss.length) out.push(`A sequence detector needs the ${miss.join(", ")}, which ${framing} framing doesn't show (${v.view} view)`);
        if (!sourceOk(cond.source, v.view)) out.push(`A sequence detector can't be measured from the ${v.view} view`);
        if (needsTarget(cond.source) && !v.needsTarget) out.push(`A sequence detector needs the target side (${v.view} view: set needsTarget)`);
      }
    } else if (!v.rep) {
      out.push(`View ${v.view} needs \`rep\` (how a rep is detected)`);
    } else {
      const miss = missingParts(framing, sourceParts(v.rep.signal));
      if (miss.length) out.push(`The rep signal needs the ${miss.join(", ")}, which ${framing} framing doesn't show (${v.view} view)`);
      if (lowConfidence(v.rep.signal)) out.push(`The rep signal uses a low-confidence value (${v.view} view); use it only in checks`);
      if (!sourceOk(v.rep.signal, v.view)) out.push(`The rep signal can't be measured from the ${v.view} view`);
      if (needsTarget(v.rep.signal) && !v.needsTarget) out.push(`The rep signal needs the target side (${v.view} view: set needsTarget)`);
      if (s.repType === "hold" && v.rep.holdMs === undefined) out.push(`Hold drills need rep.holdMs (${v.view})`);
    }
  }
  return out;
}

