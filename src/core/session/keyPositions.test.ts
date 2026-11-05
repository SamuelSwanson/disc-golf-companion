import { describe, expect, it } from "vitest";
import { getDrill } from "../../content/drills";
import { makeSyntheticThrow } from "../events/testing/syntheticThrow";
import { detectEvents } from "../events/detect";
import type { DetectedEvent, ThrowEventType } from "../events/types";
import { computeIntervals, computeMeasurementsWithOptions } from "../measurements/compute";
import { IDEAL_RANGES, type IdealKey } from "../measurements/idealRanges";
import type { Measurement } from "../measurements/types";
import { LM, type CameraView, type Landmark, type PoseFrame, type ThrowSetup } from "../pose/types";
import {
  aimText,
  drillsForRange,
  formatAngle,
  KEY_POSITIONS,
  keyPositions,
  mainFix,
  POSITION_RANGES,
  RANGE_NAMES,
  stickFigure,
  type KeyPositionThrow,
} from "./keyPositions";
import { scoreThrow, type ScoreItem } from "./score";

const setupFor = (view: CameraView): ThrowSetup => ({ style: "backhand", handedness: "right", view, targetDirection: view === "side" ? "image-right" : "away-from-camera" });

/** A standing pose (normalized coordinates), with a few joints moved. */
function pose(over: Partial<Record<number, [number, number]>> = {}): Landmark[] {
  const at: Record<number, [number, number]> = {
    [LM.nose]: [0.5, 0.15],
    [LM.leftShoulder]: [0.46, 0.3], [LM.rightShoulder]: [0.54, 0.3],
    [LM.leftElbow]: [0.44, 0.42], [LM.rightElbow]: [0.56, 0.42],
    [LM.leftWrist]: [0.43, 0.52], [LM.rightWrist]: [0.57, 0.52],
    [LM.leftHip]: [0.47, 0.55], [LM.rightHip]: [0.53, 0.55],
    [LM.leftKnee]: [0.47, 0.72], [LM.rightKnee]: [0.53, 0.72],
    [LM.leftAnkle]: [0.47, 0.9], [LM.rightAnkle]: [0.53, 0.9],
    [LM.leftFootIndex]: [0.45, 0.92], [LM.rightFootIndex]: [0.55, 0.92],
    ...over,
  };
  return Array.from({ length: 33 }, (_, i) => {
    const p = at[i];
    return p ? { x: p[0], y: p[1], z: 0, visibility: 0.95, presence: 0.95 } : { x: 0.5, y: 0.5, z: 0, visibility: 0.1, presence: 0.1 };
  });
}

const event = (type: ThrowEventType, frame: number): DetectedEvent => ({ type, status: "auto", frame, timeMs: frame * 33, uncertaintyMs: 17, confidence: "high", note: "", detectorVersion: "test" });

function item(key: IdealKey, value: number, view: CameraView): ScoreItem {
  const r = IDEAL_RANGES[key];
  return { key, view, label: r.label, phase: r.phase, measurementId: r.measurementIds[0]!, value, unit: r.unit, verdict: "target", points: 1, weight: 1 };
}

/** A throw with pose frames 0–19, the five events at frames 2, 5, 8, 11, 15, and the given range values. */
function throwOf(view: CameraView, values: Partial<Record<IdealKey, number>>, score: number | null = 70, poseOver: Partial<Record<number, [number, number]>> = {}): KeyPositionThrow {
  const frames: PoseFrame[] = Array.from({ length: 20 }, (_, i) => ({ frameIndex: i, timeMs: i * 33, landmarks: pose(poseOver) }));
  const events = [event("max-reach-back", 2), event("plant-foot-contact", 5), event("power-pocket", 8), event("release", 11), event("follow-through", 15)];
  const items = (Object.entries(values) as [IdealKey, number][]).map(([k, v]) => item(k, v, view));
  return { view, setup: setupFor(view), frames, events, measurements: [] as Measurement[], score: { score, items } };
}

const at = (res: ReturnType<typeof keyPositions>, p: (typeof KEY_POSITIONS)[number]) => res.find((r) => r.position === p)!;

describe("POSITION_RANGES", () => {
  it("only uses angle ranges, each with a short name", () => {
    for (const parts of Object.values(POSITION_RANGES))
      for (const keys of Object.values(parts))
        for (const key of keys ?? []) {
          expect(IDEAL_RANGES[key].unit).toBe("deg");
          expect(RANGE_NAMES[key]).toBeTruthy();
        }
  });

  it("gives every range shown a drill for each style it applies to", () => {
    for (const parts of Object.values(POSITION_RANGES))
      for (const keys of Object.values(parts))
        for (const key of keys ?? [])
          for (const style of IDEAL_RANGES[key].styles) {
            const drills = drillsForRange(key, style);
            expect(drills.length, `${key} (${style})`).toBeGreaterThan(0);
            for (const d of drills) expect(getDrill(d)?.styles).toContain(style);
          }
  });
});

describe("wording", () => {
  it("words the target band and leans", () => {
    expect(aimText("plant-knee-at-plant")).toBe("aim 130–175°");
    expect(aimText("elbow-at-release")).toBe("aim 155° or more");
    expect(aimText("torso-lean-at-plant")).toBe("aim 20° back to 5° forward");
    expect(aimText("torso-lean-at-release")).toBe("aim up to 25° forward");
    expect(formatAngle("torso-lean-at-plant", -12.4)).toBe("12° back");
    expect(formatAngle("torso-lean-at-plant", 8)).toBe("8° forward");
    expect(formatAngle("plant-knee-at-plant", 151.6)).toBe("152°");
    // Turns: 0° = side-on, − = coiled past it, + = open toward the target.
    expect(formatAngle("shoulder-turn-at-reach-back", -21.6)).toBe("22° past side-on");
    expect(formatAngle("hip-turn-at-reach-back", 12)).toBe("12° open");
    expect(formatAngle("hip-turn-at-reach-back", 0.3)).toBe("side-on");
    expect(aimText("shoulder-turn-at-reach-back")).toBe("aim 45° past side-on to side-on");
    expect(aimText("hip-turn-at-reach-back")).toBe("aim 20° past side-on to 30° open");
    expect(aimText("hip-turn-at-reach-back-forehand")).toBe("aim 10–45° open");
    expect(aimText("hips-over-plant-foot-at-finish")).toBe("aim 10° back to 20° forward");
    expect(aimText("hip-shoulder-separation-at-plant")).toBe("aim 15–45°");
  });
});

/** A measurement as the pipeline makes it (only what proposedItems reads). */
function meas(id: string, value: number, view: CameraView, frame = 3): Measurement {
  return { id, label: id, value, unit: "deg", kind: "estimate", quality: "moderate", qualityReasons: [], methodId: "test", view, frameRange: [frame, frame] };
}

describe("proposed ranges (issue #61)", () => {
  // Rear: turns at reach-back and plant, the plant foot (an approved range, from the score); side: arm and finish.
  const rear = (): KeyPositionThrow => ({
    ...throwOf("rear", { "plant-foot-angle": 95 }),
    measurements: [meas("hip-turn-at-reach-back", 10, "rear"), meas("shoulder-turn-at-reach-back", -20, "rear"), meas("hip-shoulder-separation-at-plant", 2, "rear")],
  });
  const side = (): KeyPositionThrow => ({
    ...throwOf("side", { "plant-knee-at-plant": 150, "torso-lean-at-plant": -5, "elbow-at-release": 160 }),
    measurements: [meas("elbow-angle-at-reach-back", 150, "side"), meas("plant-knee-angle-at-finish", 160, "side"), meas("hips-over-plant-foot-at-finish", 5, "side"), meas("hip-turn-at-reach-back", 80, "side")],
  });

  it("shows a foot, hips, shoulders and arm row where the views see them, marked proposed", () => {
    const res = keyPositions([side(), rear()], 1);
    const rb = at(res, "reach-back");
    expect(rb.rows.map((r) => [r.part, r.key, r.view, r.proposed])).toEqual([
      ["hips", "hip-turn-at-reach-back", "rear", true], // rear sees the turn best; the side's rough 80° doesn't count
      ["shoulders", "shoulder-turn-at-reach-back", "rear", true],
      ["arm", "elbow-at-reach-back", "side", true],
    ]);
    expect(rb.rows.map((r) => r.verdict)).toEqual(["target", "target", "target"]);
    const plant = at(res, "plant");
    expect(plant.rows.map((r) => [r.part, r.key, r.proposed])).toEqual([
      ["foot", "plant-foot-angle", false],
      ["leg", "plant-knee-at-plant", false],
      ["hips", "hip-shoulder-separation-at-plant", true],
      ["shoulders", "torso-lean-at-plant", false],
    ]);
    expect(plant.rows.find((r) => r.part === "hips")).toMatchObject({ verdict: "fault", aim: "aim 15–45°" });
    expect(at(res, "finish").rows.map((r) => [r.part, r.key])).toEqual([["leg", "plant-knee-at-finish"], ["hips", "hips-over-plant-foot-at-finish"]]);
    for (const p of res) expect(p.rows.length).toBeLessThanOrEqual(4);
  });

  it("never makes a proposed row the main fix, and leaves the score alone", () => {
    const res = keyPositions([side(), rear()], 1);
    // The separation (2°) is a Fix, but only proposed: the approved rows are all on target.
    expect(at(res, "plant").worst).toBe("fault");
    expect(mainFix(res)).toBeNull();
    const t = rear();
    expect(t.score.items.map((i) => i.key)).toEqual(["plant-foot-angle"]);
  });

  it("picks the forehand's own proposed ranges", () => {
    const fh = (t: KeyPositionThrow): KeyPositionThrow => ({ ...t, setup: { ...t.setup, style: "forehand" } });
    const res = keyPositions([fh(rear())], 1);
    expect(at(res, "reach-back").rows.map((r) => r.key)).toEqual(["hip-turn-at-reach-back-forehand", "shoulder-turn-at-reach-back-forehand"]);
    expect(at(res, "reach-back").rows[0]).toMatchObject({ verdict: "target", aim: "aim 10–45° open" });
  });

  it("draws the turns as highlighted hip / shoulder lines, the foot against the target direction, the finish lean from the ankle", () => {
    const res = keyPositions([side(), rear()], 1);
    const plantFig = at(res, "plant").figure!;
    expect(plantFig.view).toBe("rear");
    const sep = plantFig.figure.arcs.find((a) => a.part === "hips")!;
    expect(sep).toMatchObject({ shape: "lines", degrees: null, verdict: "fault" });
    expect(sep.segments).toHaveLength(2);
    // Rear view: the target is "up" in the picture; the test pose's right toe points out to the side and down.
    const foot = plantFig.figure.arcs.find((a) => a.part === "foot")!;
    expect(foot.shape).toBe("arc");
    expect(foot.degrees!).toBeGreaterThan(90);
    const finish = at(res, "finish").figure!.figure.arcs.find((a) => a.part === "hips")!;
    // The standing test pose: the hips sit almost straight above the right ankle.
    expect(finish.degrees!).toBeLessThan(6);
  });
});

describe("keyPositions", () => {
  it("returns the five positions in throw order, with rows only where a range applies", () => {
    const res = keyPositions([throwOf("side", { "plant-knee-at-plant": 150, "torso-lean-at-plant": -5, "elbow-at-release": 160, "torso-lean-at-release": 10 })], 16 / 9);
    expect(res.map((r) => r.position)).toEqual(["reach-back", "plant", "power-pocket", "release", "finish"]);
    expect(at(res, "reach-back").rows).toEqual([]);
    expect(at(res, "reach-back").worst).toBeNull();
    expect(at(res, "plant").rows.map((r) => r.part)).toEqual(["leg", "shoulders"]);
    expect(at(res, "release").rows.map((r) => r.part)).toEqual(["shoulders", "arm"]);
    expect(at(res, "power-pocket").rows).toEqual([]);
    // Positions without rows still get a figure (from the side).
    expect(at(res, "finish").figure?.frameIndex).toBe(15);
  });

  it("takes the median over the throws of the view that sees a range best, and judges it", () => {
    const res = keyPositions(
      [
        throwOf("side", { "elbow-at-release": 120 }),
        throwOf("side", { "elbow-at-release": 150 }),
        throwOf("side", { "elbow-at-release": 170 }),
        // Rear sees it less well ("usable"), so its values don't count.
        throwOf("rear", { "elbow-at-release": 100, "arm-torso-angle": 60 }),
        throwOf("rear", { "elbow-at-release": 100, "arm-torso-angle": 95 }),
        throwOf("rear", { "elbow-at-release": 100, "arm-torso-angle": 100 }),
      ],
      1,
    );
    const arm = at(res, "release").rows.find((r) => r.part === "arm")!;
    expect(arm).toMatchObject({ key: "elbow-at-release", view: "side", value: 150, verdict: "watch", throws: 3, aim: "aim 155° or more" });
    expect(arm.drillId).not.toBeNull();
    // The figure is the median throw (the 150° one, index 1) from the side.
    expect(at(res, "release").figure).toMatchObject({ view: "side", throwIndex: 1, frameIndex: 11 });
    // The power pocket's arm angle is best from behind.
    const pocket = at(res, "power-pocket");
    expect(pocket.rows[0]).toMatchObject({ part: "arm", key: "arm-torso-angle", view: "rear", value: 95, verdict: "target", drillId: null });
    expect(pocket.figure).toMatchObject({ view: "rear", throwIndex: 4, frameIndex: 8 });
  });

  it("falls back to the next range for a body part and skips ranges for the other style", () => {
    const res = keyPositions([throwOf("rear", { "shoulder-arm-angle": 70, "arm-torso-angle-forehand": 30 })], 1);
    expect(at(res, "power-pocket").rows).toEqual([expect.objectContaining({ key: "shoulder-arm-angle", verdict: "fault" })]);
    expect(at(res, "power-pocket").worst).toBe("fault");
  });

  it("only counts scored throws when there are some", () => {
    const res = keyPositions([throwOf("side", { "elbow-at-release": 100 }, null), throwOf("side", { "elbow-at-release": 165 })], 1);
    expect(at(res, "release").rows[0]).toMatchObject({ value: 165, throws: 1 });
    expect(at(res, "release").figure?.throwIndex).toBe(1);
  });

  it("prefers a planned drill when it works on the row", () => {
    const all = drillsForRange("elbow-at-release", "backhand");
    expect(all.length).toBeGreaterThan(1);
    const res = keyPositions([throwOf("side", { "elbow-at-release": 100 })], 1, [all[1]!]);
    expect(at(res, "release").rows[0]!.drillId).toBe(all[1]);
  });

  it("draws arcs at the measured joints, coloured by the row", () => {
    // Bent plant (right) knee: knee pushed forward.
    const t = throwOf("side", { "plant-knee-at-plant": 110, "torso-lean-at-plant": 0 }, 70, { [LM.rightKnee]: [0.6, 0.72] });
    const fig = at(keyPositions([t], 1), "plant").figure!.figure;
    const leg = fig.arcs.find((a) => a.part === "leg")!;
    expect(leg.verdict).toBe("fault");
    expect(leg.degrees).toBeLessThan(170);
    // The upper-body lean is drawn at the hips, as the "Shoulders" row.
    const lean = fig.arcs.find((a) => a.part === "shoulders")!;
    expect(lean.verdict).toBe("target");
    expect(lean.degrees).toBeCloseTo(0, 0);
  });

  it("leaves out the figure when the moment has no pose", () => {
    const t = throwOf("side", { "elbow-at-release": 160 });
    t.events = t.events.filter((e) => e.type !== "release");
    expect(at(keyPositions([t], 1), "release").figure).toBeNull();
    expect(at(keyPositions([t], 1), "release").rows).toHaveLength(1);
  });

  it("works on a real pipeline result (synthetic side-view clip)", () => {
    const clip = makeSyntheticThrow({ fps: 60, durationS: 1.5 });
    // Release is never auto-detected on the synthetic clip; mark it like a user would.
    const events = [...detectEvents(clip.frames, clip.setup, clip.fps).filter((e) => e.type !== "release"), event("release", clip.truth.releaseFrame)];
    const measurements = [...computeMeasurementsWithOptions(clip.frames, clip.setup, clip.fps, events, { aspect: clip.aspect }), ...computeIntervals(events, clip.fps)];
    const t: KeyPositionThrow = { view: "side", setup: clip.setup, frames: clip.frames, events, measurements, score: scoreThrow(measurements, clip.setup) };
    const res = keyPositions([t], clip.aspect);
    const plant = at(res, "plant");
    expect(plant.rows.map((r) => r.key)).toContain("plant-knee-at-plant");
    expect(plant.figure?.frameIndex).toBe(events.find((e) => e.type === "plant-foot-contact")!.frame);
    const leg = plant.figure!.figure.arcs.find((a) => a.part === "leg")!;
    // The arc is drawn on the pose the knee angle was read from (the value is smoothed over nearby frames).
    expect(Math.abs(leg.degrees! - plant.rows.find((r) => r.part === "leg")!.value)).toBeLessThan(5);
    expect(at(res, "release").rows.map((r) => r.key)).toContain("elbow-at-release");
    expect(at(res, "release").figure?.frameIndex).toBe(clip.truth.releaseFrame);
  });
});

describe("stickFigure", () => {
  it("fits the pose into a 100-unit-tall box and skips missing joints", () => {
    const lms = pose();
    lms[LM.leftFootIndex] = { ...lms[LM.leftFootIndex]!, presence: 0 };
    const fig = stickFigure(lms, 16 / 9, [])!;
    expect(fig.height).toBe(100);
    const ys = Object.values(fig.points).map((p) => p!.y);
    expect(Math.min(...ys)).toBeCloseTo(8);
    expect(Math.max(...ys)).toBeCloseTo(92);
    expect(fig.points[LM.leftFootIndex]).toBeUndefined();
    expect(fig.bones.some(([a, b]) => a === LM.leftFootIndex || b === LM.leftFootIndex)).toBe(false);
    expect(fig.head).not.toBeNull();
  });
});

describe("mainFix", () => {
  it("picks a Fix over a Close, then the one furthest off", () => {
    const res = keyPositions([throwOf("side", { "plant-knee-at-plant": 125, "elbow-at-release": 100, "torso-lean-at-release": 40 })], 1);
    const fix = mainFix(res)!;
    // Elbow 100° is 55° under 155° (scale 10); lean 40° is 15° over 25° (its scale is smaller).
    const lean = IDEAL_RANGES["torso-lean-at-release"].scale, elbow = IDEAL_RANGES["elbow-at-release"].scale;
    expect(fix.row.key).toBe(55 / elbow > 15 / lean ? "elbow-at-release" : "torso-lean-at-release");
    expect(fix.row.verdict).toBe("fault");
    expect(mainFix(keyPositions([throwOf("side", { "elbow-at-release": 170 })], 1))).toBeNull();
  });
});
