// Hip-fire timing: events → intervals (with ± uncertainty from fps) → coaching rules. Synthetic only.
import { describe, expect, it } from "vitest";
import { runCoaching } from "./engine";
import { computeIntervalsWithOptions } from "../measurements/intervals";
import type { DetectedEvent, ThrowEventType } from "../events/types";
import type { ThrowSetup } from "../pose/types";

const SETUP: ThrowSetup = { style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" };

/** A hand mark at real time `ms` on a clip filmed at `fps`. */
function mark(type: ThrowEventType, ms: number, fps: number): DetectedEvent {
  const frame = Math.round((ms * fps) / 1000);
  return { type, status: "manual", frame, timeMs: (frame * 1000) / fps, uncertaintyMs: 500 / fps, confidence: "high", note: "", detectorVersion: "manual" };
}

function coach(fps: number, marks: Array<[ThrowEventType, number]>) {
  const events = [...marks.map(([t, ms]) => mark(t, ms, fps)), mark("release", 1200, fps)];
  const measurements = computeIntervalsWithOptions(events, fps, { view: "side" });
  return { measurements, report: runCoaching({ setup: SETUP, fps, events, measurements }) };
}

const obs = (r: ReturnType<typeof runCoaching>, id: string) => r.observations.find((o) => o.id === id);

describe("hip-fire timing", () => {
  it("intervals carry the combined ± uncertainty from the capture frame rate", () => {
    const { measurements } = coach(240, [["plant-foot-contact", 1000], ["pelvis-rotation-start", 900]]);
    const m = measurements.find((x) => x.id === "interval-plant-to-pelvis-start")!;
    expect(m.value).toBeCloseTo(-100, 0);
    expect(m.uncertaintyMs).toBeCloseTo(Math.hypot(500 / 240, 500 / 240), 6);
  });

  it("hips firing clearly before plant → 'early' (possible, it's a technique reading) at 240 fps", () => {
    const { report } = coach(240, [["plant-foot-contact", 1000], ["pelvis-rotation-start", 900]]);
    expect(obs(report, "hips-fire-early")?.confidence).toBe("possible");
  });

  it("hips at or just after plant, together with full reach-back → nothing flagged", () => {
    const { report } = coach(240, [["plant-foot-contact", 1000], ["pelvis-rotation-start", 1020], ["max-reach-back", 1025], ["power-pocket", 1090]]);
    expect(obs(report, "hips-fire-early")).toBeUndefined();
    expect(obs(report, "hips-fire-late")).toBeUndefined();
  });

  it("hips firing well after full reach-back → 'late' (arm-led)", () => {
    const { report } = coach(240, [["plant-foot-contact", 1000], ["max-reach-back", 1025], ["pelvis-rotation-start", 1120], ["power-pocket", 1130]]);
    expect(obs(report, "hips-fire-late")?.confidence).toBe("possible");
  });

  it("at 30 fps the check says the precision is insufficient", () => {
    const { report } = coach(30, [["plant-foot-contact", 1000], ["pelvis-rotation-start", 900]]);
    expect(obs(report, "hips-fire-early")?.confidence).toBe("insufficient-evidence");
  });

  it("a value past the limit by less than its ± uncertainty is too close to call", () => {
    // 60 fps hand marks: ±8.3 ms each, ±11.8 ms combined. −45 ms is only 5 ms past the −40 ms limit.
    const close = coach(60, [["plant-foot-contact", 1000], ["pelvis-rotation-start", 955]]);
    expect(obs(close.report, "hips-fire-early")?.confidence).toBe("insufficient-evidence");
    expect(close.report.limitations.join(" ")).toMatch(/too close to the -40 ms limit/);
    const clear = coach(60, [["plant-foot-contact", 1000], ["pelvis-rotation-start", 900]]);
    expect(obs(clear.report, "hips-fire-early")?.confidence).toBe("possible");
  });
});
