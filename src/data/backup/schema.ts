/**
 * Backup file format (version 1) and its validation rules.
 *
 * A backup is a single JSON file:
 *
 * {
 *   "app": "disc-golf-companion",
 *   "formatVersion": 1,          // shape of THIS envelope; bump only if the envelope changes
 *   "schemaVersion": 1,          // database schema version the records were exported from
 *   "exportedAt": "2026-10-11T12:00:00.000Z",
 *   "analyses": [ VideoAnalysisRecord, ... ],
 *   "settings": SettingsRecord | null,
 *   "liveSessions": [ LiveSessionRecord, ... ]   // since schemaVersion 4; optional
 *   "guidedSessions": [ GuidedSessionRecord, ... ]   // since schemaVersion 5; optional
 *   "throws": [ ThrowRecord, ... ]   // since schemaVersion 6; optional
 *   "plans": [ PlanRecord, ... ]   // since schemaVersion 7; optional
 * }
 *
 * Compatibility: `liveSessions`, `guidedSessions`, `throws` and `plans` were added without changing the envelope
 * (formatVersion stays 1). Older backups simply have none; older app versions ignore the extra keys.
 *
 * Design notes:
 * - Records use `z.looseObject`, so fields added by a newer version of the app are KEPT
 *   rather than silently dropped when a backup is imported.
 * - Pose frames can be very large (hundreds of frames x 33 landmarks). They are checked by a
 *   hand-written loop (`validateFrames`) instead of a zod schema, which is much faster and
 *   allocates nothing for valid data.
 */
import { z } from "zod";
import { KEY_LABEL_EVENTS, THROW_EVENT_TYPES } from "../../core/events/types";
import type { MeasurementUnit } from "../../core/measurements/types";
import type { PoseFrame } from "../../core/pose/types";
import { LIVE_VIEWS, TEMPOS } from "../../core/live/types";
import type { GuidedSessionRecord, LiveSessionRecord, PlanRecord, SettingsRecord, ThrowRecord, VideoAnalysisRecord } from "../types";

export const BACKUP_APP_ID = "disc-golf-companion";
export const BACKUP_FORMAT_VERSION = 1;

const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), { message: "Expected a date (ISO 8601 text)" });
const finite = z.number().refine(Number.isFinite, { message: "Expected a finite number" });

// ---------- Pose frames (fast path) ----------

const LANDMARK_KEYS = ["x", "y", "z", "visibility", "presence"] as const;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Returns a readable error for the first problem found, or null when the frames are valid. */
export function validateFrames(value: unknown): string | null {
  if (!Array.isArray(value)) return "frames must be a list";
  for (let i = 0; i < value.length; i++) {
    const f = value[i] as Record<string, unknown> | null;
    if (typeof f !== "object" || f === null) return `frames[${i}] is not an object`;
    if (!isFiniteNumber(f.frameIndex) || !Number.isInteger(f.frameIndex) || f.frameIndex < 0) {
      return `frames[${i}].frameIndex must be a whole number ≥ 0`;
    }
    if (!isFiniteNumber(f.timeMs)) return `frames[${i}].timeMs must be a number`;
    const lms = f.landmarks;
    if (lms === null) continue;
    if (!Array.isArray(lms)) return `frames[${i}].landmarks must be a list or null`;
    if (lms.length !== 33) return `frames[${i}].landmarks must contain 33 points (found ${lms.length})`;
    for (let j = 0; j < lms.length; j++) {
      const lm = lms[j] as Record<string, unknown> | null;
      if (typeof lm !== "object" || lm === null) return `frames[${i}].landmarks[${j}] is not an object`;
      for (const k of LANDMARK_KEYS) {
        if (!isFiniteNumber(lm[k])) return `frames[${i}].landmarks[${j}].${k} must be a number`;
      }
    }
  }
  return null;
}

const framesSchema = z.custom<PoseFrame[]>().superRefine((value, ctx) => {
  const err = validateFrames(value);
  if (err) ctx.addIssue({ code: "custom", message: err });
});

// ---------- Events & measurements ----------

const MEASUREMENT_UNITS = ["deg", "ms", "ratio", "px", "bodyHeights", "normalized"] as const satisfies readonly MeasurementUnit[];
// Compile-time check that the list above covers every MeasurementUnit. If this line errors,
// a unit was added in core/measurements/types.ts — add it to MEASUREMENT_UNITS too.
const _allUnitsCovered: MeasurementUnit extends (typeof MEASUREMENT_UNITS)[number] ? true : never = true;
void _allUnitsCovered;

const eventSchema = z.looseObject({
  type: z.enum(THROW_EVENT_TYPES),
  status: z.enum(["auto", "manual", "estimated", "not-detected"]),
  frame: z.number().int().nullable(),
  timeMs: finite.nullable(),
  uncertaintyMs: finite,
  confidence: z.enum(["high", "moderate", "low"]),
  note: z.string(),
  detectorVersion: z.string(),
});

const measurementSchema = z.looseObject({
  id: z.string().min(1),
  label: z.string(),
  value: finite.nullable(),
  unit: z.enum(MEASUREMENT_UNITS),
  kind: z.enum(["measured-2d", "estimate", "manual", "imported"]),
  quality: z.enum(["high", "moderate", "low", "insufficient"]),
  qualityReasons: z.array(z.string()),
  methodId: z.string(),
  view: z.enum(["side", "rear", "front-oblique", "other"]),
  frameRange: z.tuple([z.number(), z.number()]).nullable(),
  uncertaintyMs: finite.optional(),
});

const referenceLabelSchema = z.object({ frame: z.number().int().min(0), confirmedAt: isoDate });

export const referenceInfoSchema = z.looseObject({
  isReference: z.boolean(),
  thrower: z.string().max(500),
  source: z.string().max(2000),
  labels: z.partialRecord(z.enum(KEY_LABEL_EVENTS), referenceLabelSchema),
});

// ---------- Analysis record ----------

export const analysisRecordSchema = z.looseObject({
  id: z.string().min(1).max(200),
  createdAt: isoDate,
  updatedAt: isoDate,
  title: z.string(),
  setup: z.looseObject({
    style: z.enum(["backhand", "forehand"]),
    handedness: z.enum(["right", "left"]),
    view: z.enum(["side", "rear", "front-oblique", "other"]),
    targetDirection: z.enum(["image-left", "image-right", "away-from-camera", "toward-camera"]),
  }),
  video: z.looseObject({
    fileName: z.string(),
    fileSizeBytes: finite,
    mimeType: z.string(),
    durationMs: finite,
    width: finite,
    height: finite,
    estimatedFps: finite.nullable(),
    fingerprint: z.string(),
  }),
  fps: finite.refine((n) => n > 0, { message: "fps must be greater than 0" }),
  captureFps: finite.refine((n) => n > 0, { message: "captureFps must be greater than 0" }).optional(),
  reference: referenceInfoSchema.optional(),
  frames: framesSchema,
  modelUsed: z.enum(["full", "heavy"]).nullable(),
  events: z.array(eventSchema),
  measurements: z.array(measurementSchema),
  notes: z.string(),
  // Only embedded images are allowed: a web address here would make the browser contact
  // another server when the list is shown, which would leak that you opened the app.
  thumbnail: z
    .string()
    .refine((s) => s.startsWith("data:image/"), { message: "thumbnail must be an embedded image (data:image/...)" })
    .nullable(),
  isSample: z.boolean(),
});

// ---------- Settings ----------

export const settingsRecordSchema = z.looseObject({
  id: z.literal("settings"),
  defaultHandedness: z.enum(["right", "left"]),
  defaultStyle: z.enum(["backhand", "forehand"]),
  units: z.enum(["mph", "kmh"]),
  poseModel: z.enum(["full", "heavy"]),
  heavyModelConsent: z.boolean(),
  lastBackupAt: isoDate.nullable(),
  countCorrectionsAsLabels: z.boolean().optional(),
});

// ---------- Live Coach sessions ----------

const passRate = finite.refine((n) => n >= 0 && n <= 1, { message: "passRate must be between 0 and 1" });
const count = z.number().int().min(0);

export const liveSessionRecordSchema = z.looseObject({
  id: z.string().min(1).max(200),
  drillId: z.string().min(1).max(200),
  startedAt: isoDate,
  endedAt: isoDate,
  totalReps: count,
  views: z.array(z.looseObject({ view: z.enum(LIVE_VIEWS), reps: count, target: count })),
  checks: z.array(
    z.looseObject({
      id: z.string(),
      label: z.string(),
      judged: count,
      passed: count,
      close: count,
      failed: count,
      unknown: count,
      passRate: passRate.nullable(),
    }),
  ),
  mostCommonFault: z.looseObject({ id: z.string(), label: z.string(), count }).nullable(),
  suggestedDrillId: z.string().nullable(),
  freeReps: z.boolean(),
  tempo: z.enum(TEMPOS).nullable(),
});

// ---------- Guided Sessions ----------

const score100 = finite.refine((n) => n >= 0 && n <= 100, { message: "score must be between 0 and 100" });
const viewSet = z.looseObject({ score: score100.nullable(), throwScores: z.array(score100.nullable()), spread: finite.nullable() });
const guidedView = z.enum(["side", "rear"]);
const scoreChange = z.looseObject({ delta: finite, clear: z.boolean() });
// `views`, `viewChanges` and the `view` of focus and items came with the side + rear test sets;
// they're optional so sessions saved before still import.
const throwSet = viewSet.extend({ views: z.looseObject({ side: viewSet.optional(), rear: viewSet.optional() }).optional() });

export const guidedSessionRecordSchema = z.looseObject({
  id: z.string().min(1).max(200),
  startedAt: isoDate,
  endedAt: isoDate,
  view: guidedView,
  style: z.enum(["backhand", "forehand"]),
  handedness: z.enum(["right", "left"]),
  playerSource: z.enum(["auto", "user"]),
  before: throwSet,
  after: throwSet.nullable(),
  change: scoreChange.nullable(),
  viewChanges: z.looseObject({ side: scoreChange.optional(), rear: scoreChange.optional() }).optional(),
  focus: z.array(z.looseObject({ ruleId: z.string(), title: z.string(), seenIn: count, throws: count, view: guidedView.optional() })),
  drills: z.array(z.looseObject({ id: z.string(), status: z.enum(["todo", "now", "done", "skipped"]), reps: count })),
  items: z.array(z.looseObject({ key: z.string(), label: z.string(), before: finite, after: finite, delta: finite, view: guidedView.optional() })),
  captureFps: finite.nullable(),
});

// ---------- Throws ----------

const optionalNumber = finite.optional();

export const throwRecordSchema = z.looseObject({
  id: z.string().min(1).max(200),
  source: z.enum(["techdisc", "csv", "manual", "camera", "watch"]),
  sourceId: z.string().max(200).nullable(),
  dedupeKey: z.string().min(1).max(400),
  thrownAt: isoDate,
  style: z.enum(["backhand", "forehand"]).nullable(),
  styleRaw: z.string().max(200).nullable(),
  shapeRaw: z.string().max(200).nullable(),
  metrics: z.looseObject({
    speedMps: optionalNumber,
    spinRpm: optionalNumber,
    launchDeg: optionalNumber,
    noseDeg: optionalNumber,
    hyzerDeg: optionalNumber,
    wobbleDeg: optionalNumber,
    advanceRatio: optionalNumber,
    distanceM: optionalNumber,
  }),
  tags: z.string().max(2000),
  notes: z.string().max(5000),
  importInfo: z
    .looseObject({
      batchId: z.string().min(1).max(200),
      fileName: z.string().max(500),
      importedAt: isoDate,
      line: z.number().int().min(1),
      format: z.enum(["techdisc", "mapped"]),
    })
    .nullable(),
});

// ---------- 2-week plans ----------

const tempo = z.enum(TEMPOS);

export const planRecordSchema = z.looseObject({
  id: z.string().min(1).max(200),
  createdAt: isoDate,
  sessionId: z.string().max(200).nullable(),
  style: z.enum(["backhand", "forehand"]),
  fixes: z.array(z.looseObject({ ruleId: z.string(), title: z.string() })),
  startScore: score100.nullable(),
  days: z.array(
    z.looseObject({
      day: z.number().int().min(1).max(60),
      kind: z.enum(["practice", "retest"]),
      tempo: tempo.nullable(),
      minutes: finite,
      drills: z.array(z.looseObject({ drillId: z.string().min(1), ruleId: z.string().nullable(), tempo, reps: count, minutes: finite })),
      completedAt: isoDate.nullable(),
      summary: z
        .looseObject({
          startedAt: isoDate,
          endedAt: isoDate,
          drills: z.array(z.looseObject({ drillId: z.string().min(1), reps: count, target: count, status: z.enum(["done", "skipped", "todo"]) })),
        })
        .optional(),
    }),
  ),
  retest: z.looseObject({ sessionId: z.string().max(200).nullable(), score: score100.nullable() }).nullable(),
  endedAt: isoDate.nullable(),
});

// ---------- Envelope ----------

/** First pass: checks the outer shape only. Records are validated one by one afterwards so
 * errors can say WHICH record is broken. */
export const envelopeSchema = z.object({
  app: z.string(),
  formatVersion: z.number().int().positive(),
  schemaVersion: z.number().int().positive(),
  exportedAt: isoDate,
  analyses: z.array(z.unknown()),
  settings: z.unknown().optional(),
  /** Added with database schema 4. Absent in older backups. */
  liveSessions: z.array(z.unknown()).optional(),
  /** Added with database schema 5. Absent in older backups. */
  guidedSessions: z.array(z.unknown()).optional(),
  /** Added with database schema 6. Absent in older backups. */
  throws: z.array(z.unknown()).optional(),
  /** Added with database schema 7. Absent in older backups. */
  plans: z.array(z.unknown()).optional(),
});

export interface Backup {
  app: typeof BACKUP_APP_ID;
  formatVersion: typeof BACKUP_FORMAT_VERSION;
  schemaVersion: number;
  exportedAt: string;
  analyses: VideoAnalysisRecord[];
  settings: SettingsRecord | null;
  /** Saved Live Coach sessions (empty for backups made before schema 4). */
  liveSessions: LiveSessionRecord[];
  /** Saved Guided Sessions (empty for backups made before schema 5). */
  guidedSessions: GuidedSessionRecord[];
  /** Saved throws, e.g. from a TechDisc CSV (empty for backups made before schema 6). */
  throws: ThrowRecord[];
  /** 2-week plans with their ticked-off days (empty for backups made before schema 7). */
  plans: PlanRecord[];
}

// Compile-time check that the schema output still fits the stored record types.
// If this errors, a field was added/changed in data/types.ts — update the schema above.
type SchemaFits<S, T> = S extends T ? true : never;
const _analysisFits: SchemaFits<z.infer<typeof analysisRecordSchema>, VideoAnalysisRecord> = true;
const _settingsFits: SchemaFits<z.infer<typeof settingsRecordSchema>, SettingsRecord> = true;
void _analysisFits;
void _settingsFits;
const _liveFits: SchemaFits<z.infer<typeof liveSessionRecordSchema>, LiveSessionRecord> = true;
void _liveFits;
const _guidedFits: SchemaFits<z.infer<typeof guidedSessionRecordSchema>, GuidedSessionRecord> = true;
void _guidedFits;
const _throwFits: SchemaFits<z.infer<typeof throwRecordSchema>, ThrowRecord> = true;
void _throwFits;
const _planFits: SchemaFits<z.infer<typeof planRecordSchema>, PlanRecord> = true;
void _planFits;
