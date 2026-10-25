/**
 * Zod schemas for versioned content files (creators, resources, drills).
 * Content lives in the repo, not in the user's database (see docs/ARCHITECTURE.md Q9).
 * `content.test.ts` validates every file against these schemas and checks that all
 * cross-references (drill ↔ resource ↔ creator ↔ measurement id) resolve.
 */
import { z } from "zod";
import { MEASUREMENT_CATALOG, type MeasurementId } from "../core/measurements/catalog";
import { THROW_EVENT_TYPES } from "../core/events/types";
import { liveScriptSchema } from "./liveSchema";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected an ISO date (YYYY-MM-DD)");
const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Ids are lowercase-kebab-case");
const httpsUrl = z.url({ protocol: /^https$/ });

export const measurementIdSchema = z.enum(Object.keys(MEASUREMENT_CATALOG) as [MeasurementId, ...MeasurementId[]]);
export const throwEventTypeSchema = z.enum(THROW_EVENT_TYPES);
export const throwStyleSchema = z.enum(["backhand", "forehand"]);

export const SKILL_LEVELS = ["beginner", "intermediate", "advanced"] as const;
export const skillLevelSchema = z.enum(SKILL_LEVELS);
export type SkillLevel = z.infer<typeof skillLevelSchema>;

/**
 * Footwork stage of a drill, in progression order: body-only work first, then throws from a
 * standstill, then one step into the plant, then the full x-step / run-up. The Drills page's
 * "Progression" view, filters, cards and detail page all read these constants.
 */
export const DRILL_STAGES = ["no-throw", "standstill", "one-step", "run-up"] as const;
export const drillStageSchema = z.enum(DRILL_STAGES);
export type DrillStage = z.infer<typeof drillStageSchema>;

export const DRILL_STAGE_LABELS: Record<DrillStage, string> = {
  "no-throw": "No throw (body only)",
  standstill: "Standstill",
  "one-step": "One step",
  "run-up": "X-step / run-up",
};

/** One plain line per stage, shown under its heading in the Progression view. */
export const DRILL_STAGE_HINTS: Record<DrillStage, string> = {
  "no-throw": "Positions, band work and slow dry reps. No disc leaves your hand.",
  standstill: "Feet already set in your throwing stance. No steps.",
  "one-step": "One step into the plant, then throw.",
  "run-up": "Your full x-step or run-up.",
};

/** Topics shared by drills and resources; used for filtering. */
export const TOPICS = [
  "plant-and-brace",
  "footwork",
  "reach-back",
  "posture",
  "arm-path",
  "sequencing",
  "balance",
  "release",
  "grip",
  "timing",
  "distance",
  "forehand",
  "filming",
  "fitness",
] as const;
export const topicSchema = z.enum(TOPICS);
export type Topic = z.infer<typeof topicSchema>;

export const TOPIC_LABELS: Record<Topic, string> = {
  "plant-and-brace": "Plant & brace",
  footwork: "Footwork / X-step",
  "reach-back": "Reach-back",
  posture: "Posture",
  "arm-path": "Arm path & extension",
  sequencing: "Hip–shoulder sequencing",
  balance: "Balance & follow-through",
  release: "Release & nose angle",
  grip: "Grip",
  timing: "Timing",
  distance: "Distance",
  forehand: "Forehand",
  filming: "Filming",
  fitness: "General fitness",
};

/**
 * Training gear a drill needs beyond discs and a phone. "none" = bodyweight only (the default).
 * Kept as a fixed list so a future equipment profile can show only the workouts someone can do.
 */
export const GEAR = ["none", "band", "dumbbell", "kettlebell", "box", "med-ball", "barbell"] as const;
export const gearSchema = z.enum(GEAR);
export type Gear = z.infer<typeof gearSchema>;

export const GEAR_LABELS: Record<Gear, string> = {
  none: "No equipment",
  band: "Resistance band",
  dumbbell: "Dumbbells",
  kettlebell: "Kettlebell",
  box: "Box or step",
  "med-ball": "Medicine ball",
  barbell: "Barbell",
};

export const TECHDISC_METRICS = ["speed", "spin", "nose", "launch", "hyzer", "wobble"] as const;
export const techDiscMetricSchema = z.enum(TECHDISC_METRICS);

// ---------- Creator ----------
export const creatorSchema = z
  .object({
    id,
    name: z.string().min(1),
    officialUrls: z.array(z.object({ label: z.string().min(1), url: httpsUrl })),
    verificationStatus: z.enum(["verified", "partly-verified", "unverified"]),
    lastVerified: isoDate,
    notes: z.string().min(1),
  })
  .refine((c) => c.verificationStatus !== "unverified" || c.officialUrls.length === 0, {
    message: "Unverified creators must not list any links",
  });
export type Creator = z.infer<typeof creatorSchema>;
export type VerificationStatus = Creator["verificationStatus"];

// ---------- Resource ----------
export const resourceSchema = z.object({
  id,
  title: z.string().min(1),
  creatorId: id,
  url: httpsUrl,
  format: z.enum(["youtube-channel", "video", "playlist", "website", "course", "social"]),
  styles: z.array(throwStyleSchema),
  skillLevels: z.array(skillLevelSchema).min(1),
  topics: z.array(topicSchema),
  /** Free-form concept tags, e.g. "brace", "x-step". */
  concepts: z.array(z.string().min(1)),
  useCase: z.string().min(1),
  lastVerified: isoDate,
  access: z.enum(["free", "paid", "unknown"]),
  /** OUR OWN one-to-two sentence summary. Never copied from the creator. */
  summary: z.string().min(10).max(320),
  relatedMeasurementIds: z.array(measurementIdSchema),
  relatedDrillIds: z.array(id),
});
export type Resource = z.infer<typeof resourceSchema>;

// ---------- Live Coach script ----------
// Lives in ./liveSchema.ts (owned by the Live Coach); re-exported here for existing imports.
export { liveCheckSchema, liveScriptSchema, liveViewSchema, repSpecSchema } from "./liveSchema";

// ---------- Drill ----------
export const drillSchema = z.object({
  id,
  name: z.string().min(1),
  objective: z.string().min(1),
  skillLevel: skillLevelSchema,
  /** Footwork stage (see DRILL_STAGES): where the drill sits in the standstill → run-up progression. */
  stage: drillStageSchema,
  equipment: z.array(z.string().min(1)).min(1),
  /** Training gear needed (see GEAR); missing = bodyweight only. Read it with drillGear(). */
  gear: z.array(gearSchema).min(1).optional(),
  setup: z.string().min(1),
  steps: z.array(z.string().min(1)).min(2),
  commonMistakes: z.array(z.string().min(1)).min(1),
  safety: z.array(z.string().min(1)).min(1),
  dosage: z
    .object({ reps: z.string().optional(), duration: z.string().optional(), frequency: z.string().optional() })
    .refine((d) => d.reps !== undefined || d.duration !== undefined, { message: "Give reps or a duration" }),
  whatToObserve: z.array(z.string().min(1)).min(1),
  relatedMeasurementIds: z.array(measurementIdSchema),
  relatedEvents: z.array(throwEventTypeSchema),
  relatedTechDiscMetrics: z.array(techDiscMetricSchema),
  followUpTest: z.string().min(1),
  relatedResourceIds: z.array(id),
  styles: z.array(throwStyleSchema).min(1),
  topics: z.array(topicSchema).min(1),
  origin: z.enum(["app-original", "external-reference"]),
  /** Optional script for the camera + voice "Live Coach" (src/features/live-coach). */
  live: liveScriptSchema.optional(),
  /** Honest statement of the evidence behind the drill. Must not claim scientific validation. */
  evidenceNote: z
    .string()
    .min(1)
    .refine((s) => !/\b(proven|clinically|guarantee[sd]?)\b|(?<!not )\bscientifically (shown|proven|validated)\b/i.test(s), {
      message: "evidenceNote must not claim scientific validation",
    }),
});
export type Drill = z.infer<typeof drillSchema>;

/** The training gear a drill needs ("none" = bodyweight only). */
export function drillGear(d: Pick<Drill, "gear">): Gear[] {
  return d.gear ?? ["none"];
}

/** Workouts: strength, power, balance and mobility work for the body, not throwing technique. */
export function isWorkout(d: Pick<Drill, "topics">): boolean {
  return d.topics.includes("fitness");
}
