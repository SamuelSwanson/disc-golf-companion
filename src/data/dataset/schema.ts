/**
 * Labelled-throw DATASET format (version 1): skeleton data + confirmed labels, for measuring
 * detector accuracy now and training a model later. See datasets/README.md.
 *
 * It contains NO video, NO images and NO thumbnails — only pose landmarks per frame, the clip's
 * frame rates and size, the throw setup, the labeller's notes and the confirmed key-moment frames.
 *
 * This file is pure (zod + types only, no database), so the Node benchmark script can use it.
 */
import { z } from "zod";
import type { ReferenceThrowInput } from "../../core/benchmark";
import { KEY_LABEL_EVENTS, type KeyLabelEvent } from "../../core/events/types";
import type { PoseFrame } from "../../core/pose/types";
import { validateFrames } from "../backup/schema";

export const DATASET_FORMAT = "disc-golf-companion-dataset";

/** Where a labelled clip came from (Training mode). */
export const SOURCE_KINDS = ["own", "friend", "pro-permission", "pro-no-permission"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  own: "My own clip",
  friend: "A friend's clip (they're OK with it)",
  "pro-permission": "Pro clip — permission given",
  "pro-no-permission": "Pro clip — no permission yet (kept private)",
};

/** True when a throw must be kept out of the public repository (datasets/private/ only). */
export function isPrivateThrow(t: { sourceKind?: SourceKind }): boolean {
  return t.sourceKind === "pro-no-permission";
}
export const DATASET_FORMAT_VERSION = 1;

const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), { message: "Expected a date (ISO 8601 text)" });
const positive = z.number().refine((n) => Number.isFinite(n) && n > 0, { message: "Expected a number greater than 0" });

const framesSchema = z.custom<PoseFrame[]>().superRefine((value, ctx) => {
  const err = validateFrames(value);
  if (err) ctx.addIssue({ code: "custom", message: err });
});

export const datasetLabelSchema = z.object({
  /** Frame index in the clip (same numbering as frames[].frameIndex). */
  frame: z.number().int().min(0),
  confirmedAt: isoDate,
});

/** One labelled throw. Unknown fields are DROPPED on import (z.object strips them). */
export const datasetThrowSchema = z.object({
  /** Stable id (the analysis id); used to avoid duplicates when importing. */
  id: z.string().min(1).max(200),
  title: z.string().max(500),
  thrower: z.string().max(500),
  /** Source / permission note. */
  source: z.string().max(2000),
  createdAt: isoDate,
  updatedAt: isoDate,
  style: z.enum(["backhand", "forehand"]),
  handedness: z.enum(["right", "left"]),
  view: z.enum(["side", "rear", "front-oblique", "other"]),
  targetDirection: z.enum(["image-left", "image-right", "away-from-camera", "toward-camera"]),
  /** Frames per second of the video file as it plays; pose frames were sampled at this rate. */
  playbackFps: positive,
  /** Frames per second the camera recorded ("filmed at"). Real time per frame = 1 / captureFps. */
  captureFps: positive,
  video: z.object({
    width: z.number().min(0),
    height: z.number().min(0),
    durationMs: z.number().min(0),
    /** Size + duration + hash of the first MB of the file — lets the app re-attach the same video. Not the video itself. */
    fingerprint: z.string().max(500),
  }),
  poseModel: z.enum(["full", "heavy"]).nullable(),
  /** MediaPipe Pose Landmarker output per sampled frame: 33 landmarks (x, y in 0–1 of the image, z, visibility, presence) or null. */
  frames: framesSchema,
  /** Only moments the person explicitly confirmed. */
  labels: z.partialRecord(z.enum(KEY_LABEL_EVENTS), datasetLabelSchema),
  /**
   * Optional (added with Training mode, no format bump: older readers just ignore it). Where the
   * clip came from, as a fixed choice. "pro-no-permission" throws must stay in datasets/private/
   * (never committed — the repository is public) until the creator gives permission.
   */
  sourceKind: z.enum(SOURCE_KINDS).optional(),
  /**
   * Optional: moments the labeller looked for and marked "can't see it" (e.g. the hips hidden). They
   * are NOT labels; they tell a future model "no reliable answer here" rather than "not checked".
   */
  notVisible: z.array(z.enum(KEY_LABEL_EVENTS)).optional(),
});

export type DatasetThrow = z.infer<typeof datasetThrowSchema>;

export const datasetEnvelopeSchema = z.object({
  format: z.literal(DATASET_FORMAT),
  formatVersion: z.number().int().positive(),
  exportedAt: isoDate,
  /** Free-text reminder that this file has skeleton data only. */
  contents: z.string().optional(),
  throws: z.array(z.unknown()),
});

export interface Dataset {
  format: typeof DATASET_FORMAT;
  formatVersion: typeof DATASET_FORMAT_VERSION;
  exportedAt: string;
  contents: string;
  landmarkModel: string;
  throws: DatasetThrow[];
}

export const DATASET_CONTENTS_NOTE =
  "Skeleton (pose landmark) data and confirmed key-moment labels only. No video, no images, no thumbnails.";

export type DatasetParseResult =
  | { ok: true; dataset: Dataset; warnings: string[] }
  | { ok: false; error: string };

/** Validates a dataset file. A file with ANY invalid throw is rejected, naming the throw and the problem. */
export function parseDataset(text: string): DatasetParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "This file isn't valid JSON." };
  }
  const env = datasetEnvelopeSchema.safeParse(raw);
  if (!env.success) {
    const issue = env.error.issues[0];
    return { ok: false, error: `This isn't a Disc Golf Companion dataset file (${issue ? `${issue.path.join(".") || "file"}: ${issue.message}` : "unknown problem"}).` };
  }
  const warnings: string[] = [];
  if (env.data.formatVersion > DATASET_FORMAT_VERSION)
    warnings.push(`This dataset was made by a newer version of the app (format ${env.data.formatVersion}); fields this version doesn't know are ignored.`);
  const throws: DatasetThrow[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < env.data.throws.length; i++) {
    const r = datasetThrowSchema.safeParse(env.data.throws[i]);
    if (!r.success) {
      const issue = r.error.issues[0];
      return { ok: false, error: `Throw ${i + 1} is invalid: ${issue ? `${issue.path.join(".")}: ${issue.message}` : "unknown problem"}.` };
    }
    if (seen.has(r.data.id)) {
      warnings.push(`Throw ${i + 1} ("${r.data.title}") appears twice in the file; the second copy was ignored.`);
      continue;
    }
    seen.add(r.data.id);
    throws.push(r.data);
  }
  return {
    ok: true,
    warnings,
    dataset: {
      format: DATASET_FORMAT,
      formatVersion: DATASET_FORMAT_VERSION,
      exportedAt: env.data.exportedAt,
      contents: env.data.contents ?? DATASET_CONTENTS_NOTE,
      landmarkModel: "mediapipe-pose-landmarker (33 points)",
      throws,
    },
  };
}

/** Pretty enough to diff, compact enough for many throws: one line per throw. */
export function serializeDataset(d: Dataset): string {
  const { throws, ...head } = d;
  const body = throws.map((t) => "    " + JSON.stringify(t)).join(",\n");
  const headJson = JSON.stringify(head, null, 2).replace(/\n}$/, "");
  return `${headJson},\n  "throws": [\n${body}\n  ]\n}\n`;
}

export function datasetFileName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `disc-golf-labelled-throws-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
}

/** Dataset throw → benchmark input (confirmed label frames only). */
export function datasetThrowToReference(t: DatasetThrow): ReferenceThrowInput {
  const labels: Partial<Record<KeyLabelEvent, number>> = {};
  for (const k of KEY_LABEL_EVENTS) {
    const l = t.labels[k];
    if (l) labels[k] = l.frame;
  }
  return {
    id: t.id,
    title: t.title,
    thrower: t.thrower,
    setup: { style: t.style, handedness: t.handedness, view: t.view, targetDirection: t.targetDirection },
    playbackFps: t.playbackFps,
    captureFps: t.captureFps,
    aspect: t.video.width > 0 && t.video.height > 0 ? t.video.width / t.video.height : null,
    frames: t.frames,
    labels,
  };
}

/** A dataset envelope around some throws. */
export function makeDataset(throws: DatasetThrow[], now: Date = new Date()): Dataset {
  return {
    format: DATASET_FORMAT,
    formatVersion: DATASET_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    contents: DATASET_CONTENTS_NOTE,
    landmarkModel: "mediapipe-pose-landmarker (33 points)",
    throws,
  };
}

/**
 * Union of two throw lists by id, for saving into a file that already exists: a throw in
 * `incoming` replaces the same id in `existing` only when it is newer (updatedAt); everything else
 * in `existing` is kept, so saving never loses throws labelled on another day or device.
 * Order: existing order, then new ids in incoming order.
 */
export function mergeDatasetThrows(existing: readonly DatasetThrow[], incoming: readonly DatasetThrow[]): { throws: DatasetThrow[]; added: number; updated: number } {
  const byId = new Map(incoming.map((t) => [t.id, t]));
  let updated = 0, added = 0;
  const out = existing.map((t) => {
    const n = byId.get(t.id);
    if (!n) return t;
    byId.delete(t.id);
    if (Date.parse(n.updatedAt) > Date.parse(t.updatedAt)) {
      updated++;
      return n;
    }
    return t;
  });
  for (const t of incoming) if (byId.has(t.id)) { out.push(t); added++; }
  return { throws: out, added, updated };
}
