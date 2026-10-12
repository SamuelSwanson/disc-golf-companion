import { describe, expect, it } from "vitest";
import {
  LIMITATION_NO_USABLE_MEASUREMENTS,
  LIMITATION_PLACEHOLDER_THRESHOLDS,
  LIMITATION_SINGLE_THROW,
  MAX_OBSERVATIONS,
  fpsQualityCap,
  runCoaching,
} from "./engine";
import type { CoachingInput } from "./types";
import type { CoachingRule } from "./ruleTypes";
import type { DetectedEvent, ThrowEventType } from "../events/types";
import type { Measurement, Quality } from "../measurements/types";
import { MEASUREMENT_CATALOG, type MeasurementId } from "../measurements/catalog";
import type { CameraView, ThrowSetup } from "../pose/types";
import { getDrill } from "../../content/drills";

// ---------- helpers ----------
function m(id: MeasurementId, value: number | null, quality: Quality = "high", view: CameraView = "side", frameRange: [number, number] | null = [40, 52]): Measurement {
  const cat = MEASUREMENT_CATALOG[id];
  return {
    id,
    label: cat.label,
    value,
    unit: cat.unit,
    kind: "measured-2d",
    quality,
    qualityReasons: quality === "high" ? [] : ["wrist visibility < 0.5 in 4 of 9 frames"],
    methodId: id,
    view,
    frameRange,
  };
}

function ev(type: ThrowEventType, frame: number | null, confidence: DetectedEvent["confidence"] = "high"): DetectedEvent {
  return {
    type,
    status: frame === null ? "not-detected" : "manual",
    frame,
    timeMs: frame === null ? null : frame * 8,
    uncertaintyMs: 4,
    confidence,
    note: "",
    detectorVersion: "manual",
  };
}

const SIDE_BH: ThrowSetup = { style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" };
const STANDARD_EVENTS = [ev("plant-foot-contact", 40), ev("brace-established", 44), ev("release", 52)];

function input(over: Omit<Partial<CoachingInput>, "setup"> & { setup?: Partial<ThrowSetup> } = {}): CoachingInput {
  return {
    fps: 240,
    events: STANDARD_EVENTS,
    measurements: [],
    ...over,
    setup: { ...SIDE_BH, ...over.setup },
  };
}

// ---------- tests ----------
describe("runCoaching: empty / missing evidence", () => {
  it("returns no observations and only limitations with zero usable measurements", () => {
    const r = runCoaching(input({ measurements: [] }));
    expect(r.observations).toEqual([]);
    expect(r.recommendations).toEqual([]);
    expect(r.limitations).toContain(LIMITATION_NO_USABLE_MEASUREMENTS);
    expect(r.additionalObservationCount).toBe(0);
  });

  it("treats insufficient-quality and null measurements as unusable", () => {
    const r = runCoaching(input({ measurements: [m("plant-foot-drift", 0.3, "insufficient"), m("head-drift", null)] }));
    expect(r.observations).toEqual([]);
    expect(r.limitations).toContain(LIMITATION_NO_USABLE_MEASUREMENTS);
  });

  it("asks the user to mark the release when it's missing", () => {
    const r = runCoaching(
      input({ events: [ev("plant-foot-contact", 40), ev("release", null)], measurements: [m("elbow-angle-at-release", 120), m("stride-length", 0.5)] }),
    );
    expect(r.limitations).toContain("Release not marked — mark it to get arm and timing observations.");
    expect(r.observations.find((o) => o.ruleId === "bent-elbow-at-release-backhand")).toBeUndefined();
  });

  it("says rotation measures need a rear view when filmed from the side", () => {
    const r = runCoaching(input({ measurements: [m("plant-foot-drift", 0.02)] }));
    expect(r.limitations.some((l) => /rear view/i.test(l))).toBe(true);
  });

  it("explains low-quality measurements with their first reason", () => {
    const r = runCoaching(input({ measurements: [m("stride-length", 0.5), m("plant-foot-drift", 0.2, "insufficient")] }));
    expect(r.limitations.some((l) => l.includes("quality too low") && l.includes("wrist visibility"))).toBe(true);
  });

  it("ignores measurements taken from a different view", () => {
    const r = runCoaching(input({ measurements: [m("stride-length", 0.5), m("plant-foot-drift", 0.3, "high", "rear")] }));
    expect(r.observations.find((o) => o.ruleId === "plant-foot-slide")).toBeUndefined();
    expect(r.limitations.some((l) => l.includes("different camera view"))).toBe(true);
  });

  it("always notes placeholder thresholds and single throw when something was analysed", () => {
    const r = runCoaching(input({ measurements: [m("stride-length", 0.5)] }));
    expect(r.limitations).toContain(LIMITATION_PLACEHOLDER_THRESHOLDS);
    expect(r.limitations).toContain(LIMITATION_SINGLE_THROW);
    expect(r.limitations.some((l) => l.startsWith("None of the current checks flagged"))).toBe(true);
  });
});

describe("runCoaching: confidence derivation and capping", () => {
  it("direct observation with high-quality data is 'supported' with direct wording", () => {
    const r = runCoaching(input({ measurements: [m("plant-foot-drift", 0.12)] }));
    const o = r.observations.find((x) => x.ruleId === "plant-foot-slide")!;
    expect(o.confidence).toBe("supported");
    expect(o.explanation).toContain("Your plant foot moved about 0.12 body heights");
    expect(o.explanation).toContain("does not establish");
  });

  it("direct observation with moderate data is 'possible' with hedged wording", () => {
    const r = runCoaching(input({ measurements: [m("plant-foot-drift", 0.12, "moderate")] }));
    const o = r.observations[0]!;
    expect(o.confidence).toBe("possible");
    expect(o.explanation).toMatch(/appears to have moved/);
  });

  it("low-quality data yields 'insufficient-evidence' wording and no drill", () => {
    const r = runCoaching(input({ measurements: [m("plant-foot-drift", 0.12, "low")] }));
    const o = r.observations[0]!;
    expect(o.confidence).toBe("insufficient-evidence");
    expect(o.explanation).toMatch(/too uncertain/);
    expect(r.recommendations.filter((x) => x.observationId === o.id)).toEqual([]);
  });

  it("technique claims are capped at 'possible' even with perfect data (one throw is not a pattern)", () => {
    const r = runCoaching(input({ measurements: [m("plant-knee-flex-change", -30)] }));
    const o = r.observations.find((x) => x.ruleId === "plant-knee-folding")!;
    expect(o.confidence).toBe("possible");
    expect(o.explanation).toContain("One throw is not a pattern");
    expect(o.explanation).toContain("30°"); // {abs}
    expect(o.explanation).not.toContain("-30");
  });

  it("low event confidence lowers interpretation confidence", () => {
    const r = runCoaching(
      input({ events: [ev("plant-foot-contact", 40, "low"), ev("release", 52)], measurements: [m("plant-foot-drift", 0.12)] }),
    );
    expect(r.observations[0]!.confidence).toBe("insufficient-evidence");
  });

  it("timing measurements are capped by frame rate", () => {
    expect(fpsQualityCap(240)).toBe("high");
    expect(fpsQualityCap(60)).toBe("moderate");
    expect(fpsQualityCap(30)).toBe("low");
    const at30 = runCoaching(input({ fps: 30, measurements: [m("interval-plant-to-brace", 300)] }));
    expect(at30.observations[0]!.confidence).toBe("insufficient-evidence");
    expect(at30.limitations.some((l) => l.startsWith("At 30 fps") && l.includes("±33 ms"))).toBe(true);
    const at240 = runCoaching(input({ fps: 240, measurements: [m("interval-plant-to-brace", 300)] }));
    expect(at240.observations[0]!.confidence).toBe("possible");
  });

  it("does not fire when the value is inside the threshold", () => {
    const r = runCoaching(input({ measurements: [m("plant-foot-drift", 0.01)] }));
    expect(r.observations).toEqual([]);
  });
});

describe("runCoaching: evidence and recommendations", () => {
  it("cites measurement value, quality and frame, plus event frames", () => {
    const r = runCoaching(input({ measurements: [m("plant-foot-drift", 0.12, "high", "side", [41, 52])] }));
    const ev0 = r.observations[0]!.evidence;
    const meas = ev0.find((e) => e.kind === "measurement")!;
    expect(meas.id).toBe("plant-foot-drift");
    expect(meas.summary).toContain("0.12 body heights");
    expect(meas.summary).toContain("high quality");
    expect(meas.frame).toBe(41);
    const evRefs = ev0.filter((e) => e.kind === "event").map((e) => [e.id, e.frame]);
    expect(evRefs).toEqual([
      ["plant-foot-contact", 40],
      ["release", 52],
    ]);
  });

  it("formats detection rate as a percentage", () => {
    const r = runCoaching(input({ measurements: [m("pose-detection-rate", 0.55)] }));
    expect(r.observations[0]!.explanation).toContain("55%");
  });

  it("links observations to existing drills with why + follow-up check", () => {
    const r = runCoaching(input({ measurements: [m("plant-foot-drift", 0.12)] }));
    expect(r.recommendations.length).toBeGreaterThan(0);
    for (const rec of r.recommendations) {
      expect(getDrill(rec.drillId)).toBeDefined();
      expect(rec.why.length).toBeGreaterThan(0);
      expect(rec.followUpCheck).toMatch(/Film 5 throws/);
      expect(r.observations.some((o) => o.id === rec.observationId)).toBe(true);
    }
  });

  it("limits output to the top 2 and reports how many were hidden", () => {
    const r = runCoaching(
      input({
        measurements: [
          m("plant-foot-drift", 0.15),
          m("head-drift", 0.3),
          m("plant-knee-flex-change", -25),
          m("torso-lean-at-release", 45),
          m("stride-length", 0.2),
        ],
      }),
    );
    expect(r.observations).toHaveLength(MAX_OBSERVATIONS);
    expect(r.additionalObservationCount).toBe(3);
    expect(r.limitations.some((l) => l.startsWith("3 other observations"))).toBe(true);
    // Supported direct observations rank above capped technique ones.
    expect(r.observations.map((o) => o.ruleId)).toEqual(["plant-foot-slide", "head-drift-forward"]);
  });
});

describe("runCoaching: style, handedness, determinism", () => {
  it("handedness does not change the result for the same throw-relative measurements", () => {
    const ms = [m("plant-foot-drift", 0.12), m("elbow-angle-at-release", 120)];
    const right = runCoaching(input({ measurements: ms, setup: { handedness: "right" } }));
    const left = runCoaching(input({ measurements: ms, setup: { handedness: "left" } }));
    expect(left).toEqual(right);
  });

  it("filters rules and drills by throwing style", () => {
    const ms = [m("elbow-angle-at-release", 120), m("reach-back-wrist-distance", 0.05)];
    const bh = runCoaching(input({ measurements: ms }));
    expect(bh.observations.map((o) => o.ruleId).sort()).toEqual(["bent-elbow-at-release-backhand", "short-reach-back"]);

    const fh = runCoaching(input({ measurements: ms, setup: { style: "forehand" } }));
    // 120° is above the forehand placeholder threshold (110°) and reach-back is backhand-only.
    expect(fh.observations).toEqual([]);

    const fh2 = runCoaching(input({ measurements: [m("plant-foot-drift", 0.2)], setup: { style: "forehand" } }));
    const drills = fh2.recommendations.map((r) => r.drillId);
    expect(drills).toContain("forehand-plant-and-turn");
    expect(drills).not.toContain("one-step-brace"); // backhand-only drill
    for (const d of drills) expect(getDrill(d)!.styles).toContain("forehand");
  });

  it("is deterministic and does not mutate its input", () => {
    const i = input({ measurements: [m("plant-foot-drift", 0.12), m("head-drift", 0.3), m("stride-length", 0.1)] });
    const snapshot = JSON.stringify(i);
    const a = runCoaching(i);
    const b = runCoaching(i);
    expect(a).toEqual(b);
    expect(JSON.stringify(i)).toBe(snapshot);
  });

  it("is reordering-stable: measurement order doesn't change the output", () => {
    const ms = [m("plant-foot-drift", 0.12), m("head-drift", 0.3), m("stride-length", 0.1)];
    expect(runCoaching(input({ measurements: ms }))).toEqual(runCoaching(input({ measurements: [...ms].reverse() })));
  });

  it("accepts custom rules (rules are data)", () => {
    const rule: CoachingRule = {
      id: "test-rule",
      title: "Test",
      claimType: "direct",
      requiredMeasurements: ["stride-length"],
      requiredEvents: [],
      styles: ["backhand"],
      views: ["side"],
      viewHint: "",
      triggers: [{ measurementId: "stride-length", above: 0.1, scale: 0.1 }],
      priority: 1,
      wording: { supported: "S {value}", possible: "P {value}", insufficient: "I" },
      drillIds: ["x-step-rhythm-walkthrough"],
      why: "w",
      followUpCheck: "f",
    };
    const r = runCoaching(input({ measurements: [m("stride-length", 0.5)] }), [rule]);
    expect(r.observations[0]!.explanation).toBe("S 0.50 body heights");
  });
});

// ---------- upper arm in the power pocket ----------
describe("shoulder-collapse and elbow-hugging rules", () => {
  const REAR_BH: ThrowSetup = { style: "backhand", handedness: "right", view: "rear", targetDirection: "away-from-camera" };
  const arm = (id: MeasurementId, value: number | null, quality: Quality, view: CameraView): Measurement => ({ ...m(id, value, quality, view, [46, 46]), kind: "estimate" });
  const run = (setup: ThrowSetup, ms: Measurement[]) => runCoaching({ setup, fps: 120, events: STANDARD_EVENTS, measurements: ms });
  const pocket = (sa: number | null, saMin: number | null, at: number | null, atMin: number | null, q: Quality, view: CameraView) => [
    arm("shoulder-arm-angle-power-pocket", sa, q, view),
    arm("min-shoulder-arm-angle-pull", saMin, q, view),
    arm("arm-torso-angle-power-pocket", at, q, view),
    arm("min-arm-torso-angle-pull", atMin, q, view),
  ];
  const obsOf = (r: ReturnType<typeof run>, id: string) => r.observations.find((o) => o.ruleId === id);

  it("shoulder collapse fires below 90° in the pocket, as a possible reading, with the plain explanation", () => {
    const r = run(REAR_BH, pocket(82, 78, 95, 88, "moderate", "rear"));
    const o = obsOf(r, "shoulder-collapse")!;
    expect(o.title).toBe("Arm may be lagging behind the chest (shoulder collapse)");
    expect(o.confidence).toBe("possible");
    expect(o.explanation).toMatch(/measured about 82°, and its smallest during the pull was 78°; the target is about 90° or more/);
    expect(o.explanation).toMatch(/keeping the elbow ahead of the chest line helps the arm stay sped up/i);
    expect(o.explanation).not.toMatch(/side, this angle/);
    expect(o.evidence.map((e) => e.id)).toEqual(["shoulder-arm-angle-power-pocket", "min-shoulder-arm-angle-pull"]);
    expect(r.recommendations.filter((x) => x.observationId === o.id).map((x) => x.drillId)).toEqual(["elbow-ahead-pull-throughs", "pocket-pause-throws"]);
    expect(obsOf(r, "elbow-hugging")).toBeUndefined();
  });

  it("shoulder collapse also fires on the pull minimum alone (< 80°), and not when both are above", () => {
    const viaMin = obsOf(run(REAR_BH, pocket(95, 72, 95, 88, "moderate", "rear")), "shoulder-collapse");
    expect(viaMin).toBeDefined();
    expect(viaMin!.evidence.map((e) => e.id)).toContain("min-shoulder-arm-angle-pull");
    expect(obsOf(run(REAR_BH, pocket(95, 85, 95, 88, "moderate", "rear")), "shoulder-collapse")).toBeUndefined();
    // Pull minimum unusable: the pocket value alone decides, and the wording says so.
    const alone = obsOf(run(REAR_BH, pocket(85, null, 95, 88, "moderate", "rear")), "shoulder-collapse")!;
    expect(alone.explanation).toMatch(/smallest during the pull was not measured/);
    expect(alone.evidence.map((e) => e.id)).toEqual(["shoulder-arm-angle-power-pocket"]);
  });

  it("elbow hugging fires below 70° in the pocket (or below 60° during the pull) with 'up and away' wording", () => {
    const o = obsOf(run(REAR_BH, pocket(100, 95, 64, 58, "moderate", "rear")), "elbow-hugging")!;
    expect(o.title).toBe("Elbow may be tucked against the body");
    expect(o.confidence).toBe("possible");
    expect(o.explanation).toMatch(/aim to keep the elbow up and away from the body, around 90°/i);
    expect(obsOf(run(REAR_BH, pocket(100, 95, 75, 55, "moderate", "rear")), "elbow-hugging")).toBeDefined();
    expect(obsOf(run(REAR_BH, pocket(100, 95, 75, 65, "moderate", "rear")), "elbow-hugging")).toBeUndefined();
  });

  it("is a technique rule: even high-quality values stay 'possible'", () => {
    const o = obsOf(run(REAR_BH, pocket(70, 60, 95, 88, "high", "rear")), "shoulder-collapse")!;
    expect(o.confidence).toBe("possible");
  });

  it("side view, low quality: insufficient-evidence wording plus the side-view caveat, and no drills", () => {
    const r = run(SIDE_BH, pocket(70, 60, 50, 40, "low", "side"));
    for (const id of ["shoulder-collapse", "elbow-hugging"]) {
      const o = obsOf(r, id)!;
      expect(o.confidence).toBe("insufficient-evidence");
      expect(o.explanation).toMatch(/can't be seen clearly enough in this clip to say/);
      expect(o.explanation).toMatch(/Filmed from the side, this angle opens toward or away from the camera/);
      expect(r.recommendations.some((x) => x.observationId === o.id)).toBe(false);
    }
  });

  it("side view, moderate arm-torso (chest facing the camera): possible, still with the side caveat", () => {
    const o = obsOf(run(SIDE_BH, pocket(100, 95, 60, 55, "moderate", "side")), "elbow-hugging")!;
    expect(o.confidence).toBe("possible");
    expect(o.explanation).toMatch(/Filmed from the side/);
  });

  it("is backhand-only for now", () => {
    const r = run({ ...REAR_BH, style: "forehand" }, pocket(60, 50, 40, 30, "moderate", "rear"));
    expect(obsOf(r, "shoulder-collapse")).toBeUndefined();
    expect(obsOf(r, "elbow-hugging")).toBeUndefined();
  });

  it("explains a missing pocket angle as a limitation", () => {
    const r = run(REAR_BH, [...pocket(null, null, null, null, "insufficient", "rear"), m("pose-detection-rate", 0.98, "high", "rear", [0, 90])]);
    expect(r.limitations.join(" ")).toMatch(/Upper arm vs shoulder line in the power pocket \(shoulder collapse\) could not be measured/);
  });
});
