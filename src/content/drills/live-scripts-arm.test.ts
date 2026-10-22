import { describe, expect, it } from "vitest";
import { IDEAL_RANGES } from "../../core/measurements/idealRanges";
import { liveScriptSchema } from "../liveSchema";
import { getDrill } from "./index";
import { LIVE_SCRIPTS_ARM } from "./live-scripts-arm";

const ARM_IDS = [
  "reach-back-line-check",
  "spring-back-rhythm",
  "pocket-pause-throws",
  "towel-extension-snaps",
  "elbow-up-band-pulls",
  "elbow-ahead-pull-throughs",
  "finish-and-hold",
  "hip-hinge-posture-holds",
  // Progression drills (#42)
  "standstill-reach-and-go",
  "x-step-to-pocket",
];

describe("arm live scripts", () => {
  it("covers exactly the agreed drills, and each drill exists and gets its script", () => {
    expect(Object.keys(LIVE_SCRIPTS_ARM).sort()).toEqual([...ARM_IDS].sort());
    for (const id of ARM_IDS) expect(getDrill(id)?.live, id).toBe(LIVE_SCRIPTS_ARM[id]);
  });

  it.each(ARM_IDS)("%s: passes the live script schema and points at real drills", (id) => {
    const s = LIVE_SCRIPTS_ARM[id]!;
    const r = liveScriptSchema.safeParse(s);
    expect(r.success, r.error?.message).toBe(true);
    if (s.nextDrillId) expect(getDrill(s.nextDrillId), `${id} next → ${s.nextDrillId}`).toBeDefined();
    for (const c of s.checks) if (c.tryDrillId) expect(getDrill(c.tryDrillId), `${id}/${c.id} → ${c.tryDrillId}`).toBeDefined();
  });

  it("uses the agreed mode per drill type", () => {
    const technique = [
      "reach-back-line-check",
      "spring-back-rhythm",
      "pocket-pause-throws",
      "towel-extension-snaps",
      "elbow-ahead-pull-throughs",
      "standstill-reach-and-go",
      "x-step-to-pocket",
    ];
    for (const id of technique) expect(LIVE_SCRIPTS_ARM[id]!.repType, id).toBe("sequence");
    expect(LIVE_SCRIPTS_ARM["elbow-up-band-pulls"]!.repType).toBe("workout-rep");
    expect(LIVE_SCRIPTS_ARM["finish-and-hold"]!.repType).toBe("hold");
    expect(LIVE_SCRIPTS_ARM["hip-hinge-posture-holds"]!.repType).toBe("hold");
  });

  it("arm and pocket drills only frame head to hips", () => {
    const arm = ARM_IDS.filter((id) => id !== "hip-hinge-posture-holds");
    for (const id of arm) for (const v of LIVE_SCRIPTS_ARM[id]!.views) expect(v.framing, `${id} ${v.view}`).toBe("upper-body");
  });

  it("pocket angle thresholds come from IDEAL_RANGES", () => {
    for (const id of ARM_IDS) {
      for (const c of LIVE_SCRIPTS_ARM[id]!.checks) {
        if (c.measure.kind !== "value") continue;
        if (c.measure.source === "shoulder-arm-angle") {
          const r = IDEAL_RANGES["shoulder-arm-angle"];
          expect([r.target.min, r.watch.min], `${id}/${c.id}`).toContain(c.pass.min);
        }
        if (c.measure.source === "arm-torso-angle") {
          const mins: (number | undefined)[] = [IDEAL_RANGES["arm-torso-angle"].target.min, IDEAL_RANGES["arm-torso-pull-min"].target.min];
          expect(mins, `${id}/${c.id}`).toContain(c.pass.min);
        }
      }
    }
  });

  it("the reach-back is never held in the throwing drills (owner: a split second)", () => {
    for (const id of ["spring-back-rhythm", "pocket-pause-throws", "towel-extension-snaps", "elbow-ahead-pull-throughs", "standstill-reach-and-go", "x-step-to-pocket"]) {
      const step = LIVE_SCRIPTS_ARM[id]!.sequence!.steps[0]!;
      expect(step.detect.holdMs ?? 0, id).toBe(0);
      expect(step.passThrough, id).toBe(true);
    }
  });
});
