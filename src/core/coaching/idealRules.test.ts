// Rules take every threshold from the ideal-positions table; window variants are preferred when the
// single-frame event is weak. Synthetic measurements only.
import { describe, expect, it } from "vitest";
import { COACHING_RULES } from "../../content/rules";
import { getDrill } from "../../content/drills";
import { THROW_EVENT_TYPES, type DetectedEvent, type ThrowEventType } from "../events/types";
import { MEASUREMENT_CATALOG, type MeasurementId } from "../measurements/catalog";
import { IDEAL_RANGES } from "../measurements/idealRanges";
import type { Measurement, Quality } from "../measurements/types";
import type { CameraView, ThrowSetup } from "../pose/types";
import { measurementIdsUsedByRules, pickVariant, runCoaching } from "./engine";
import { idealTrigger } from "./idealTrigger";
import type { RuleTrigger } from "./ruleTypes";

const VERDICT = /\b(good|bad|perfect|correct form)\b/i;

function m(id: MeasurementId, value: number, quality: Quality, view: CameraView): Measurement {
  const c = MEASUREMENT_CATALOG[id];
  return { id, label: c.label, value, unit: c.unit, kind: "estimate", quality, qualityReasons: ["test"], methodId: "test", view, frameRange: [40, 46] };
}

/** Every event type: those in `marks` as given, the rest not detected. */
function events(fps: number, marks: Partial<Record<ThrowEventType, { frame: number; status: DetectedEvent["status"]; confidence?: DetectedEvent["confidence"] }>>): DetectedEvent[] {
  return THROW_EVENT_TYPES.map((type) => {
    const x = marks[type];
    return x
      ? { type, status: x.status, frame: x.frame, timeMs: (x.frame * 1000) / fps, uncertaintyMs: 25, confidence: x.confidence ?? (x.status === "manual" ? "high" : "moderate"), note: "", detectorVersion: x.status === "manual" ? "manual" : "t" }
      : { type, status: "not-detected", frame: null, timeMs: null, uncertaintyMs: 0, confidence: "low", note: "", detectorVersion: "t" };
  });
}

const setup = (view: CameraView, style: ThrowSetup["style"] = "backhand"): ThrowSetup => ({ style, handedness: "right", view, targetDirection: view === "side" ? "image-right" : "away-from-camera" });
const allTriggers = (): Array<{ ruleId: string; t: RuleTrigger }> =>
  COACHING_RULES.flatMap((r) => [...r.triggers, ...(r.windowVariant?.triggers ?? [])].map((t) => ({ ruleId: r.id, t })));

describe("rules read their thresholds from the ideal-positions table", () => {
  it("every trigger (including window variants) names its ideal range and uses one of its band edges", () => {
    for (const { ruleId, t } of allTriggers()) {
      expect(t.ideal, `${ruleId} → ${t.measurementId}`).toBeDefined();
      const r = IDEAL_RANGES[t.ideal!];
      expect(r.measurementIds as readonly string[], `${ruleId}`).toContain(t.measurementId);
      const edges = [r.target.min, r.target.max, r.watch.min, r.watch.max];
      expect(edges, `${ruleId} → ${t.measurementId}`).toContain(t.below ?? t.above);
      expect(t.scale).toBe(r.scale);
    }
  });

  it("behaviour is unchanged: every pre-existing threshold and scale is what it was before the table", () => {
    const before: Array<[string, MeasurementId, "below" | "above", number, number]> = [
      ["low-pose-detection", "pose-detection-rate", "below", 0.8, 0.2],
      ["plant-foot-slide", "plant-foot-drift", "above", 0.05, 0.05],
      ["plant-foot-open", "plant-foot-angle-at-plant", "below", 70, 10],
      ["plant-foot-spins-open", "plant-foot-rotation-after-plant", "above", 30, 15],
      ["head-drift-forward", "head-drift", "above", 0.12, 0.06],
      ["plant-knee-folding", "plant-knee-flex-change", "below", -15, 10],
      ["slow-brace", "interval-plant-to-brace", "above", 150, 50],
      ["short-reach-back", "reach-back-wrist-distance", "below", 0.15, 0.1],
      ["reach-back-drag", "reach-back-hold-time", "above", 120, 40],
      ["large-torso-lean-at-release", "torso-lean-at-release", "above", 35, 10],
      ["bent-elbow-at-release-backhand", "elbow-angle-at-release", "below", 140, 15],
      ["bent-elbow-at-release-forehand", "elbow-angle-at-release", "below", 110, 15],
      ["shoulder-collapse", "shoulder-arm-angle-power-pocket", "below", 90, 10],
      ["shoulder-collapse", "min-shoulder-arm-angle-pull", "below", 80, 10],
      ["elbow-hugging", "arm-torso-angle-power-pocket", "below", 70, 10],
      ["elbow-hugging", "min-arm-torso-angle-pull", "below", 60, 10],
      ["torso-before-pelvis", "interval-pelvis-to-torso-start", "below", 0, 30],
      ["arm-before-torso", "interval-torso-to-arm", "below", 0, 30],
      // Moved −40 → −80 ms on 2026-10-25 (research-based target change, issue #1).
      ["hips-fire-early", "interval-plant-to-pelvis-start", "below", -80, 30],
      ["hips-fire-late", "interval-reach-back-to-pelvis-start", "above", 60, 30],
      ["hips-fire-late", "interval-pelvis-start-to-power-pocket", "below", 20, 30],
      ["short-final-stride", "stride-length", "below", 0.3, 0.1],
    ];
    for (const [ruleId, id, side, v, scale] of before) {
      const t = COACHING_RULES.find((r) => r.id === ruleId)!.triggers.find((x) => x.measurementId === id)!;
      expect(t[side], `${ruleId} ${id}`).toBe(v);
      expect(t[side === "below" ? "above" : "below"]).toBeUndefined();
      expect(t.scale, `${ruleId} ${id}`).toBe(scale);
    }
  });

  it("idealTrigger refuses a measurement the range doesn't judge, and an ambiguous side", () => {
    expect(() => idealTrigger("shoulder-arm-angle", "stride-length", "fault")).toThrow(/does not judge/);
    expect(() => idealTrigger("plant-foot-angle", "plant-foot-angle-at-plant", "fault")).toThrow(/two edges/);
  });

  it("window variants are well formed: catalog ids, triggers among their measurements, drills that exist", () => {
    const ids = new Set(Object.keys(MEASUREMENT_CATALOG));
    for (const r of COACHING_RULES) {
      for (const d of r.drillIds) expect(getDrill(d), `${r.id} → ${d}`).toBeDefined();
      const v = r.windowVariant;
      if (!v) continue;
      for (const id of [...v.requiredMeasurements, ...(v.optionalMeasurements ?? [])]) expect(ids.has(id), `${r.id} → ${id}`).toBe(true);
      for (const t of v.triggers) expect([...v.requiredMeasurements, ...(v.optionalMeasurements ?? [])]).toContain(t.measurementId);
      expect(v.anchorEvents.length).toBeGreaterThan(0);
      expect(v.wording.possible).toBeTruthy();
    }
    expect(measurementIdsUsedByRules()).toContain("shoulder-arm-angle-pull-median");
  });
});

describe("window variants are preferred when the single-frame event is weak", () => {
  const rule = COACHING_RULES.find((r) => r.id === "shoulder-collapse")!;
  const usable = (ids: MeasurementId[]) => (id: MeasurementId) => ids.includes(id);
  const both: MeasurementId[] = ["shoulder-arm-angle-power-pocket", "shoulder-arm-angle-pull-median"];

  it("estimated power pocket → the late-pull window", () => {
    const r = pickVariant(rule, events(120, { "power-pocket": { frame: 50, status: "estimated" } }), usable(both));
    expect(r.rule.requiredMeasurements).toEqual(["shoulder-arm-angle-pull-median"]);
    expect(r.note).toMatch(/because the power pocket was only estimated or uncertain/);
  });

  it("hand-marked power pocket → the single-frame rule", () => {
    const r = pickVariant(rule, events(120, { "power-pocket": { frame: 50, status: "manual" } }), usable(both));
    expect(r.rule).toBe(rule);
    expect(r.note).toBeNull();
  });

  it("automatic event with LOW confidence counts as weak; moderate does not", () => {
    const low = pickVariant(rule, events(120, { "power-pocket": { frame: 50, status: "auto", confidence: "low" } }), usable(both));
    expect(low.note).not.toBeNull();
    const mod = pickVariant(rule, events(120, { "power-pocket": { frame: 50, status: "auto", confidence: "moderate" } }), usable(both));
    expect(mod.note).toBeNull();
  });

  it("single-frame value unusable → the window, with a different note", () => {
    const r = pickVariant(rule, events(120, { "power-pocket": { frame: 50, status: "manual" } }), usable(["shoulder-arm-angle-pull-median"]));
    expect(r.rule.requiredMeasurements).toEqual(["shoulder-arm-angle-pull-median"]);
    expect(r.note).toMatch(/single-frame value wasn't available/);
  });

  it("window not usable → the single-frame rule, even with a weak event", () => {
    const r = pickVariant(rule, events(120, { "power-pocket": { frame: 50, status: "estimated" } }), usable(["shoulder-arm-angle-power-pocket"]));
    expect(r.rule).toBe(rule);
  });

  it("engine: an estimated pocket uses the window's wording, says why, shows the app target, and still recommends the drills", () => {
    const ev = events(120, { "plant-foot-contact": { frame: 40, status: "manual" }, "power-pocket": { frame: 55, status: "estimated" }, release: { frame: 60, status: "manual" } });
    const r = runCoaching({
      setup: setup("rear"),
      fps: 120,
      events: ev,
      measurements: [
        m("shoulder-arm-angle-power-pocket", 120, "low", "rear"), // the single frame would say nothing
        m("shoulder-arm-angle-pull-median", 78, "moderate", "rear"),
        m("shoulder-arm-angle-pull-in-range", 0.3, "moderate", "rear"),
      ],
    });
    const o = r.observations.find((x) => x.ruleId === "shoulder-collapse")!;
    expect(o.confidence).toBe("possible");
    expect(o.explanation).toContain("Over the late part of the pull");
    expect(o.explanation).toContain("about 78°");
    expect(o.explanation).toContain("in 30% of frames");
    expect(o.explanation).toContain("(Read over the late part of the pull rather than at one frame, because the power pocket was only estimated or uncertain.)");
    expect(o.explanation).not.toMatch(VERDICT);
    expect(o.evidence.map((e) => e.id)).toEqual(["shoulder-arm-angle-pull-median", "shoulder-arm-angle-pull-in-range"]);
    expect(o.evidence[0]!.summary).toContain("app target 90° or more");
    expect(o.evidence[1]!.summary).toContain("30%");
    expect(r.recommendations.map((x) => x.drillId)).toEqual(["elbow-ahead-pull-throughs", "pocket-pause-throws"]);
  });

  it("engine: a marked pocket keeps the single-frame rule (and its wording)", () => {
    const ev = events(120, { "power-pocket": { frame: 55, status: "manual" } });
    const r = runCoaching({ setup: setup("rear"), fps: 120, events: ev, measurements: [m("shoulder-arm-angle-power-pocket", 82, "moderate", "rear"), m("shoulder-arm-angle-pull-median", 120, "moderate", "rear")] });
    const o = r.observations.find((x) => x.ruleId === "shoulder-collapse")!;
    expect(o.explanation).toContain("In the power pocket the angle");
    expect(o.explanation).not.toContain("Read over");
  });

  it("engine: without release, the brace window carries plant-knee-folding (release isn't needed for it)", () => {
    const ev = events(120, { "plant-foot-contact": { frame: 40, status: "auto", confidence: "high" } });
    const r = runCoaching({ setup: setup("side"), fps: 120, events: ev, measurements: [m("plant-knee-give-early", -20, "moderate", "side")] });
    const o = r.observations.find((x) => x.ruleId === "plant-knee-folding")!;
    expect(o.explanation).toContain("in the 150 ms after landing");
    expect(o.explanation).toContain("single-frame value wasn't available");
    expect(o.evidence.map((e) => e.id)).toEqual(["plant-knee-give-early", "plant-foot-contact"]);
  });

  it("engine: estimated rotation events → the whole-turn delay for torso-before-pelvis", () => {
    const ev = events(120, {
      "plant-foot-contact": { frame: 40, status: "auto", confidence: "high" },
      "pelvis-rotation-start": { frame: 44, status: "estimated" },
      "torso-rotation-start": { frame: 46, status: "estimated" },
    });
    const r = runCoaching({ setup: setup("rear"), fps: 120, events: ev, measurements: [m("interval-pelvis-to-torso-start", 16, "low", "rear"), m("hip-shoulder-separation-lag", -30, "moderate", "rear")] });
    const o = r.observations.find((x) => x.ruleId === "torso-before-pelvis")!;
    expect(o.explanation).toContain("Lining up the whole turn");
    expect(o.explanation).toContain("30 ms");
  });
});

describe("new window rules", () => {
  it("elbow-trails-chest fires below half of the late pull, shown as a percentage", () => {
    const r = runCoaching({ setup: setup("side"), fps: 120, events: events(120, {}), measurements: [m("elbow-ahead-share-pull", 0.4, "moderate", "side")] });
    const o = r.observations.find((x) => x.ruleId === "elbow-trails-chest")!;
    expect(o.explanation).toContain("in only 40% of frames");
    expect(o.explanation).not.toMatch(VERDICT);
    expect(r.recommendations.map((x) => x.drillId)).toContain("elbow-ahead-pull-throughs");
    const ok = runCoaching({ setup: setup("side"), fps: 120, events: events(120, {}), measurements: [m("elbow-ahead-share-pull", 0.6, "moderate", "side")] });
    expect(ok.observations.find((x) => x.ruleId === "elbow-trails-chest")).toBeUndefined();
  });

  it("finish-off-balance is a direct observation that can be supported", () => {
    const ev = events(120, { release: { frame: 60, status: "manual" } });
    const r = runCoaching({ setup: setup("side"), fps: 120, events: ev, measurements: [m("follow-through-sway", 0.14, "high", "side")] });
    const o = r.observations.find((x) => x.ruleId === "finish-off-balance")!;
    expect(o.confidence).toBe("supported");
    expect(o.explanation).toContain("0.14 body heights");
    expect(r.recommendations.map((x) => x.drillId)).toContain("finish-and-hold");
    const fh = runCoaching({ setup: setup("side", "forehand"), fps: 120, events: ev, measurements: [m("follow-through-sway", 0.14, "high", "side")] });
    expect(fh.recommendations.map((x) => x.drillId)).toContain("finish-and-hold");
  });
});
