/**
 * Labelled reference throws ↔ the local database, and dataset export / import.
 *
 *   EXPORT:  const d = await createDataset();      // every analysis marked as a reference with ≥ 1 confirmed label
 *            createDataset(now, { includeCorrections: true })   // + moments fixed by hand in Video Analysis (opt-in)
 *            downloadText(serializeDataset(d), datasetFileName());
 *   IMPORT:  const parsed = parseDataset(text);    // validate (no writes)
 *            const result = await importDataset(parsed.dataset);   // adds new throws, skips ids already here
 *
 * Import never overwrites: a throw whose id is already on this device is skipped (your copy is
 * kept), so importing the same file twice adds nothing.
 */
import type { ReferenceThrowInput } from "../../core/benchmark";
import { THROW_EVENT_TYPES, KEY_LABEL_EVENTS, MANUAL_DETECTOR_VERSION, type DetectedEvent, type KeyLabelEvent } from "../../core/events/types";
import { db } from "../db";
import type { ReferenceInfo, VideoAnalysisRecord } from "../types";
import { DATASET_CONTENTS_NOTE, DATASET_FORMAT, DATASET_FORMAT_VERSION, type Dataset, type DatasetThrow } from "./schema";

/** Capture ("filmed at") fps of a record: captureFps, or fps for older records. */
export function captureFpsOf(r: Pick<VideoAnalysisRecord, "fps" | "captureFps">): number {
  return r.captureFps !== undefined && Number.isFinite(r.captureFps) && r.captureFps > 0 ? r.captureFps : r.fps;
}

/** Confirmed labels of a record, as frame numbers. */
export function confirmedLabels(ref: ReferenceInfo | undefined | null): Partial<Record<KeyLabelEvent, number>> {
  const out: Partial<Record<KeyLabelEvent, number>> = {};
  if (!ref) return out;
  for (const k of KEY_LABEL_EVENTS) {
    const l = ref.labels[k];
    if (l && Number.isInteger(l.frame) && l.frame >= 0) out[k] = l.frame;
  }
  return out;
}

/** A labelled reference = marked as reference and at least one confirmed label. */
export function isLabelledReference(r: Pick<VideoAnalysisRecord, "reference">): boolean {
  return !!r.reference?.isReference && Object.keys(confirmedLabels(r.reference)).length > 0;
}

/**
 * Moments the user fixed by hand in normal Video Analysis (manual events with a frame), as labels.
 * Cleared moments ("not there") are left out: they say nothing about where the moment is.
 */
export function correctionLabels(r: Pick<VideoAnalysisRecord, "events">): Partial<Record<KeyLabelEvent, number>> {
  const out: Partial<Record<KeyLabelEvent, number>> = {};
  for (const e of r.events) {
    if (e.status !== "manual" || e.detectorVersion !== MANUAL_DETECTOR_VERSION) continue;
    if (!(KEY_LABEL_EVENTS as readonly string[]).includes(e.type) || e.frame === null || !Number.isInteger(e.frame) || e.frame < 0) continue;
    const k = e.type as KeyLabelEvent;
    if (out[k] === undefined) out[k] = e.frame;
  }
  return out;
}

/**
 * An analysis whose hand corrections can count as labels (when the owner opts in): not a sample,
 * not already a labelled reference (its confirmed labels win), and at least one corrected moment.
 */
export function isCorrectedAnalysis(r: Pick<VideoAnalysisRecord, "events" | "isSample" | "reference">): boolean {
  return !r.isSample && !isLabelledReference(r) && Object.keys(correctionLabels(r)).length > 0;
}

export function recordToReferenceInput(r: VideoAnalysisRecord): ReferenceThrowInput {
  return {
    id: r.id,
    title: r.title,
    thrower: r.reference?.thrower ?? "",
    setup: r.setup,
    playbackFps: r.fps,
    captureFps: captureFpsOf(r),
    aspect: r.video.width > 0 && r.video.height > 0 ? r.video.width / r.video.height : null,
    frames: r.frames,
    labels: confirmedLabels(r.reference),
  };
}

/** A corrected analysis as a labelled throw: its hand-fixed moments are the labels. */
export function correctionToReferenceInput(r: VideoAnalysisRecord): ReferenceThrowInput {
  return { ...recordToReferenceInput(r), labels: correctionLabels(r) };
}

/** Saved record → dataset throw. Skeleton and labels only: no thumbnail, no file name, no notes. */
export function recordToDatasetThrow(r: VideoAnalysisRecord): DatasetThrow {
  const ref = r.reference;
  const labels: DatasetThrow["labels"] = {};
  for (const k of KEY_LABEL_EVENTS) {
    const l = ref?.labels[k];
    if (l) labels[k] = { frame: l.frame, confirmedAt: l.confirmedAt };
  }
  return {
    id: r.id,
    title: r.title,
    thrower: ref?.thrower ?? "",
    source: ref?.source ?? "",
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    style: r.setup.style,
    handedness: r.setup.handedness,
    view: r.setup.view,
    targetDirection: r.setup.targetDirection,
    playbackFps: r.fps,
    captureFps: captureFpsOf(r),
    video: { width: r.video.width, height: r.video.height, durationMs: r.video.durationMs, fingerprint: r.video.fingerprint },
    poseModel: r.modelUsed,
    frames: r.frames,
    labels,
  };
}

/**
 * Dataset throw → a saved analysis. Confirmed labels become hand-marked events; everything else is
 * re-detected when the analysis is opened. No video or thumbnail (there is none in the file).
 */
export function datasetThrowToRecord(t: DatasetThrow): VideoAnalysisRecord {
  const fps = t.captureFps;
  const events: DetectedEvent[] = [];
  for (const type of THROW_EVENT_TYPES) {
    const l = (t.labels as Partial<Record<string, { frame: number }>>)[type];
    if (!l) continue;
    const pose = t.frames.find((f) => f.frameIndex === l.frame);
    const playbackMs = pose?.timeMs ?? ((l.frame + 0.5) * 1000) / t.playbackFps;
    events.push({
      type,
      status: "manual",
      frame: l.frame,
      timeMs: (playbackMs * t.playbackFps) / fps,
      uncertaintyMs: 500 / fps,
      confidence: "high",
      note: "Confirmed label (imported).",
      detectorVersion: MANUAL_DETECTOR_VERSION,
    });
  }
  return {
    id: t.id,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    title: t.title,
    setup: { style: t.style, handedness: t.handedness, view: t.view, targetDirection: t.targetDirection },
    video: {
      fileName: `${t.title || "labelled throw"} (imported skeleton, no video)`,
      fileSizeBytes: 0,
      mimeType: "",
      durationMs: t.video.durationMs,
      width: t.video.width,
      height: t.video.height,
      estimatedFps: null,
      fingerprint: t.video.fingerprint,
    },
    fps: t.playbackFps,
    captureFps: t.captureFps,
    frames: t.frames,
    modelUsed: t.poseModel,
    events,
    measurements: [],
    notes: "",
    thumbnail: null,
    isSample: false,
    reference: { isReference: true, thrower: t.thrower, source: t.source, labels: { ...t.labels } },
  };
}

export async function listReferenceRecords(): Promise<VideoAnalysisRecord[]> {
  const all = await db.analyses.orderBy("createdAt").toArray();
  return all.filter(isLabelledReference);
}

/** A corrected analysis as a dataset throw: hand-fixed moments become labels, confirmed at the record's last update. */
export function correctionToDatasetThrow(r: VideoAnalysisRecord): DatasetThrow {
  const labels: DatasetThrow["labels"] = {};
  for (const [k, frame] of Object.entries(correctionLabels(r)) as [KeyLabelEvent, number][]) labels[k] = { frame, confirmedAt: r.updatedAt };
  return { ...recordToDatasetThrow(r), thrower: r.reference?.thrower || "Me", source: r.reference?.source || "Own clip (moments fixed in Video Analysis)", labels };
}

export async function listCorrectedRecords(): Promise<VideoAnalysisRecord[]> {
  const all = await db.analyses.orderBy("createdAt").toArray();
  return all.filter(isCorrectedAnalysis);
}

export interface CreateDatasetOptions {
  /** Also export analyses whose moments were fixed by hand in Video Analysis (opt-in setting). */
  includeCorrections?: boolean;
}

export async function createDataset(now: Date = new Date(), opts: CreateDatasetOptions = {}): Promise<Dataset> {
  const refs = await listReferenceRecords();
  const corrected = opts.includeCorrections ? await listCorrectedRecords() : [];
  return {
    format: DATASET_FORMAT,
    formatVersion: DATASET_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    contents: DATASET_CONTENTS_NOTE,
    landmarkModel: "mediapipe-pose-landmarker (33 points)",
    throws: [...refs.map(recordToDatasetThrow), ...corrected.map(correctionToDatasetThrow)],
  };
}

export interface DatasetImportResult {
  added: number;
  /** Ids already on this device (kept as they are). */
  skipped: number;
}

/** Adds throws whose id isn't on this device yet. Never overwrites. */
export async function importDataset(d: Dataset): Promise<DatasetImportResult> {
  let added = 0, skipped = 0;
  await db.transaction("rw", db.analyses, async () => {
    for (const t of d.throws) {
      if (await db.analyses.get(t.id)) {
        skipped++;
        continue;
      }
      await db.analyses.add(datasetThrowToRecord(t));
      added++;
    }
  });
  return { added, skipped };
}

/** Starts a download of text as a file (browser only). */
export function downloadText(text: string, fileName: string, type = "application/json"): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
