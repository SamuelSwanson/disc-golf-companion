// Forehand-only coaching rules (2026-10-25): they fire for forehands, never for backhands.
import { describe, expect, it } from "vitest";
import { getDrill } from "../../content/drills";
import { COACHING_RULES } from "../../content/rules";
import type { DetectedEvent, ThrowEventType } from "../events/types";
import type { Measurement } from "../measurements/types";
import type { ThrowSetup } from "../pose/types";
import { runCoaching } from "./engine";

const FH: ThrowSetup = { style: "forehand", handedness: "right", view: "front-oblique", targetDirection: "toward-camera" };
const BH: ThrowSetup = { ...FH, style: "backhand" };

const m = (id: string, value: number): Measurement => ({ id, label: id, value, unit: "deg", kind: "measured-2d", quality: "high", qualityReasons: [], methodId: id, view: "front-oblique", frameRange: [10, 10] });
const ev = (type: ThrowEventType, frame: number): DetectedEvent => ({ type, status: "manual", frame, timeMs: frame * 8, uncertaintyMs: 4, confidence: "high", note: "", detectorVersion: "manual" });

const ids = (setup: ThrowSetup, measurements: Measurement[], events: DetectedEvent[] = []) =>
  runCoaching({ setup, fps: 120, events, measurements }, COACHING_RULES.filter((r) => r.styles.includes(setup.style))).observations.map((o) => o.ruleId);

describe("forehand coaching rules", () => {
  it("flags a forehand elbow pinned to the ribs, but not a normal tuck", () => {
    expect(ids(FH, [m("arm-torso-angle-power-pocket", 50)])).toContain("forehand-elbow-pinned");
    expect(ids(FH, [m("arm-torso-angle-power-pocket", 75)])).not.toContain("forehand-elbow-pinned");
    expect(ids(BH, [m("arm-torso-angle-power-pocket", 50)])).not.toContain("forehand-elbow-pinned");
  });

  it("flags a forehand plant foot turned well across the target line", () => {
    const plant = [ev("plant-foot-contact", 100)];
    expect(ids(FH, [m("plant-foot-angle-at-plant", 70)], plant)).toContain("forehand-plant-foot-across");
    expect(ids(FH, [m("plant-foot-angle-at-plant", 20)], plant)).not.toContain("forehand-plant-foot-across");
    // The same angle on a backhand is a normal, perpendicular plant.
    expect(ids(BH, [m("plant-foot-angle-at-plant", 90)], plant)).not.toContain("forehand-plant-foot-across");
  });

  it("every forehand rule points at drills that exist and suit the forehand", () => {
    for (const r of COACHING_RULES.filter((x) => x.styles.includes("forehand"))) {
      expect(r.drillIds.some((id) => getDrill(id)?.styles.includes("forehand")), r.id).toBe(true);
    }
  });

  it("the arm-led forehand finding carries an elbow-care note", () => {
    const r = COACHING_RULES.find((x) => x.id === "arm-before-torso-forehand")!;
    expect(r.styles).toEqual(["forehand"]);
    expect(r.caveat).toMatch(/elbow/i);
    expect(COACHING_RULES.find((x) => x.id === "arm-before-torso")!.styles).toEqual(["backhand"]);
  });
});
