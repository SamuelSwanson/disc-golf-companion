/**
 * Training batch storage (Training mode) and export.
 *
 *   saveTrainingItem(item)      // put; survives refresh/crash (IndexedDB)
 *   listTrainingItems()         // oldest first
 *   exportTrainingBatch(items)  // → { public: Dataset | null, private: Dataset | null }
 *
 * Training items live in their OWN table (db.trainingItems): nothing here touches `analyses`, so
 * labelling clips never adds them to the owner's history.
 */
import { KEY_LABEL_EVENTS } from "../../core/events/types";
import { db } from "../db";
import { isPrivateThrow, makeDataset, type Dataset, type DatasetThrow } from "../dataset/schema";
import type { TrainingItemRecord } from "./types";

export async function saveTrainingItem(item: TrainingItemRecord): Promise<void> {
  await db.trainingItems.put({ ...item, updatedAt: new Date().toISOString() });
}

export async function getTrainingItem(id: string): Promise<TrainingItemRecord | undefined> {
  return db.trainingItems.get(id);
}

/** Oldest first. */
export async function listTrainingItems(): Promise<TrainingItemRecord[]> {
  return db.trainingItems.orderBy("createdAt").toArray();
}

export async function deleteTrainingItem(id: string): Promise<void> {
  await db.trainingItems.delete(id);
}

/** Number of confirmed labels on a throw. */
export function labelCount(t: Pick<DatasetThrow, "labels">): number {
  return KEY_LABEL_EVENTS.filter((k) => t.labels[k]).length;
}

/** Training item → dataset throw: drops the local-only fields (clip file name, throw number). */
export function trainingItemToDatasetThrow(item: TrainingItemRecord): DatasetThrow {
  const { clipName: _clip, throwInClip: _n, ...rest } = item;
  void _clip;
  void _n;
  return rest;
}

export interface TrainingExport {
  /** Throws that may go in the public repository (datasets/). Null when there are none. */
  public: Dataset | null;
  /** "Pro clip — no permission yet" throws: datasets/private/ only. Null when there are none. */
  private: Dataset | null;
}

/** Splits the batch into the public file and the private (pro, no permission yet) file. Items with no labels are left out. */
export function exportTrainingBatch(items: readonly TrainingItemRecord[], now: Date = new Date()): TrainingExport {
  const labelled = items.filter((t) => labelCount(t) > 0).map(trainingItemToDatasetThrow);
  const pub = labelled.filter((t) => !isPrivateThrow(t));
  const priv = labelled.filter((t) => isPrivateThrow(t));
  return { public: pub.length ? makeDataset(pub, now) : null, private: priv.length ? makeDataset(priv, now) : null };
}

/** Download file names: the private one says so in its name. */
export function trainingFileNames(date: Date = new Date()): { public: string; private: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  const d = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return { public: `training-${d}.json`, private: `training-${d}-PRIVATE-pro-no-permission.json` };
}
