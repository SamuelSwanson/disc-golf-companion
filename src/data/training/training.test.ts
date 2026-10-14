import Dexie from "dexie";
import { beforeEach, describe, expect, it } from "vitest";
import { combineDatasetFiles } from "../dataset/bundled";
import { makeDataset, mergeDatasetThrows, parseDataset, serializeDataset, type DatasetThrow } from "../dataset/schema";
import { AppDatabase, db, SCHEMA_VERSION } from "../db";
import { makeAnalysis, makeFrames, resetDb } from "../testing/fixtures";
import { mergeIntoFileText } from "./folderSave";
import { deleteTrainingItem, exportTrainingBatch, listTrainingItems, saveTrainingItem, trainingItemToDatasetThrow } from "./repository";
import type { TrainingItemRecord } from "./types";

let n = 0;
function item(over: Partial<TrainingItemRecord> = {}): TrainingItemRecord {
  n++;
  return {
    id: `t-${n}`, title: `Clip ${n}`, thrower: "Me", source: "Own clip", sourceKind: "own",
    createdAt: new Date(Date.UTC(2026, 9, 1, 0, n)).toISOString(), updatedAt: new Date(Date.UTC(2026, 9, 1, 0, n)).toISOString(),
    style: "backhand", handedness: "right", view: "side", targetDirection: "image-right", playbackFps: 30, captureFps: 240,
    video: { width: 1920, height: 1080, durationMs: 3000, fingerprint: "fp" }, poseModel: "full",
    frames: makeFrames(10), labels: { "plant-foot-contact": { frame: 4, confirmedAt: "2026-10-01T00:00:00.000Z" } },
    notVisible: ["pelvis-rotation-start"], clipName: "IMG_0001.MOV", throwInClip: 1,
    ...over,
  };
}

beforeEach(resetDb);

describe("training batch store", () => {
  it("saves, lists, deletes — and never touches the analyses (history)", async () => {
    await saveTrainingItem(item());
    await saveTrainingItem(item({ view: "rear" }));
    expect((await listTrainingItems()).map((t) => t.view)).toEqual(["side", "rear"]);
    expect(await db.analyses.count()).toBe(0);
    await deleteTrainingItem((await listTrainingItems())[0]!.id);
    expect(await listTrainingItems()).toHaveLength(1);
  });

  it("export drops local-only fields, splits out private pro clips and leaves unlabelled items out", () => {
    const pub = item();
    const priv = item({ sourceKind: "pro-no-permission" });
    const empty = item({ labels: {} });
    const exp = exportTrainingBatch([pub, priv, empty], new Date("2026-10-13T00:00:00Z"));
    expect(exp.public!.throws.map((t) => t.id)).toEqual([pub.id]);
    expect(exp.private!.throws.map((t) => t.id)).toEqual([priv.id]);
    const t = exp.public!.throws[0]!;
    expect("clipName" in t).toBe(false);
    expect("throwInClip" in t).toBe(false);
    // Round-trips through the dataset format, including the new optional fields.
    const parsed = parseDataset(serializeDataset(exp.public!));
    expect(parsed.ok && parsed.dataset.throws[0]).toMatchObject({ sourceKind: "own", notVisible: ["pelvis-rotation-start"] });
    expect(exportTrainingBatch([pub]).private).toBeNull();
  });
});

describe("dataset merge (saving into a file that already exists)", () => {
  const dt = (id: string, updatedAt: string): DatasetThrow => ({ ...trainingItemToDatasetThrow(item({ id })), updatedAt });

  it("keeps existing throws, adds new ones, updates only when newer", () => {
    const m = mergeDatasetThrows([dt("a", "2026-10-01T00:00:00Z"), dt("b", "2026-10-05T00:00:00Z")], [dt("b", "2026-10-02T00:00:00Z"), dt("c", "2026-10-01T00:00:00Z"), dt("a", "2026-10-03T00:00:00Z")]);
    expect(m.throws.map((t) => [t.id, t.updatedAt])).toEqual([["a", "2026-10-03T00:00:00Z"], ["b", "2026-10-05T00:00:00Z"], ["c", "2026-10-01T00:00:00Z"]]);
    expect(m).toMatchObject({ added: 1, updated: 1 });
  });

  it("mergeIntoFileText refuses to overwrite a file it can't read", () => {
    const incoming = makeDataset([dt("a", "2026-10-01T00:00:00Z")]);
    expect(mergeIntoFileText("not json", incoming).ok).toBe(false);
    const fresh = mergeIntoFileText(null, incoming);
    expect(fresh.ok && fresh.total).toBe(1);
    const again = mergeIntoFileText(fresh.ok ? fresh.text : "", makeDataset([dt("b", "2026-10-01T00:00:00Z")]));
    expect(again.ok && again.total).toBe(2);
  });
});

describe("shipped training set", () => {
  const file = (name: string, throws: DatasetThrow[]) => ({ name, text: serializeDataset(makeDataset(throws)) });

  it("combines files, keeps each id once, reports bad files and refuses private pro clips", () => {
    const a = trainingItemToDatasetThrow(item());
    const p = trainingItemToDatasetThrow(item({ sourceKind: "pro-no-permission" }));
    const res = combineDatasetFiles([file("one.json", [a]), file("two.json", [a, p]), { name: "bad.json", text: "{" }]);
    expect(res.throws.map((t) => t.id)).toEqual([a.id]);
    expect(res.files).toEqual(["one.json", "two.json"]);
    expect(res.problems.join(" ")).toMatch(/bad\.json/);
    expect(res.problems.join(" ")).toMatch(/datasets\/private/);
  });
});

describe("database version 3", () => {
  it("adds the training tables to a version-2 database and keeps the analyses as they were", async () => {
    const name = "migration-v2-to-v3";
    const record = { ...makeAnalysis({ title: "Old throw" }), captureFps: 60 };
    const v2 = new Dexie(name);
    v2.version(1).stores({ analyses: "id, createdAt, updatedAt, isSample", settings: "id" });
    v2.version(2).stores({ analyses: "id, createdAt, updatedAt, isSample" });
    await v2.open();
    await v2.table("analyses").put(record);
    v2.close();
    const current = new AppDatabase(name);
    await current.open();
    expect(current.verno).toBe(SCHEMA_VERSION); // opens at the latest version (3 added these tables)
    expect(await current.analyses.get(record.id)).toEqual(record);
    expect(await current.trainingItems.count()).toBe(0);
    await current.trainingItems.put(item());
    expect(await current.trainingItems.where("view").equals("side").count()).toBe(1);
    expect(await current.analyses.count()).toBe(1);
    current.close();
    await Dexie.delete(name);
  });
});
