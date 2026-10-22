import { describe, expect, it } from "vitest";
import { IDEAL_RANGES } from "../../core/measurements/idealRanges";
import { viewFraming } from "../../core/live/types";
import { liveScriptSchema } from "../liveSchema";
import { drillSchema, type Drill } from "../schema";
import { getDrill } from "./index";
import { LIVE_DRILLS } from "./live";
import { LIVE_SCRIPTS_FOOTWORK } from "./live-scripts-footwork";

const FOOTWORK_IDS = [
  "plant-and-freeze",
  "one-step-brace",
  "x-step-rhythm-walkthrough",
  "approach-speed-ramp",
  "closed-plant-step-throughs",
  "hips-lead-rotations",
  "standstill-ladder",
  // Progression drills (#42)
  "standstill-brace-turns",
  "standstill-hips-first-throws",
  "x-step-plant-then-hips",
];

const ALL: Record<string, NonNullable<Drill["live"]>> = { ...LIVE_SCRIPTS_FOOTWORK, "fire-hips-pull-through": getDrill("fire-hips-pull-through")!.live! };

describe("footwork live scripts", () => {
  it("covers exactly the agreed drills, and each drill exists and gets its script", () => {
    expect(Object.keys(LIVE_SCRIPTS_FOOTWORK).sort()).toEqual([...FOOTWORK_IDS].sort());
    for (const id of FOOTWORK_IDS) expect(getDrill(id)?.live, id).toBe(LIVE_SCRIPTS_FOOTWORK[id]);
  });

  it.each(Object.keys(ALL))("%s: passes the live script schema and points at real drills", (id) => {
    const s = ALL[id]!;
    const r = liveScriptSchema.safeParse(s);
    expect(r.success, r.error?.message).toBe(true);
    if (s.nextDrillId) expect(getDrill(s.nextDrillId), `${id} next → ${s.nextDrillId}`).toBeDefined();
    for (const c of s.checks) if (c.tryDrillId) expect(getDrill(c.tryDrillId), `${id}/${c.id} → ${c.tryDrillId}`).toBeDefined();
  });

  it("uses the agreed mode per drill type", () => {
    for (const id of ["one-step-brace", "closed-plant-step-throughs", "hips-lead-rotations", "standstill-ladder", "fire-hips-pull-through", "standstill-brace-turns"]) {
      expect(ALL[id]!.repType, id).toBe("sequence");
    }
    expect(ALL["plant-and-freeze"]!.repType).toBe("hold");
    expect(ALL["x-step-rhythm-walkthrough"]!.repType).toBe("full-speed-rep");
    expect(ALL["approach-speed-ramp"]!.repType).toBe("full-speed-rep");
    expect(ALL["standstill-hips-first-throws"]!.repType).toBe("full-speed-rep");
    expect(ALL["x-step-plant-then-hips"]!.repType).toBe("full-speed-rep");
  });

  it("real-speed timing checks use the full ideal range (no coach pauses to stretch the gaps)", () => {
    const linked = (id: string, check: string) => ALL[id]!.checks.find((c) => c.id === check)!;
    expect(linked("x-step-plant-then-hips", "hips-after-plant").pass).toEqual(IDEAL_RANGES["plant-to-hips-fire"].target);
    expect(linked("x-step-plant-then-hips", "hips-before-shoulders").pass).toEqual(IDEAL_RANGES["hips-before-shoulders"].target);
    expect(linked("standstill-hips-first-throws", "hips-before-shoulders").pass).toEqual(IDEAL_RANGES["hips-before-shoulders"].target);
  });

  it("run-ups use a full-body side view; hip-timing checks are rear-view unless the drill can only be filmed from the side", () => {
    for (const id of ["x-step-rhythm-walkthrough", "approach-speed-ramp"]) {
      const side = ALL[id]!.views.find((v) => v.view === "side");
      expect(side && viewFraming(side), id).toBe("full-body");
    }
    for (const [id, s] of Object.entries(ALL)) {
      for (const c of s.checks) {
        if (c.measure.kind !== "gap" || c.measure.to !== "hip-turn-start") continue;
        const sideOnly = s.views.length === 1 && s.views[0]!.view === "side";
        if (!sideOnly) expect(c.views, `${id}/${c.id}`).toEqual(["rear"]);
      }
    }
  });

  it("thresholds for matching measures come from IDEAL_RANGES", () => {
    const linked = (id: string, check: string) => ALL[id]!.checks.find((c) => c.id === check)!;
    expect(linked("approach-speed-ramp", "hips-after-plant").idealRangeId).toBe("plant-to-hips-fire");
    expect(linked("approach-speed-ramp", "plant-foot-closed").idealRangeId).toBe("plant-foot-angle");
    expect(linked("closed-plant-step-throughs", "plant-foot-closed").idealRangeId).toBe("plant-foot-angle");
    expect(linked("x-step-rhythm-walkthrough", "final-stride").idealRangeId).toBe("stride-length");
    expect(linked("one-step-brace", "plant-knee-soft").idealRangeId).toBe("plant-knee-at-plant");
    expect(linked("plant-and-freeze", "finish-still").idealRangeId).toBe("follow-through-sway");
    expect(linked("fire-hips-pull-through", "elbow-ahead").idealRangeId).toBe("shoulder-arm-angle");
    expect(linked("fire-hips-pull-through", "elbow-up-away").idealRangeId).toBe("arm-torso-angle");
    // Linked checks' fallbacks equal the range's target.
    for (const [id, s] of Object.entries(ALL)) {
      for (const c of s.checks) {
        if (!c.idealRangeId) continue;
        const r = IDEAL_RANGES[c.idealRangeId as keyof typeof IDEAL_RANGES];
        expect(c.pass, `${id}/${c.id}`).toEqual(r.target);
      }
    }
    // Sequences use only the lower limit of the timing ranges (the coach's pauses stretch the gaps).
    expect(linked("closed-plant-step-throughs", "hips-after-plant").pass).toEqual({ min: IDEAL_RANGES["plant-to-hips-fire"].target.min });
    expect(linked("fire-hips-pull-through", "hips-not-before-plant").pass).toEqual({ min: IDEAL_RANGES["plant-to-hips-fire"].target.min });
    expect(linked("hips-lead-rotations", "hips-before-shoulders").pass).toEqual({ min: IDEAL_RANGES["hips-before-shoulders"].target.min });
  });

  it("uses the owner's phrases", () => {
    const text = JSON.stringify(ALL);
    for (const phrase of ["Plant, then fire the hips", "Land first", "Elbow first", "elbow ahead"]) expect(text, phrase).toMatch(new RegExp(phrase, "i"));
  });
});

describe("Fire the Hips to Pull Through", () => {
  it("is appended at the end of LIVE_DRILLS and is a valid drill", () => {
    const d = LIVE_DRILLS[LIVE_DRILLS.length - 1]!;
    expect(d.id).toBe("fire-hips-pull-through");
    const r = drillSchema.safeParse(d);
    expect(r.success, r.error?.message).toBe(true);
  });

  it("calls plant → hips → pull through → pocket, with the pocket checks on the last step", () => {
    const seq = getDrill("fire-hips-pull-through")!.live!.sequence!;
    expect(seq.steps.map((s) => s.id)).toEqual(["plant", "hips", "pull-through", "pocket"]);
    expect(seq.steps[3]!.checks).toEqual(["elbow-ahead", "elbow-up-away"]);
  });
});
