import { describe, expect, it } from "vitest";
import { makeSyntheticThrow } from "../events/testing/syntheticThrow";
import { IDEAL_RANGES } from "../measurements/idealRanges";
import { idealReading, isProvisionalTarget, percentOfText, summarizeValues } from "../measurements/idealWords";
import type { ReferenceThrowInput } from "./index";
import { formatWindowValueTable, labelsAsManualEvents, WINDOW_MEASUREMENT_IDS, windowMeasurementsOnReference, windowValueTable } from "./windowValues";

function reference(id: string, o: Parameters<typeof makeSyntheticThrow>[0]): ReferenceThrowInput {
  const clip = makeSyntheticThrow(o);
  return {
    id, title: id, thrower: "Me", setup: clip.setup,
    playbackFps: clip.fps, captureFps: clip.fps, aspect: clip.aspect, frames: clip.frames,
    labels: { "plant-foot-contact": clip.truth.plantFrame, "max-reach-back": clip.truth.reachBackFrame, release: clip.truth.releaseFrame },
  };
}

describe("ideal wording helpers", () => {
  it("summarises values: median, middle half, extremes and band counts", () => {
    const r = IDEAL_RANGES["shoulder-arm-in-range"]; // target ≥ 0.8, watch ≥ 0.5
    const sum = summarizeValues([0.9, 0.85, 0.6, 0.3, 1], r)!;
    expect(sum).toMatchObject({ n: 5, median: 0.85, min: 0.3, max: 1, p25: 0.6, p75: 0.9 });
    expect(sum.counts).toEqual({ target: 3, watch: 1, fault: 1 });
    expect(summarizeValues([], r)).toBeNull();
  });

  it("reads a value against its range, and marks provisional targets", () => {
    const sa = idealReading("shoulder-arm-angle-pull-median", 85, "backhand")!;
    expect(sa.verdict).toBe("watch");
    expect(sa.targetText).toBe("target 90° or more");
    expect(sa.provisional).toBe(false); // the owner's own definition
    const sway = idealReading("follow-through-sway", 0.2, "backhand")!;
    expect(sway.verdict).toBe("fault");
    expect(sway.provisional).toBe(true); // biomechanics reasoning, hand-picked numbers
    expect(isProvisionalTarget(IDEAL_RANGES["stride-length"])).toBe(true);
    expect(idealReading("max-elbow-extension", 150, "backhand")).toBeUndefined();
    expect(idealReading("shoulder-arm-angle-pull-median", null, "backhand")!.verdict).toBeNull();
  });

  it("shares read as a percentage of the late pull", () => {
    expect(percentOfText("shoulder-arm-angle-pull-in-range", 0.82)).toBe("82% of the late pull");
    expect(percentOfText("elbow-ahead-share-pull", 0.5)).toBe("50% of the late pull");
    expect(percentOfText("shoulder-width-ratio-at-plant", 0.5)).toBeUndefined();
  });
});

describe("window values on labelled throws", () => {
  const throws = [reference("a", { pocketArm: true, fps: 120 }), reference("b", { pocketArm: true, fps: 240 })];

  it("anchors on the confirmed labels as hand marks", () => {
    const ev = labelsAsManualEvents(throws[0]!);
    expect(ev.map((e) => e.type).sort()).toEqual(["max-reach-back", "plant-foot-contact", "release"]);
    expect(ev.every((e) => e.status === "manual")).toBe(true);
  });

  it("measures only window ids, and reports median and spread per view against the bands", () => {
    const ms = windowMeasurementsOnReference(throws[0]!);
    expect(ms.length).toBeGreaterThan(0);
    for (const m of ms) expect(WINDOW_MEASUREMENT_IDS as readonly string[]).toContain(m.id);
    const rows = windowValueTable(throws);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.view).toBe("side");
      expect(r.attempted).toBe(2);
      if (r.summary) {
        expect(r.summary.n).toBe(r.usable);
        expect(r.summary.min).toBeLessThanOrEqual(r.summary.median);
        expect(r.summary.median).toBeLessThanOrEqual(r.summary.max);
        if (r.range) expect(r.summary.counts.target + r.summary.counts.watch + r.summary.counts.fault).toBe(r.usable);
      }
    }
    const text = formatWindowValueTable(rows);
    expect(text).toMatch(/Median/);
    expect(text).toMatch(/Middle half/);
    expect(text.split("\n").length).toBe(rows.length + 2);
  });
});
