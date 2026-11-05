import { describe, expect, it } from "vitest";
import { planEligible } from "../../core/plan/generate";
import type { ThrowStyle } from "../../core/pose/types";
import { liveScriptSchema } from "../liveSchema";
import { COACHING_RULES } from "../rules";
import { drillGear } from "../schema";
import { EASY_FIX_DRILLS } from "./easy-fixes";
import { getDrill } from "./index";

/** The fixes issue #60 found thin (0–1 plan-usable drills of their own), per throwing style. */
const THIN_FIXES: Record<ThrowStyle, string[]> = {
  backhand: [
    "torso-before-pelvis",
    "short-reach-back",
    "reach-back-drag",
    "elbow-hugging",
    "arm-before-torso",
    "hips-fire-early",
    "hips-fire-late",
    "short-final-stride",
  ],
  forehand: ["torso-before-pelvis", "hips-fire-late", "slow-brace", "arm-before-torso-forehand", "hips-fire-early"],
};

const NEW_IDS = new Set(EASY_FIX_DRILLS.map((d) => d.id));

describe("easy no-equipment drills for thin fixes (#60)", () => {
  it.each(EASY_FIX_DRILLS.map((d) => [d.id, d] as const))("%s: easy, bodyweight only, coached live, usable by the 2-week plan", (_id, d) => {
    expect(d.skillLevel).toBe("beginner");
    expect(drillGear(d)).toEqual(["none"]);
    const r = liveScriptSchema.safeParse(d.live);
    expect(r.success, r.error?.message).toBe(true);
    for (const style of d.styles) expect(planEligible(d, style), style).toBe(true);
    if (d.live!.nextDrillId) expect(getDrill(d.live!.nextDrillId), `next → ${d.live!.nextDrillId}`).toBeDefined();
    for (const c of d.live!.checks) if (c.tryDrillId) expect(getDrill(c.tryDrillId), `${c.id} → ${c.tryDrillId}`).toBeDefined();
  });

  it("each is marked for the owner's review and cites the research note", () => {
    for (const d of EASY_FIX_DRILLS) {
      expect(d.evidenceNote, d.id).toMatch(/awaiting the owner's review/);
      expect(d.evidenceNote, d.id).toMatch(/RESEARCH-THROWING-BIOMECHANICS\.md/);
      expect(d.evidenceNote, d.id).toMatch(/\[[A-E]\d+/);
    }
  });

  it("each is linked from at least one coaching rule", () => {
    for (const d of EASY_FIX_DRILLS) expect(COACHING_RULES.some((r) => r.drillIds.includes(d.id)), d.id).toBe(true);
  });

  it("every thin fix now has at least two new plan-usable drills of its own, per style", () => {
    for (const [style, ruleIds] of Object.entries(THIN_FIXES) as [ThrowStyle, string[]][]) {
      for (const ruleId of ruleIds) {
        const rule = COACHING_RULES.find((r) => r.id === ruleId)!;
        const own = rule.drillIds.filter((id) => NEW_IDS.has(id) && planEligible(getDrill(id)!, style));
        expect(own.length, `${style} ${ruleId}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("the spoken how-to is short sentences (it is read aloud before the reps)", () => {
    for (const d of EASY_FIX_DRILLS) {
      for (const text of [...d.live!.views.map((v) => v.instructions), d.live!.safety]) {
        for (const sentence of text.split(/(?<=[.!?])\s+/)) expect(sentence.split(/\s+/).length, `${d.id}: ${sentence}`).toBeLessThanOrEqual(16);
      }
    }
  });

  it("Elbow-Ahead Pull-Throughs needs no equipment: the marker is optional", () => {
    const d = getDrill("elbow-ahead-pull-throughs")!;
    expect(drillGear(d)).toEqual(["none"]);
    expect(d.equipment.join(" ")).toMatch(/towel, a pool noodle, or nothing/);
  });
});
