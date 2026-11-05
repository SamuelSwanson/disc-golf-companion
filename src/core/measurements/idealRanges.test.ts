// The ideal-positions table: internal consistency, coverage of the catalog, honesty labels, and
// that docs/MEASUREMENTS.md describes every range.
import { describe, expect, it } from "vitest";
import { COACHING_RULES } from "../../content/rules";
import { MEASUREMENT_CATALOG, type MeasurementId } from "./catalog";
import measurementsDoc from "../../../docs/MEASUREMENTS.md?raw";
import { classifyIdeal, describeBands, describeTarget, IDEAL_PHASES, IDEAL_RANGES, idealFor, idealPhaseOf, inBand, NO_IDEAL_RANGE, type IdealRange } from "./idealRanges";

const ranges = Object.entries(IDEAL_RANGES) as [string, IdealRange][];
const catalogIds = Object.keys(MEASUREMENT_CATALOG) as MeasurementId[];

describe("ideal ranges table", () => {
  it.each(ranges)("%s: well formed (key, phase, unit, watch contains target, scale)", (key, r) => {
    expect(r.key).toBe(key);
    expect(IDEAL_PHASES).toContain(r.phase);
    expect(r.measurementIds.length).toBeGreaterThan(0);
    for (const id of r.measurementIds) expect(MEASUREMENT_CATALOG[id].unit, `${key} → ${id}`).toBe(r.unit);
    // The watch band contains the target band.
    if (r.target.min !== undefined) expect(r.watch.min === undefined || r.watch.min <= r.target.min).toBe(true);
    else expect(r.watch.min).toBeUndefined();
    if (r.target.max !== undefined) expect(r.watch.max === undefined || r.watch.max >= r.target.max).toBe(true);
    else expect(r.watch.max).toBeUndefined();
    expect(r.target.min !== undefined || r.target.max !== undefined).toBe(true);
    expect(r.scale).toBeGreaterThan(0);
    expect(r.styles.length).toBeGreaterThan(0);
  });

  it.each(ranges)("%s: says where every number comes from and how it is measured", (_key, r) => {
    expect(["owner", "biomechanics", "provisional"]).toContain(r.source.target);
    expect(["owner", "biomechanics", "provisional"]).toContain(r.source.edges);
    expect(r.source.note.length).toBeGreaterThan(5);
    expect(r.howMeasured).toMatch(/-v1/);
    expect(r.meaning.length).toBeGreaterThan(10);
    expect(r.faultMeaning.length).toBeGreaterThan(10);
  });

  it.each(ranges)("%s: has a 2D-visibility note for every camera view its measurements are computed in", (key, r) => {
    for (const id of r.measurementIds)
      for (const view of MEASUREMENT_CATALOG[id].views) expect(r.views[view], `${key}: ${id} in ${view} view`).toBeDefined();
  });

  it("every catalog measurement is judged by a range or listed with a reason why not (never both)", () => {
    for (const id of catalogIds) {
      const judged = ranges.some(([, r]) => (r.measurementIds as readonly string[]).includes(id));
      const excused = NO_IDEAL_RANGE[id] !== undefined;
      expect(judged !== excused, id).toBe(true);
    }
  });

  it("a measurement is judged by at most one range per throwing style", () => {
    for (const id of catalogIds)
      for (const style of ["backhand", "forehand"] as const) {
        const n = ranges.filter(([, r]) => (r.measurementIds as readonly string[]).includes(id) && r.styles.includes(style)).length;
        expect(n, `${id} ${style}`).toBeLessThanOrEqual(1);
      }
  });

  it("encodes the owner's coaching model", () => {
    // Shoulder collapse: below ~90° in the power pocket.
    expect(IDEAL_RANGES["shoulder-arm-angle"].target.min).toBe(90);
    expect(IDEAL_RANGES["shoulder-arm-angle"].source.target).toBe("owner");
    // Elbow hugging: upper arm ~90° from the torso is on target.
    expect(classifyIdeal(IDEAL_RANGES["arm-torso-angle"], 90)).toBe("target");
    // Plant foot: perpendicular or slightly closed is on target; open is not.
    const foot = IDEAL_RANGES["plant-foot-angle"];
    expect(classifyIdeal(foot, 90)).toBe("target");
    expect(classifyIdeal(foot, 105)).toBe("target");
    expect(classifyIdeal(foot, 60)).toBe("fault");
    // Hips fire at or just after plant — not before (spinning out) and not well after.
    const hips = IDEAL_RANGES["plant-to-hips-fire"];
    expect(classifyIdeal(hips, 0)).toBe("target");
    expect(classifyIdeal(hips, 30)).toBe("target");
    // Research (2026-10-25): a slightly early start is normal; well before the plant is spinning out.
    expect(classifyIdeal(hips, -30)).toBe("target");
    expect(classifyIdeal(hips, -60)).toBe("watch");
    expect(classifyIdeal(hips, -100)).toBe("fault");
    // Hips fire ≈ full reach-back.
    expect(classifyIdeal(IDEAL_RANGES["reach-back-to-hips-fire"], 0)).toBe("target");
    expect(classifyIdeal(IDEAL_RANGES["reach-back-to-hips-fire"], 90)).toBe("fault");
    // Reach-back is a split second; a long hold is a fault.
    expect(classifyIdeal(IDEAL_RANGES["reach-back-hold"], 50)).toBe("target");
    expect(classifyIdeal(IDEAL_RANGES["reach-back-hold"], 200)).toBe("fault");
    // Full reach-back at the plant (a frame or so before is fine).
    expect(classifyIdeal(IDEAL_RANGES["plant-to-reach-back"], 30)).toBe("target");
    expect(classifyIdeal(IDEAL_RANGES["plant-to-reach-back"], -20)).toBe("target");
    // Forehand (2026-10-25): its own plant-foot and arm ranges, from pitching.
    expect(idealFor("plant-foot-angle-at-plant", "forehand")?.key).toBe("plant-foot-angle-forehand");
    expect(idealFor("plant-foot-angle-at-plant", "backhand")?.key).toBe("plant-foot-angle");
    expect(classifyIdeal(IDEAL_RANGES["plant-foot-angle-forehand"], 17)).toBe("target");
    expect(classifyIdeal(IDEAL_RANGES["plant-foot-angle-forehand"], 70)).toBe("fault");
    expect(idealFor("arm-torso-angle-power-pocket", "forehand")?.key).toBe("arm-torso-angle-forehand");
    expect(classifyIdeal(IDEAL_RANGES["arm-torso-angle-forehand"], 75)).toBe("target");
    // The front knee holding or straightening is on target; folding is not.
    expect(classifyIdeal(IDEAL_RANGES["plant-knee-give"], 5)).toBe("target");
    expect(classifyIdeal(IDEAL_RANGES["plant-knee-give"], -8)).toBe("watch");
  });

  it("classifies target / watch / fault with inclusive edges", () => {
    const r = IDEAL_RANGES["shoulder-arm-angle"];
    expect(classifyIdeal(r, 90)).toBe("target");
    expect(classifyIdeal(r, 85)).toBe("watch");
    expect(classifyIdeal(r, 80)).toBe("watch");
    expect(classifyIdeal(r, 79.9)).toBe("fault");
    expect(inBand({}, 5)).toBe(true);
  });

  it("looks up ranges by measurement and style, and their phase", () => {
    expect(idealFor("elbow-angle-at-release", "backhand")?.key).toBe("elbow-at-release");
    expect(idealFor("elbow-angle-at-release", "forehand")?.key).toBe("elbow-at-release-forehand");
    expect(idealFor("shoulder-arm-angle-pull-median")?.key).toBe("shoulder-arm-angle");
    expect(idealFor("shoulder-width-ratio-at-plant")).toBeUndefined();
    expect(idealPhaseOf("plant-knee-give-early")).toBe("plant");
    expect(idealPhaseOf("follow-through-sway")).toBe("follow-through");
  });

  it("describes bands in plain words without verdicts", () => {
    expect(describeTarget(IDEAL_RANGES["shoulder-arm-angle"])).toBe("target 90° or more");
    expect(describeBands(IDEAL_RANGES["plant-foot-angle"])).toBe("target 80° to 115°; watch 70° to 130°; outside that = fault");
    expect(describeTarget(IDEAL_RANGES["elbow-ahead-share"])).toBe("target 80% or more");
    for (const [, r] of ranges) expect(`${r.meaning} ${r.faultMeaning}`).not.toMatch(/\b(good|bad|perfect)\b/i);
  });

  it("proposed ranges (issue #61) cite the research note and no coaching rule uses them", () => {
    const proposed = ranges.filter(([, r]) => r.proposed);
    expect(proposed.length).toBeGreaterThan(0);
    for (const [key, r] of proposed) expect(r.source.note, key).toMatch(/RESEARCH-THROWING-BIOMECHANICS\.md/);
    for (const rule of COACHING_RULES)
      for (const t of [...rule.triggers, ...(rule.windowVariant?.triggers ?? [])])
        if (t.ideal) expect((IDEAL_RANGES as Record<string, IdealRange>)[t.ideal]?.proposed, `${rule.id} uses ${t.ideal}`).toBeUndefined();
  });

  it("docs/MEASUREMENTS.md lists every range", () => {
    for (const [key] of ranges) expect(measurementsDoc, key).toContain(`\`${key}\``);
  });
});
