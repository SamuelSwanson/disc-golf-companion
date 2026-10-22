import { beforeEach, describe, expect, it } from "vitest";
import { makeSyntheticThrow } from "../../core/events/testing/syntheticThrow";
import { db } from "../db";
import { makeAnalysis, resetDb } from "../testing/fixtures";
import type { VideoAnalysisRecord } from "../types";
import { MANUAL_DETECTOR_VERSION, type DetectedEvent } from "../../core/events/types";
import { correctionLabels, correctionToReferenceInput, createDataset, datasetThrowToRecord, importDataset, isCorrectedAnalysis, isLabelledReference, recordToDatasetThrow, recordToReferenceInput } from "./dataset";
import { datasetThrowToReference, parseDataset, serializeDataset } from "./schema";

beforeEach(resetDb);

function labelled(over: Partial<VideoAnalysisRecord> = {}): VideoAnalysisRecord {
  const clip = makeSyntheticThrow({ fps: 240, pocketArm: true });
  return makeAnalysis({
    fps: 30,
    captureFps: 240,
    frames: clip.frames.map((f) => ({ ...f, timeMs: f.timeMs * 8 })),
    reference: {
      isReference: true,
      thrower: "Friend A",
      source: "Own clip, OK to use",
      labels: {
        "plant-foot-contact": { frame: clip.truth.plantFrame, confirmedAt: "2026-10-12T10:00:00.000Z" },
        "power-pocket": { frame: clip.truth.powerPocketFrame as number, confirmedAt: "2026-10-12T10:01:00.000Z" },
      },
    },
    ...over,
  });
}

describe("labelled-throw dataset", () => {
  it("only analyses marked as reference WITH confirmed labels count", () => {
    expect(isLabelledReference(labelled())).toBe(true);
    expect(isLabelledReference(makeAnalysis())).toBe(false);
    expect(isLabelledReference(labelled({ reference: { isReference: true, thrower: "", source: "", labels: {} } }))).toBe(false);
    expect(isLabelledReference(labelled({ reference: { ...labelled().reference!, isReference: false } }))).toBe(false);
  });

  it("round-trips through JSON: export → parse → same throw, skeleton and labels only (no thumbnail, file name or notes)", async () => {
    const rec = labelled({ notes: "private note", thumbnail: "data:image/jpeg;base64,AAAA" });
    await db.analyses.bulkPut([rec, makeAnalysis()]);
    const d = await createDataset(new Date("2026-10-12T12:00:00Z"));
    expect(d.throws).toHaveLength(1);
    const text = serializeDataset(d);
    expect(text).not.toMatch(/data:image|"thumbnail"|private note|\.mp4|"notes"/);
    const parsed = parseDataset(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.dataset.throws[0]).toEqual(recordToDatasetThrow(rec));
    expect(parsed.dataset.throws[0]).toMatchObject({ playbackFps: 30, captureFps: 240, thrower: "Friend A", view: "side" });
    // The benchmark sees the same throw whether it comes from the app or from the file.
    expect(datasetThrowToReference(parsed.dataset.throws[0]!)).toEqual(recordToReferenceInput(rec));
  });

  it("rejects broken files with a readable reason, and drops unknown fields", () => {
    expect(parseDataset("not json")).toMatchObject({ ok: false });
    expect(parseDataset(JSON.stringify({ format: "something-else", formatVersion: 1, exportedAt: "2026-10-12T00:00:00Z", throws: [] }))).toMatchObject({ ok: false });
    const t = { ...recordToDatasetThrow(labelled()), thumbnail: "data:image/png;base64,AAAA" };
    const bad = { ...t, id: "b", frames: [{ frameIndex: 0, timeMs: 0, landmarks: [{ x: 1 }] }] };
    const env = (throws: unknown[]) => JSON.stringify({ format: "disc-golf-companion-dataset", formatVersion: 1, exportedAt: "2026-10-12T00:00:00Z", throws });
    const res = parseDataset(env([t, bad]));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Throw 2 .*frames/);
    const good = parseDataset(env([t, t]));
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.dataset.throws).toHaveLength(1);
      expect(good.warnings.join(" ")).toMatch(/twice/);
      expect("thumbnail" in good.dataset.throws[0]!).toBe(false);
    }
  });

  it("import adds new throws as labelled analyses and never duplicates or overwrites", async () => {
    const rec = labelled();
    await db.analyses.put(rec);
    const d = await createDataset();
    await resetDb();
    expect(await importDataset(d)).toEqual({ added: 1, skipped: 0 });
    expect(await importDataset(d)).toEqual({ added: 0, skipped: 1 });
    expect(await db.analyses.count()).toBe(1);
    const stored = (await db.analyses.get(rec.id))!;
    expect(stored).toMatchObject({ fps: 30, captureFps: 240, thumbnail: null, reference: { isReference: true, thrower: "Friend A" } });
    // Confirmed labels become hand marks, timed in real-world ms (file time ÷ 8).
    const plant = stored.events.find((e) => e.type === "plant-foot-contact")!;
    expect(plant).toMatchObject({ status: "manual", frame: rec.reference!.labels["plant-foot-contact"]!.frame });
    expect(plant.timeMs).toBeCloseTo((plant.frame! * 1000) / 240, 6);
    expect(datasetThrowToRecord(recordToDatasetThrow(rec)).frames).toEqual(rec.frames);
  });
});

describe("moments fixed by hand count as labels (opt-in)", () => {
  const mark = (type: DetectedEvent["type"], frame: number | null, status: DetectedEvent["status"] = "manual", detectorVersion = MANUAL_DETECTOR_VERSION): DetectedEvent => ({
    type, status, frame, timeMs: frame === null ? null : frame * 10, uncertaintyMs: 5, confidence: "high", note: "", detectorVersion,
  });

  it("only hand-marked key moments with a frame become labels", () => {
    const rec = makeAnalysis({
      events: [
        mark("plant-foot-contact", 40),
        mark("power-pocket", 52),
        mark("release", null, "not-detected"), // cleared by hand: says nothing about where release is
        mark("max-reach-back", 45, "auto", "reach-back-v1"), // automatic guess, not a correction
        mark("brace-established", 55), // not a key label moment
      ],
    });
    expect(correctionLabels(rec)).toEqual({ "plant-foot-contact": 40, "power-pocket": 52 });
    expect(isCorrectedAnalysis(rec)).toBe(true);
    expect(correctionToReferenceInput(rec).labels).toEqual({ "plant-foot-contact": 40, "power-pocket": 52 });
  });

  it("samples, untouched analyses and labelled references don't count as corrections", () => {
    expect(isCorrectedAnalysis(makeAnalysis({ events: [] }))).toBe(false);
    expect(isCorrectedAnalysis(makeAnalysis({ isSample: true, events: [mark("plant-foot-contact", 40)] }))).toBe(false);
    expect(isCorrectedAnalysis(labelled({ events: [mark("plant-foot-contact", 40)] }))).toBe(false);
  });

  it("the dataset export adds corrected analyses only when asked", async () => {
    const fixed = makeAnalysis({ id: "fixed", events: [mark("plant-foot-contact", 40)] });
    await db.analyses.bulkPut([labelled({ id: "ref" }), fixed, makeAnalysis({ id: "plain", events: [] })]);
    expect((await createDataset()).throws.map((t) => t.id)).toEqual(["ref"]);
    const d = await createDataset(new Date(), { includeCorrections: true });
    expect(d.throws.map((t) => t.id).sort()).toEqual(["fixed", "ref"]);
    const t = d.throws.find((x) => x.id === "fixed")!;
    expect(t.labels).toEqual({ "plant-foot-contact": { frame: 40, confirmedAt: fixed.updatedAt } });
    expect(parseDataset(serializeDataset(d)).ok).toBe(true);
  });
});
