// CONTRACT (owned by the guided-review agent): signatures must stay as-is.
//
// Builds the "pause on key moments" review from the analysis. Pure and deterministic: no React,
// no DOM, no clock. All wording is plain language for beginners and deliberately avoids verdicts
// ("good"/"bad"): the coaching thresholds are unvalidated placeholder heuristics.
import type { Observation } from "../coaching/types";
import type { DetectedEvent, ThrowEventType } from "../events/types";
import type { Measurement, Quality } from "../measurements/types";
import { setupLandmarks } from "../pose/sides";
import { LM, type ThrowStyle } from "../pose/types";
import {
  THROW_PHASES,
  THROW_PHASE_LABELS,
  type MomentFlag,
  type OverlayAnnotation,
  type ReviewInput,
  type ReviewMoment,
  type ThrowPhase,
} from "./types";

/**
 * Which phase each catalog measurement belongs to. Used to tie coaching observations (via their
 * evidence) and measured values to a moment. Ids not listed (e.g. pose-detection-rate) belong to
 * no phase.
 */
export const PHASE_MEASUREMENTS: Record<ThrowPhase, readonly string[]> = {
  "reach-back": ["reach-back-wrist-distance", "reach-back-hold-time"],
  plant: ["plant-foot-drift", "plant-foot-angle-at-plant", "stride-length", "plant-knee-angle-at-plant", "torso-lean-at-plant", "shoulder-width-ratio-at-plant", "interval-plant-to-brace", "plant-foot-rotation-after-plant"],
  "power-pocket": [
    "shoulder-arm-angle-power-pocket",
    "arm-torso-angle-power-pocket",
    "max-elbow-extension",
    "min-shoulder-arm-angle-pull",
    "min-arm-torso-angle-pull",
    "interval-plant-to-pelvis-start", "interval-pelvis-to-torso-start", "interval-torso-to-arm"],
  release: [
    "elbow-angle-at-release",
    "torso-lean-at-release",
    "head-drift",
    "plant-knee-flex-change",
    "plant-knee-angle-at-release",
    "interval-arm-to-release",
    "interval-elbow-to-release",
    "interval-plant-to-release",
  ],
  "follow-through": [],
};

/** Fallback phase for observations whose evidence only names events. */
const EVENT_PHASE: Partial<Record<ThrowEventType, ThrowPhase>> = {
  "plant-foot-contact": "plant",
  "max-reach-back": "reach-back",
  "brace-established": "plant",
  "pelvis-rotation-start": "power-pocket",
  "pelvis-rotation-peak": "power-pocket",
  "torso-rotation-start": "power-pocket",
  "arm-acceleration": "power-pocket",
  "elbow-extension": "power-pocket",
  release: "release",
  "follow-through": "follow-through",
};

/** Follow-through is shown this long after release (approximate). */
export const FOLLOW_THROUGH_DELAY_S = 0.15;
const MAX_KEY_VALUES = 3;

export const SINGLE_THROW_CAVEAT = "One throw isn't a pattern — compare a few.";
const THRESHOLD_CAVEAT = "The app's limits are rough starting points, not proven norms.";

const measurementPhase = new Map<string, ThrowPhase>();
for (const phase of THROW_PHASES) for (const id of PHASE_MEASUREMENTS[phase]) measurementPhase.set(id, phase);

/** What happens in this part of the throw, in one beginner-friendly sentence. */
/** `style` tailors the wording; without it a style-neutral sentence is returned. */
export function phaseExplanation(phase: ThrowPhase, style?: ThrowStyle): string {
  switch (phase) {
    case "reach-back":
      return style === "backhand"
        ? "Full reach-back: just after your plant foot lands, your throwing hand reaches its furthest point back, loading up the throw."
        : "Full reach-back: just after your plant foot lands, your throwing hand reaches its furthest point back before it starts forward.";
    case "plant":
      return "Plant: your front foot lands and braces — this starts the throw, so your hips and shoulders can turn against it.";
    case "power-pocket":
      return style === "backhand"
        ? "Power pocket: your body pulls through, keeping the elbow and shoulder ahead, with the disc pulled in close across your chest just before the arm unfolds."
        : style === "forehand"
          ? "Power pocket: your body pulls through, your elbow leads close to your side with the disc trailing, just before the forearm and wrist whip through."
          : "Power pocket: your body pulls through with the elbow and shoulder leading and the disc in close, just before the arm unfolds and whips through.";
    case "release":
      return "Release: the moment the disc leaves your hand.";
    case "follow-through":
      return "Follow-through: your arm and body keep turning after the disc has gone.";
  }
}

/** Make text suitable for speech synthesis: no symbols or abbreviations. */
export function speakable(text: string): string {
  return text
    .replace(/(\d)\s*°/g, "$1 degrees")
    .replace(/°/g, " degrees")
    .replace(/(\d)\s*%/g, "$1 percent")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/→/g, " to ")
    .replace(/±/g, " plus or minus ")
    .replace(/~s*/g, "about ")
    .replace(/[▶◀]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function findEvent(events: DetectedEvent[], type: ThrowEventType): DetectedEvent | null {
  const e = events.find((x) => x.type === type);
  return e && e.status !== "not-detected" && e.frame !== null ? e : null;
}

function rawEvent(events: DetectedEvent[], type: ThrowEventType): DetectedEvent | null {
  return events.find((x) => x.type === type) ?? null;
}

const CONFIDENCE_WORDS: Record<"high" | "moderate" | "low", string> = {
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
 * Hold times up to this are described as "a split second" on the review card. Mirrors the
 * placeholder threshold of the "reach-back-drag" rule (src/content/rules) — not a validated norm.
 */
export const REACH_BACK_SPLIT_SECOND_MS = 120;

/** Plain words for a plant-foot angle to the target line (90° = perpendicular). */
export function footAngleWords(v: number): string {
  if (v >= 100) return "toe turned away from the target (closed)";
  if (v >= 80) return "roughly perpendicular";
  return "toe turned toward the target (open)";
}

const pctHeight = (v: number) => `${Math.round(Math.abs(v) * 100)}% of your height`;
const deg = (v: number) => `${Math.round(v)}°`;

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
      return `Upper arm vs chest line: about ${deg(v)} — target ~90° or more (as seen by the camera).`;
    case "min-shoulder-arm-angle-pull":
      return `Smallest upper arm vs chest line angle during the pull: about ${deg(v)} (as seen by the camera).`;
    case "arm-torso-angle-power-pocket":
      return `Upper arm vs torso: about ${deg(v)} — target ~90°, with the elbow up and away from the body (as seen by the camera).`;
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
      return `Full reach-back held for about ${Math.round(v)} ms${v <= REACH_BACK_SPLIT_SECOND_MS ? " — a split second" : ""}${frames}.`;
    }
    case "reach-back-wrist-distance":
      return v > 0
        ? `Your throwing hand reached about ${pctHeight(v)} behind your hips.`
        : "Your throwing hand didn't get behind your hips (as seen by the camera).";
    default:
      // Timing intervals and rotation proxies are left to the measurements table.
      return null;
  }
}

function keyValueLine(m: Measurement): string | null {
  const t = valueText(m);
  return t ? t + qualitySuffix(m.quality) : null;
}

interface Ctx {
  input: ReviewInput;
  byId: Map<string, Measurement>;
  arm: ReturnType<typeof setupLandmarks>["arm"];
  /** Non-throwing (lead) arm: its shoulder is the other end of the chest line. */
  offArm: ReturnType<typeof setupLandmarks>["offArm"];
  plantLeg: ReturnType<typeof setupLandmarks>["plant"];
  phaseObservations: Map<ThrowPhase, Observation[]>;
}

function isShown(ctx: Ctx, m: Measurement | undefined): m is Measurement {
  return !!m && m.value !== null && Number.isFinite(m.value) && m.quality !== "insufficient" && m.view === ctx.input.setup.view;
}

function isClear(ctx: Ctx, m: Measurement | undefined): boolean {
  return isShown(ctx, m) && (m.quality === "high" || m.quality === "moderate");
}

/** Phases an observation is about (from its measurement evidence; events only as a fallback). */
export function observationPhases(o: Observation): ThrowPhase[] {
  const out: ThrowPhase[] = [];
  const add = (p: ThrowPhase | undefined) => {
    if (p && !out.includes(p)) out.push(p);
  };
  for (const ev of o.evidence) if (ev.kind === "measurement") add(measurementPhase.get(ev.id));
  if (out.length === 0) for (const ev of o.evidence) if (ev.kind === "event") add(EVENT_PHASE[ev.id as ThrowEventType]);
  return THROW_PHASES.filter((p) => out.includes(p));
}

function flaggedMeasurementIds(obs: Observation[], phase: ThrowPhase): string[] {
  const ids: string[] = [];
  for (const o of obs)
    for (const ev of o.evidence) if (ev.kind === "measurement" && measurementPhase.get(ev.id) === phase && !ids.includes(ev.id)) ids.push(ev.id);
  return ids;
}

const MARKERS: Record<string, { text: string; at: (ctx: Ctx) => number }> = {
  "plant-foot-drift": { text: "Foot moved", at: (c) => c.plantLeg.ankle },
  "stride-length": { text: "Stride", at: (c) => c.plantLeg.ankle },
  "plant-knee-angle-at-plant": { text: "Knee", at: (c) => c.plantLeg.knee },
  "plant-knee-flex-change": { text: "Knee bend", at: (c) => c.plantLeg.knee },
  "torso-lean-at-plant": { text: "Lean", at: (c) => c.arm.shoulder },
  "torso-lean-at-release": { text: "Lean", at: (c) => c.arm.shoulder },
  "head-drift": { text: "Head moved", at: () => LM.nose },
  "reach-back-wrist-distance": { text: "Reach-back", at: (c) => c.arm.wrist },
  "reach-back-hold-time": { text: "Held back", at: (c) => c.arm.wrist },
  "plant-foot-angle-at-plant": { text: "Foot open", at: (c) => c.plantLeg.toe },
  "plant-foot-rotation-after-plant": { text: "Foot turned", at: (c) => c.plantLeg.toe },
  "max-elbow-extension": { text: "Elbow", at: (c) => c.arm.elbow },
  "shoulder-arm-angle-power-pocket": { text: "Arm lagging", at: (c) => c.arm.shoulder },
  "min-shoulder-arm-angle-pull": { text: "Arm lagging", at: (c) => c.arm.shoulder },
  "arm-torso-angle-power-pocket": { text: "Elbow tucked", at: (c) => c.arm.elbow },
  "min-arm-torso-angle-pull": { text: "Elbow tucked", at: (c) => c.arm.elbow },
};

interface PhaseDraft {
  frame: number | null;
  eventType: ThrowEventType | null;
  eventStatus: ReviewMoment["eventStatus"];
  /** Set when the anchoring event is missing: the not-marked headline. */
  missingHeadline: string | null;
  missingDetails: string[];
  /** Extra detail lines about how the frame was found. */
  frameNotes: string[];
  approximate: boolean;
}

function eventFrameNote(e: DetectedEvent, what: string): string[] {
  if (e.status === "manual") return [];
  if (e.status === "estimated") return [`The app estimated this frame from your ${what}, so it may be a frame or two off.`];
  if (e.confidence !== "high") return [`Found automatically (${CONFIDENCE_WORDS[e.confidence]}) — check it frame by frame.`];
  return [];
}

function locate(ctx: Ctx, phase: ThrowPhase): PhaseDraft {
  const { events, fps, frames } = ctx.input;
  const base: PhaseDraft = { frame: null, eventType: null, eventStatus: null, missingHeadline: null, missingDetails: [], frameNotes: [], approximate: false };
  const plant = findEvent(events, "plant-foot-contact");
  const release = findEvent(events, "release");
  switch (phase) {
    case "reach-back": {
      const e = findEvent(events, "max-reach-back");
      if (e) return { ...base, frame: e.frame, eventType: e.type, eventStatus: e.status, frameNotes: eventFrameNote(e, "wrist and hip positions") };
      const raw = rawEvent(events, "max-reach-back");
      // Older inputs without a full reach-back event at all: fall back to the measurement's frame.
      const m = ctx.byId.get("reach-back-wrist-distance");
      if (!raw && m?.frameRange) return { ...base, frame: m.frameRange[0], eventType: "max-reach-back", eventStatus: "estimated" };
      if (!plant)
        return {
          ...base,
          eventType: "max-reach-back",
          eventStatus: raw?.status ?? null,
          missingHeadline: "Full reach-back can't be found until your plant is marked.",
          missingDetails: ["Mark the frame where your front foot lands, and the app will look for your full reach-back just after it — or set it yourself."],
        };
      // plant is marked but no reach-back frame: "unclear" (decided by the caller)
      return { ...base, eventType: "max-reach-back", eventStatus: raw?.status ?? null };
    }
    case "plant": {
      const raw = rawEvent(events, "plant-foot-contact");
      if (!plant)
        return {
          ...base,
          eventType: "plant-foot-contact",
          eventStatus: raw?.status ?? null,
          missingHeadline: "Plant not marked yet — step to the frame where your front foot lands and mark it.",
          missingDetails: ["Most of the feedback on your feet, legs and posture starts from this frame."],
        };
      return { ...base, frame: plant.frame, eventType: plant.type, eventStatus: plant.status, frameNotes: eventFrameNote(plant, "foot movement") };
    }
    case "power-pocket": {
      // Arm-acceleration onset sits closest to the pocket; elbow-extension (fastest unfolding) is a little later.
      const e = findEvent(events, "arm-acceleration") ?? findEvent(events, "elbow-extension");
      if (!e) {
        const raw = rawEvent(events, "arm-acceleration");
        return {
          ...base,
          eventType: "arm-acceleration",
          eventStatus: raw?.status ?? null,
          missingHeadline: plant
            ? "We couldn't place the power pocket in this clip."
            : "The power pocket is found from your plant — mark the plant first.",
          missingDetails: plant ? ["The throwing arm was probably hidden or blurred. A side view in bright, even light helps."] : [],
        };
      }
      return { ...base, frame: e.frame, eventType: e.type, eventStatus: e.status, frameNotes: eventFrameNote(e, "arm movement"), approximate: true };
    }
    case "release": {
      const raw = rawEvent(events, "release");
      if (!release)
        return {
          ...base,
          eventType: "release",
          eventStatus: raw?.status ?? null,
          missingHeadline: "Release not marked yet — mark the first frame where the disc has left your hand.",
          missingDetails: ["Arm, posture and timing feedback at release needs this frame."],
        };
      return { ...base, frame: release.frame, eventType: release.type, eventStatus: release.status, frameNotes: eventFrameNote(release, "arm movement") };
    }
    case "follow-through": {
      if (!release)
        return {
          ...base,
          eventType: "follow-through",
          missingHeadline: "Mark release first — the follow-through is shown just after it.",
        };
      const ft = findEvent(events, "follow-through");
      if (ft && ft.frame !== null && ft.frame > (release.frame as number))
        return { ...base, frame: ft.frame, eventType: ft.type, eventStatus: ft.status, frameNotes: eventFrameNote(ft, "movement") };
      const lastFrame = frames.length > 0 ? Math.max(...frames.map((f) => f.frameIndex)) : Number.POSITIVE_INFINITY;
      const offset = Math.max(2, Math.round((fps > 0 ? fps : 30) * FOLLOW_THROUGH_DELAY_S));
      const f = Math.min((release.frame as number) + offset, lastFrame);
      if (f <= (release.frame as number))
        return { ...base, eventType: "follow-through", missingHeadline: "The clip ends right at release, so there's no follow-through to show." };
      return {
        ...base,
        frame: f,
        eventType: "follow-through",
        eventStatus: "estimated",
        approximate: true,
        frameNotes: ["Approximate frame: a moment after release."],
      };
    }
  }
}

function phaseAnnotations(ctx: Ctx, phase: ThrowPhase, flag: MomentFlag, flaggedIds: string[]): OverlayAnnotation[] {
  const { arm, plantLeg } = ctx;
  const armSet = [arm.shoulder, arm.elbow, arm.wrist, arm.index];
  const legSet = [plantLeg.hip, plantLeg.knee, plantLeg.ankle, plantLeg.heel, plantLeg.toe];
  const out: OverlayAnnotation[] = [];
  const hold = ctx.byId.get("reach-back-hold-time");
  if (phase === "plant") out.push({ kind: "highlight", landmarks: legSet, tone: flag });
  else if (phase === "reach-back" && isShown(ctx, hold) && hold.frameRange && hold.frameRange[0] !== hold.frameRange[1])
    // The throwing arm is highlighted only while it is near full reach-back (the measured span).
    out.push({ kind: "highlight", landmarks: armSet, tone: flag, frames: [hold.frameRange[0], hold.frameRange[1]] });
  else out.push({ kind: "highlight", landmarks: armSet, tone: flag });

  if (phase === "plant") {
    const foot = ctx.byId.get("plant-foot-angle-at-plant");
    const view = ctx.input.setup.view;
    if (isShown(ctx, foot)) {
      if (view === "rear" || view === "front-oblique") {
        // Heel → toe line, plus a dashed reference perpendicular to the target line: from behind (or
        // in front), the target line runs into the picture, so its perpendicular is roughly horizontal.
        out.push({ kind: "segment", from: plantLeg.heel, to: plantLeg.toe, label: deg(foot.value as number), tone: flag });
        out.push({ kind: "guide-line", through: plantLeg.heel, angleDeg: 0, label: "Across the target line", tone: "nothing-flagged" });
      } else {
        // Side view: the direction can't be drawn honestly — just highlight the foot.
        out.push({ kind: "highlight", landmarks: [plantLeg.ankle, plantLeg.heel, plantLeg.toe], tone: flag });
      }
    }
  }

  if (phase === "release") {
    const elbow = ctx.byId.get("elbow-angle-at-release");
    if (isShown(ctx, elbow))
      out.push({ kind: "angle-arc", a: arm.shoulder, b: arm.elbow, c: arm.wrist, label: deg(elbow.value as number), tone: flag });
  }

  if (phase === "power-pocket") {
    // Both arcs sit at the throwing shoulder: chest line (lead shoulder → throwing shoulder → elbow)
    // and torso (throwing hip → throwing shoulder → elbow). Drawn only when the value is usable.
    const sa = ctx.byId.get("shoulder-arm-angle-power-pocket");
    if (isShown(ctx, sa))
      out.push({ kind: "angle-arc", a: ctx.offArm.shoulder, b: arm.shoulder, c: arm.elbow, label: `Chest line ${deg(sa.value as number)}`, tone: flag });
    const at = ctx.byId.get("arm-torso-angle-power-pocket");
    if (isShown(ctx, at))
      out.push({ kind: "angle-arc", a: arm.hip, b: arm.shoulder, c: arm.elbow, label: `Torso ${deg(at.value as number)}`, tone: flag });
  }

  if (flag === "worth-a-look") {
    const used = new Set<number>();
    for (const id of flaggedIds) {
      if (id === "elbow-angle-at-release") continue; // the arc already marks the elbow
      const mk = MARKERS[id];
      if (!mk) continue;
      const at = mk.at(ctx);
      if (used.has(at)) continue;
      used.add(at);
      out.push({ kind: "marker", landmark: at, text: mk.text, tone: flag });
    }
  } else if (flag === "unclear") {
    out.push({ kind: "marker", landmark: phase === "plant" ? plantLeg.ankle : arm.wrist, text: "Hard to see", tone: flag });
  }
  return out;
}

const PHASE_AT: Record<ThrowPhase, string> = {
  "reach-back": "at full reach-back",
  plant: "at plant",
  "power-pocket": "at the power pocket",
  release: "at release",
  "follow-through": "in the follow-through",
};

const INTERPRETATION_LINE: Record<Observation["confidence"], string | null> = {
  supported: null,
  possible: "Possible reading — the app isn't fully sure about this one.",
  "insufficient-evidence": "Too uncertain to say much — treat it as a prompt to look, nothing more.",
};

/**
 * The plain-language parts of a coaching observation: its interpretive sentences (numbers are
 * re-stated by the key-value lines in friendlier units; long caveats become one short caveat)
 * plus how sure the app is about the interpretation.
 */
function observationLines(o: Observation, valueShown: boolean): string[] {
  const sentences = o.explanation
    .split(/(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter((x) => x && !/\d|body height|pattern|does not establish/i.test(x));
  if (sentences.length === 0 && !valueShown) {
    // Nothing else states what was seen (e.g. a timing rule): keep its first sentence.
    const firstSentence = o.explanation.split(/(?<=[.!?])\s+/)[0]?.trim();
    if (firstSentence) sentences.push(firstSentence);
  }
  const conf = INTERPRETATION_LINE[o.confidence];
  return conf ? [...sentences, conf] : sentences;
}

function unique<T>(xs: T[]): T[] {
  return xs.filter((x, i) => xs.indexOf(x) === i);
}

function buildMoment(ctx: Ctx, phase: ThrowPhase): ReviewMoment {
  const { input } = ctx;
  const label = THROW_PHASE_LABELS[phase];
  const draft = locate(ctx, phase);
  const obs = ctx.phaseObservations.get(phase) ?? [];
  const observationIds = obs.map((o) => o.id);
  const drillIds = unique(
    (input.coaching?.recommendations ?? []).filter((r) => observationIds.includes(r.observationId)).map((r) => r.drillId),
  );
  const flaggedIds = flaggedMeasurementIds(obs, phase);
  const phaseIds = PHASE_MEASUREMENTS[phase];
  const present = phaseIds.filter((id) => ctx.byId.has(id));
  const anyClear = phaseIds.some((id) => isClear(ctx, ctx.byId.get(id)));

  let flag: MomentFlag;
  if (draft.missingHeadline !== null) flag = "not-marked";
  else if (draft.frame === null) flag = "unclear";
  else if (obs.length > 0) flag = "worth-a-look";
  else if (phaseIds.length > 0 && !anyClear) flag = "unclear";
  else flag = "nothing-flagged";

  // Key values: flagged measurements first, then the phase's others, in catalog order.
  const order = unique([...flaggedIds, ...phaseIds]);
  const valueLines: string[] = [];
  const valueShownIds: string[] = [];
  const measurementIds: string[] = [];
  for (const id of order) {
    const m = ctx.byId.get(id);
    if (!isShown(ctx, m)) continue;
    const line = keyValueLine(m);
    if (!line) continue;
    measurementIds.push(id);
    if (valueLines.length < MAX_KEY_VALUES) {
      valueLines.push(line);
      valueShownIds.push(id);
    }
  }
  for (const id of present) if (!measurementIds.includes(id)) measurementIds.push(id);

  let headline: string;
  const details: string[] = [];
  const lower = label.toLowerCase();
  switch (flag) {
    case "not-marked":
      headline = draft.missingHeadline as string;
      details.push(...draft.missingDetails);
      break;
    case "worth-a-look": {
      const first = obs[0] as Observation;
      headline = obs.length > 1 ? `${first.title} — plus ${obs.length - 1} more worth a look here.` : `${first.title}.`;
      for (const o of obs) {
        const shown = o.evidence.some((e) => e.kind === "measurement" && valueShownIds.includes(e.id));
        details.push(...observationLines(o, shown));
      }
      details.push(...valueLines);
      details.push(SINGLE_THROW_CAVEAT);
      break;
    }
    case "unclear": {
      if (draft.frame === null) {
        headline = `We couldn't find your ${lower} clearly in this clip.`;
        details.push("Your throwing arm may have been hidden behind your body. A side view in bright, even light helps.");
      } else {
        headline =
          present.length === 0
            ? `The app couldn't measure anything ${PHASE_AT[phase]} in this clip.`
            : `The camera couldn't see your ${lower} clearly enough to measure it.`;
        const reason = present.map((id) => ctx.byId.get(id)?.qualityReasons[0]).find((r) => !!r);
        if (reason) details.push(`Why: ${reason}`);
        details.push(...valueLines);
      }
      break;
    }
    case "nothing-flagged":
      headline = `Nothing flagged ${PHASE_AT[phase]} in this clip.`;
      details.push(...valueLines);
      if (phaseIds.length === 0) details.push("The app doesn't measure this part yet — just watch how you finish.");
      else details.push(THRESHOLD_CAVEAT);
      break;
  }
  details.unshift(...draft.frameNotes);

  const narrationParts = [headline];
  const firstValue = valueLines[0];
  if (firstValue && flag !== "not-marked") narrationParts.push(firstValue.replace(/\s*\(as seen by the camera[^)]*\)/, ""));
  const narration = speakable(narrationParts.join(" "));

  return {
    id: `moment-${phase}`,
    phase,
    title: draft.approximate && phase === "follow-through" ? `${label} (approximate)` : label,
    frame: draft.frame,
    eventType: draft.eventType,
    eventStatus: draft.eventStatus,
    flag,
    headline,
    details,
    observationIds,
    drillIds,
    measurementIds,
    annotations: draft.frame === null ? [] : phaseAnnotations(ctx, phase, flag, flaggedIds),
    narration,
  };
}

/** One moment per THROW_PHASES entry, in order. Pure and deterministic. */
export function buildReviewMoments(input: ReviewInput): ReviewMoment[] {
  const byId = new Map<string, Measurement>();
  for (const m of input.measurements) if (!byId.has(m.id)) byId.set(m.id, m);
  const lm = setupLandmarks(input.setup);
  const phaseObservations = new Map<ThrowPhase, Observation[]>();
  for (const o of input.coaching?.observations ?? []) {
    for (const p of observationPhases(o)) {
      const list = phaseObservations.get(p) ?? [];
      list.push(o);
      phaseObservations.set(p, list);
    }
  }
  const ctx: Ctx = { input, byId, arm: lm.arm, offArm: lm.offArm, plantLeg: lm.plant, phaseObservations };
  return THROW_PHASES.map((phase) => buildMoment(ctx, phase));
}

const NO_ANNOTATIONS: OverlayAnnotation[] = [];

/**
 * Annotations to draw at `frame`: those of moments whose frame is within ±windowFrames, except
 * annotations with their own `frames` span, which are drawn exactly while `frame` is inside it.
 */
export function annotationsAtFrame(moments: ReviewMoment[], frame: number, windowFrames = 2): OverlayAnnotation[] {
  let out: OverlayAnnotation[] | null = null;
  for (const m of moments) {
    if (m.frame === null || m.annotations.length === 0) continue;
    const near = Math.abs(m.frame - frame) <= windowFrames;
    const shown = m.annotations.filter((a) => (a.kind === "highlight" && a.frames ? frame >= a.frames[0] && frame <= a.frames[1] : near));
    if (shown.length === 0) continue;
    out = [...(out ?? []), ...shown];
  }
  return out ?? NO_ANNOTATIONS;
}
