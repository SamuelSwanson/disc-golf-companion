import { describe, expect, it } from "vitest";
import { liveScriptSchema } from "../liveSchema";
import { IDEAL_RANGES } from "../../core/measurements/idealRanges";
import { validateLiveScript } from "../../core/live/validate";
import { ALL_DRILLS, getDrill } from "./index";
import { LIVE_SCRIPTS_FOREHAND } from "./live-scripts-forehand";
import { LiveViewEngine } from "../../core/live/engine";
import { ctx, makePose, mirrorPose } from "../../core/live/testing/synthetic";
import type { Landmark } from "../../core/pose/types";

const ids = new Set(ALL_DRILLS.map((d) => d.id));

describe("forehand live scripts", () => {
  it("covers the three forehand technique drills and leaves nose-angle and filming unscripted", () => {
    expect(Object.keys(LIVE_SCRIPTS_FOREHAND).sort()).toEqual(["forehand-elbow-lead", "forehand-plant-and-turn", "forehand-short-flicks"]);
    expect(getDrill("nose-angle-check-set")?.live).toBeUndefined();
    expect(getDrill("filming-setup")?.live).toBeUndefined();
  });

  it.each(Object.entries(LIVE_SCRIPTS_FOREHAND))("%s: attached, valid, and only refers to drills that exist", (id, script) => {
    expect(getDrill(id)?.live).toBe(script);
    expect(getDrill(id)?.styles).toContain("forehand");
    expect(validateLiveScript(script)).toEqual([]);
    expect(liveScriptSchema.safeParse(script).success).toBe(true);
    if (script.nextDrillId) expect(ids.has(script.nextDrillId), script.nextDrillId).toBe(true);
    for (const c of script.checks) if (c.tryDrillId) expect(ids.has(c.tryDrillId), `${c.id} → ${c.tryDrillId}`).toBe(true);
  });

  it.each(Object.entries(LIVE_SCRIPTS_FOREHAND))("%s: technique drill = coached sequence, dry reps, side view only", (_id, script) => {
    expect(script.repType).toBe("sequence");
    expect(script.sequence?.defaultTempo).toBe("slow");
    expect(script.safety).toMatch(/dry/i);
    expect(script.views.map((v) => v.view)).toEqual(["side"]);
  });

  it("uses role names only, so left- and right-handed throwers both work", () => {
    const text = JSON.stringify(LIVE_SCRIPTS_FOREHAND);
    expect(text).not.toMatch(/"(left|right)-(shoulder|elbow|wrist|hip|knee|ankle|heel|toe)"/);
    expect(text).not.toMatch(/\b(left|right) (foot|hand|arm|leg|knee|elbow)\b/i);
  });

  it("takes thresholds from IDEAL_RANGES where a matching range exists", () => {
    const check = (drill: string, check: string) => LIVE_SCRIPTS_FOREHAND[drill]!.checks.find((c) => c.id === check)!;
    expect(check("forehand-short-flicks", "forearm-through").pass).toEqual({ min: IDEAL_RANGES["elbow-at-release-forehand"].target.min });
    expect(check("forehand-elbow-lead", "hips-before-arm").pass).toEqual({ min: IDEAL_RANGES["hips-fire-to-pocket"].target.min });
    expect(check("forehand-plant-and-turn", "plant-knee-soft").pass).toEqual(IDEAL_RANGES["plant-knee-at-plant"].target);
    expect(check("forehand-plant-and-turn", "head-over-plant").pass).toEqual(IDEAL_RANGES["head-sway"].target);
    expect(check("forehand-plant-and-turn", "finish-steady").pass).toEqual(IDEAL_RANGES["follow-through-sway"].target);
  });
});

/**
 * Smoke test through the real engine: a right-handed forehand thrower, side view, chest to the camera
 * (subject's left = image-right, so the target is image-right). The wrist goes back, flicks through
 * with the arm extending, then the finish is held. The left-handed run is the mirror image.
 */
describe("forehand-short-flicks through the live engine", () => {
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
  function flickFrames(snap = 1): Landmark[][] {
    const pose = (hf: number, ext: number) =>
      makePose({
        rightElbow: { x: lerp(0.43, 0.55, ext), y: lerp(0.45, 0.36, ext) },
        rightWrist: { x: 0.5 + hf * 0.68, y: lerp(0.5, 0.42, ext) },
      });
    const frames: Landmark[][] = [];
    const hold = (n: number, hf: number, ext: number) => {
      for (let i = 0; i < n; i++) frames.push(pose(hf, ext));
    };
    const move = (n: number, a: number, b: number, ea: number, eb: number) => {
      for (let i = 1; i <= n; i++) frames.push(pose(lerp(a, b, i / n), lerp(ea, eb, i / n)));
    };
    for (let rep = 0; rep < 2; rep++) {
      hold(60, -0.02, 0); // ready, still
      move(10, -0.02, -0.2, 0, 0); // disc back
      hold(40, -0.2, 0);
      move(10, -0.2, 0.28, 0, snap); // flick
      hold(80, 0.28, snap); // finish
      move(10, 0.28, -0.02, snap, 0);
      hold(40, -0.02, 0);
    }
    return frames;
  }

  it.each([
    ["right", (l: Landmark[]) => l, 1],
    ["left", mirrorPose, -1],
  ] as const)("%s-handed: completes reps and judges every check", (handedness, map, targetDir) => {
    const script = LIVE_SCRIPTS_FOREHAND["forehand-short-flicks"]!;
    const e = new LiveViewEngine(script, 0, ctx({ style: "forehand", handedness, framing: "upper-body", targetDir, bodyHeight: 0.68 }));
    let t = 0;
    for (const f of flickFrames()) {
      e.step(map(f), t);
      t += 33;
    }
    expect(e.reps.length).toBeGreaterThanOrEqual(1);
    const r = e.reps[0]!;
    expect(r.steps?.every((s) => s.reachedMs !== null)).toBe(true);
    const byId = Object.fromEntries(r.checks.map((c) => [c.id, c]));
    expect(byId["elbow-by-side"]!.status).toBe("pass");
    expect(byId["short-swing"]!.status).toBe("pass");
    expect(byId["forearm-through"]!.status).toBe("pass");
    expect(byId["finish-steady"]!.status).toBe("pass");
  });

  it("a flick with the arm still bent is flagged", () => {
    const e = new LiveViewEngine(LIVE_SCRIPTS_FOREHAND["forehand-short-flicks"]!, 0, ctx({ style: "forehand", handedness: "right", framing: "upper-body", targetDir: 1, bodyHeight: 0.68 }));
    let t = 0;
    for (const f of flickFrames(0)) {
      e.step(f, t);
      t += 33;
    }
    expect(e.reps[0]!.checks.find((c) => c.id === "forearm-through")!.status).toBe("fail");
  });
});
