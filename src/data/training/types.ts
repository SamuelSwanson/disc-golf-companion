import type { DatasetThrow } from "../dataset/schema";

/**
 * One labelled throw in the local TRAINING BATCH (Training mode). Stored in its own table
 * (`trainingItems`), never in `analyses`, so it never shows up in the owner's history.
 *
 * It is a dataset throw (skeleton + labels only — no video, no images) plus two local-only fields
 * that are dropped on export.
 */
export interface TrainingItemRecord extends DatasetThrow {
  /** File name of the clip it came from, to recognise it in the batch list. Never exported. */
  clipName: string;
  /** 1 for the first throw marked in a clip, 2 for the next… Never exported. */
  throwInClip: number;
}

/** Small key-value records (e.g. the chosen datasets folder handle). */
export interface AppStateRecord {
  id: string;
  value: unknown;
}
