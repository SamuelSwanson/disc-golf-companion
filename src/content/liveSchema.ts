/**
 * Zod schema for a drill's optional Live Coach script (`drill.live`). The types live in
 * src/core/live/types.ts; cross-field rules (framing compatibility, views, target side, sequence
 * references) live in src/core/live/validate.ts so tests and the schema share one rulebook.
 * How to write a script: docs/LIVE-COACH-AUTHORING.md.
 */
import { z } from "zod";
import {
  FRAMINGS,
  JOINT_ROLES,
  LIVE_EVENT_IDS,
  LIVE_SOURCE_IDS,
  LIVE_VIEWS,
  REP_TYPES,
  TEMPOS,
  type EventRef,
  type JointRole,
  type LiveScript,
  type LiveSourceId,
} from "../core/live/types";
import { validateLiveScript } from "../core/live/validate";

const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Ids are lowercase-kebab-case");

/**
 * Spoken cues must be short: they are heard from 5–8 m away, often mid-movement. A few words that
 * say what to do, never why (the quiet coach, issue #53): "Elbow out.", not "The elbow folded. …".
 */
export const MAX_CUE_WORDS = 6;
const cueText = z
  .string()
  .min(2)
  .max(48)
  .refine((s) => s.trim().split(/\s+/).length <= MAX_CUE_WORDS, { message: `A spoken cue should be at most ${MAX_CUE_WORDS} words` });
/** Sequence calls must be even shorter: speech has latency and the body is moving. */
const callText = z
  .string()
  .min(2)
  .max(32)
  .refine((s) => s.trim().split(/\s+/).length <= 5, { message: "A sequence call should be at most 5 words" });

const viewId = z.enum(LIVE_VIEWS);
const role = z.enum(JOINT_ROLES as [JointRole, ...JointRole[]]);
const sourceRef = z.union([z.enum(LIVE_SOURCE_IDS as [LiveSourceId, ...LiveSourceId[]]), z.object({ angle: z.tuple([role, role, role]) })]);
const transform = z.enum(["rate", "abs-rate"]);
// `step:<id>` = when the step was reached; `step:<id>:end` = when its hold was done.
const eventRef = z.union([z.enum(LIVE_EVENT_IDS), z.string().regex(/^step:[a-z0-9]+(-[a-z0-9]+)*(:end)?$/)]) as z.ZodType<EventRef>;
const range = z.object({ min: z.number().optional(), max: z.number().optional() });

export const repSpecSchema = z
  .object({
    signal: sourceRef,
    transform: transform.optional(),
    armBelow: z.number().optional(),
    armAbove: z.number().optional(),
    activeMin: z.number().optional(),
    activeMax: z.number().optional(),
    exitMargin: z.number().nonnegative(),
    minActiveMs: z.number().int().nonnegative(),
    holdMs: z.number().int().positive().optional(),
  })
  .refine((r) => r.activeMin !== undefined || r.activeMax !== undefined, { message: "A rep needs an active band (activeMin and/or activeMax)" })
  .refine((r) => r.activeMin === undefined || r.activeMax === undefined || r.activeMin < r.activeMax, { message: "activeMin must be below activeMax" })
  .refine(
    (r) =>
      // The arm zone must not overlap the active band, or reps could double count.
      (r.armBelow === undefined || r.activeMin === undefined || r.armBelow < r.activeMin) &&
      (r.armAbove === undefined || r.activeMax === undefined || r.armAbove > r.activeMax),
    { message: "The arm zone must lie outside the active band" },
  );

export const poseConditionSchema = z
  .object({
    source: sourceRef,
    transform: transform.optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    hysteresis: z.number().nonnegative(),
    holdMs: z.number().int().nonnegative().optional(),
  })
  .refine((c) => c.min !== undefined || c.max !== undefined, { message: "A condition needs min and/or max" });

export const checkMeasureSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("value"), source: sourceRef, aggregate: z.enum(["min", "max", "median", "mean", "range"]) }),
  z.object({ kind: z.literal("held"), source: sourceRef, inRange: range.refine((r) => r.min !== undefined || r.max !== undefined) }),
  z.object({ kind: z.literal("steps"), foot: z.enum(["any", "plant", "trail"]) }),
  z.object({ kind: z.literal("sway"), point: z.enum(["hip-mid", "shoulder-mid", "head"]), axis: z.enum(["x", "y", "both"]) }),
  z.object({ kind: z.literal("gap"), from: eventRef, to: eventRef }),
  z.object({ kind: z.literal("rate"), line: z.enum(["hip", "shoulder"]), direction: z.enum(["widen", "narrow"]) }),
]);

export const liveCheckSchema = z.object({
  id,
  label: z.string().min(1).max(40),
  measures: z.string().min(20),
  measure: checkMeasureSchema,
  window: z
    .object({ from: eventRef.optional(), to: eventRef.optional(), startOffsetMs: z.number().int().optional(), endOffsetMs: z.number().int().optional() })
    .optional(),
  pass: range,
  warnMargin: z.number().nonnegative(),
  views: z.array(viewId).min(1),
  cues: z.object({
    belowMin: z.array(cueText).min(1).optional(),
    aboveMax: z.array(cueText).min(1).optional(),
    pass: z.array(cueText).min(1),
    fixed: cueText,
    cantSee: cueText,
  }),
  tryDrillId: id.optional(),
  idealRangeId: z.string().optional(),
  tempos: z.array(z.enum(TEMPOS)).min(1).optional(),
  tempoPass: z.partialRecord(z.enum(TEMPOS), z.object({ pass: range, warnMargin: z.number().min(0) })).optional(),
});

export const liveViewSchema = z.object({
  view: viewId,
  framing: z.enum(FRAMINGS).optional(),
  requiredLandmarks: z.array(role).optional(),
  repTarget: z.number().int().min(1).max(50),
  placement: z.string().min(20),
  instructions: z.string().min(10).max(400),
  rep: repSpecSchema.optional(),
  needsTarget: z.boolean(),
});

export const sequenceSchema = z.object({
  steps: z
    .array(
      z.object({
        id,
        cue: callText,
        reCue: cueText.max(40).optional(),
        detect: poseConditionSchema,
        detectByView: z.partialRecord(viewId, poseConditionSchema).optional(),
        timeoutMs: z.number().int().min(500).max(15000),
        checks: z.array(id).optional(),
        passThrough: z.boolean().optional(),
      }),
    )
    .min(2)
    .max(8),
  ready: poseConditionSchema.optional(),
  readyCue: cueText.optional(),
  readyByView: z.partialRecord(viewId, poseConditionSchema).optional(),
  readyCueByView: z.partialRecord(viewId, cueText).optional(),
  restMs: z.number().int().min(0).max(10000),
  defaultTempo: z.enum(TEMPOS),
});

export const liveScriptSchema = z
  .object({
    repType: z.enum(REP_TYPES),
    intro: z.string().min(10).max(300),
    safety: z.string().min(10).max(200),
    limits: z.string().min(20),
    views: z.array(liveViewSchema).min(1),
    checks: z.array(liveCheckSchema).min(1),
    sequence: sequenceSchema.optional(),
    nextDrillId: id.optional(),
  })
  .superRefine((s, ctx) => {
    for (const message of validateLiveScript(s as LiveScript)) ctx.addIssue({ code: "custom", message });
  });

// Compile-time check: the schema and core/live's LiveScript type must not drift apart.
const _liveScriptMatches: z.infer<typeof liveScriptSchema> extends LiveScript ? true : never = true;
void _liveScriptMatches;
