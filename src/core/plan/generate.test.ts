import { describe, expect, it } from "vitest";
import { ALL_DRILLS, getDrill } from "../../content/drills";
import { COACHING_RULES } from "../../content/rules";
import { drillGear, isWorkout, type Drill } from "../../content/schema";
import type { ThrowStyle } from "../pose/types";
import { NOT_TECHNIQUE_RULES } from "../session/findings";
import {
  DAY_MINUTES,
  dayTempo,
  drillDose,
  fixPool,
  generatePlan,
  MIN_POOL,
  PLAN_DAYS,
  PRACTICE_DAYS,
  REP_CAP,
  type PlanDay,
  type TwoWeekPlan,
} from "./generate";
import { planFixes, ruleMeasurements } from "./fixes";

const STYLES: ThrowStyle[] = ["backhand", "forehand"];
const rulesFor = (style: ThrowStyle) => COACHING_RULES.filter((r) => r.styles.includes(style) && !NOT_TECHNIQUE_RULES.includes(r.id));
const plan = (style: ThrowStyle, ruleIds: string[]) =>
  generatePlan({ fixes: planFixes(ruleIds.map((ruleId) => ({ ruleId, title: ruleId })), COACHING_RULES), style, drills: ALL_DRILLS });

/** Every plan the throw test can lead to: nothing found, each fix alone, and each pair. */
function allPlans(): { style: ThrowStyle; ids: string[]; p: TwoWeekPlan }[] {
  return STYLES.flatMap((style) => {
    const ids = rulesFor(style).map((r) => r.id);
    const sets = [[], ...ids.map((a) => [a]), ...ids.flatMap((a) => ids.filter((b) => b !== a).map((b) => [a, b]))];
    return sets.map((set) => ({ style, ids: set, p: plan(style, set) }));
  });
}
const ALL = allPlans();
const practice = (p: TwoWeekPlan) => p.days.filter((d) => d.kind === "practice");

describe("generatePlan: shape", () => {
  it("13 practice days, then the throw test on day 14", () => {
    const p = plan("backhand", ["short-reach-back", "plant-foot-slide"]);
    expect(p.days.map((d) => d.day)).toEqual(Array.from({ length: PLAN_DAYS }, (_, i) => i + 1));
    expect(practice(p)).toHaveLength(PRACTICE_DAYS);
    expect(p.days[13]).toMatchObject({ day: 14, kind: "retest", tempo: null, drills: [] });
    expect(p.fixes).toEqual([
      { ruleId: "short-reach-back", title: "short-reach-back" },
      { ruleId: "plant-foot-slide", title: "plant-foot-slide" },
    ]);
  });

  it("is deterministic", () => {
    expect(plan("forehand", ["bent-elbow-at-release-forehand"])).toEqual(plan("forehand", ["bent-elbow-at-release-forehand"]));
  });

  it("uses only the top two fixes", () => {
    const p = plan("backhand", ["short-reach-back", "plant-foot-slide", "head-drift-forward"]);
    expect(p.fixes.map((f) => f.ruleId)).toEqual(["short-reach-back", "plant-foot-slide"]);
    expect(new Set(practice(p).flatMap((d) => d.drills.map((x) => x.ruleId)))).toEqual(new Set(["short-reach-back", "plant-foot-slide"]));
  });

  it("nothing stood out: an all-round plan", () => {
    for (const style of STYLES) {
      const p = plan(style, []);
      expect(p.fixes).toEqual([]);
      expect(practice(p).every((d) => d.drills.length >= 2 && d.drills.every((x) => x.ruleId === null))).toBe(true);
    }
  });
});

/** Checks every practice day of every plan; returns the problems found (none expected). */
function problems(check: (d: PlanDay, style: ThrowStyle) => string | null): string[] {
  return ALL.flatMap(({ style, ids, p }) =>
    practice(p).flatMap((d) => {
      const err = check(d, style);
      return err ? [`${style} ${ids.join("+") || "(nothing found)"} day ${d.day}: ${err}`] : [];
    }),
  );
}

describe("generatePlan: the owner's rules, for every possible plan", () => {
  it(`checks ${ALL.length} plans`, () => {
    expect(ALL.length).toBeGreaterThan(300);
  });

  it("no equipment, easy, coached live, right style, technique only", () => {
    const bad = problems((d, style) => {
      for (const x of d.drills) {
        const drill = getDrill(x.drillId)!;
        if (drillGear(drill).join() !== "none") return `${x.drillId} needs gear`;
        if (!drill.styles.includes(style)) return `${x.drillId} is not for ${style}`;
        if (!drill.live) return `${x.drillId} has no Live Coach script`;
        if (drill.skillLevel === "advanced") return `${x.drillId} is advanced`;
        if (isWorkout(drill)) return `${x.drillId} is a workout`;
      }
      return null;
    });
    expect(bad).toEqual([]);
  });

  it("2–3 different drills a day, about 10 minutes", () => {
    const bad = problems((d) => {
      if (d.drills.length < 2 || d.drills.length > 3) return `${d.drills.length} drills`;
      if (new Set(d.drills.map((x) => x.drillId)).size !== d.drills.length) return "a drill twice";
      const sum = d.drills.reduce((n, x) => n + x.minutes, 0);
      if (sum < DAY_MINUTES - 2 || sum > DAY_MINUTES + 1) return `${sum} minutes`;
      if (Math.abs(d.minutes - sum) > 1) return `says ${d.minutes} minutes, drills add up to ${sum}`;
      return null;
    });
    expect(bad).toEqual([]);
  });

  it("tempo: slow on days 1–5, medium on 6–9, game speed on 10–13", () => {
    const p = plan("backhand", ["shoulder-collapse"]);
    expect(practice(p).map((d) => d.tempo)).toEqual([...Array(5).fill("slow"), ...Array(4).fill("medium"), ...Array(4).fill("game")]);
    for (const d of practice(p)) for (const x of d.drills) expect(x.tempo).toBe(d.tempo);
    expect([1, 5, 6, 9, 10, 13].map(dayTempo)).toEqual(["slow", "slow", "medium", "medium", "game", "game"]);
  });

  it("caps reps so nobody gets tired", () => {
    const bad = problems((d) => {
      const x = d.drills.find((x) => x.reps < 1 || x.reps > REP_CAP[x.tempo]);
      return x ? `${x.reps} reps of ${x.drillId}` : null;
    });
    expect(bad).toEqual([]);
  });

  it("body-only drills come first in a day", () => {
    const order = ["no-throw", "standstill", "one-step", "run-up"];
    const bad = problems((d) => {
      const stages = d.drills.map((x) => order.indexOf(getDrill(x.drillId)!.stage));
      return stages.some((s, i) => i > 0 && s < stages[i - 1]!) ? "out of order" : null;
    });
    expect(bad).toEqual([]);
  });

  it("varies the drills: two days running are never the same, and every drill of each fix comes round", () => {
    const bad = ALL.flatMap(({ style, ids, p }) => {
      const label = `${style} ${ids.join("+") || "(nothing found)"}`;
      const days = practice(p).map((d) => d.drills.map((x) => x.drillId).sort().join());
      const out = days.flatMap((day, i) => (i > 0 && day === days[i - 1] ? [`${label}: day ${i + 1} repeats day ${i}`] : []));
      if (new Set(days).size < 3) out.push(`${label}: only ${new Set(days).size} different days`);
      const used = new Set(practice(p).flatMap((d) => d.drills.map((x) => x.drillId)));
      for (const f of planFixes(ids.slice(0, 2).map((ruleId) => ({ ruleId, title: ruleId })), COACHING_RULES))
        for (const id of fixPool(f, style, ALL_DRILLS)) if (!used.has(id)) out.push(`${label}: ${f.ruleId}'s ${id} never comes up`);
      return out;
    });
    expect(bad).toEqual([]);
  });

  it("no drill is on more than 9 of the 13 days", () => {
    const bad = ALL.flatMap(({ style, ids, p }) => {
      const count = new Map<string, number>();
      for (const d of practice(p)) for (const x of d.drills) count.set(x.drillId, (count.get(x.drillId) ?? 0) + 1);
      return [...count].filter(([, n]) => n > 9).map(([id, n]) => `${style} ${ids.join("+")}: ${id} on ${n} days`);
    });
    expect(bad).toEqual([]);
  });

  it("with two fixes, most days work on both", () => {
    const bad = ALL.filter(({ ids }) => ids.length === 2).flatMap(({ style, ids, p }) => {
      const pools = planFixes(ids.map((ruleId) => ({ ruleId, title: ruleId })), COACHING_RULES).map((f) => new Set(fixPool(f, style, ALL_DRILLS)));
      const both = practice(p).filter((d) => pools.every((pool) => d.drills.some((x) => pool.has(x.drillId)))).length;
      return both < 11 ? [`${style} ${ids.join("+")}: both fixes on only ${both} days`] : [];
    });
    expect(bad).toEqual([]);
  });
});

describe("fixPool", () => {
  it("the rule's own drills first, then related ones", () => {
    const rule = COACHING_RULES.find((r) => r.id === "plant-foot-slide")!;
    const pool = fixPool({ drillIds: rule.drillIds, measurementIds: ruleMeasurements(rule) }, "backhand", ALL_DRILLS);
    expect(pool.slice(0, 2)).toEqual(["plant-and-freeze", "one-step-brace"]);
    expect(pool.length).toBeGreaterThanOrEqual(MIN_POOL);
  });

  it("leaves out drills that need gear, even the rule's own", () => {
    const rule = COACHING_RULES.find((r) => r.id === "elbow-hugging")!;
    expect(rule.drillIds).toContain("elbow-up-band-pulls");
    expect(fixPool({ drillIds: rule.drillIds, measurementIds: ruleMeasurements(rule) }, "backhand", ALL_DRILLS)).not.toContain("elbow-up-band-pulls");
  });

  it("leaves out a gear drill even when it is the only match", () => {
    const band: Drill = { ...getDrill("pocket-pause-throws")!, id: "band-only", gear: ["band"] };
    expect(fixPool({ drillIds: ["band-only"], measurementIds: [] }, "backhand", [band])).toEqual([]);
    const p = generatePlan({ fixes: [{ ruleId: "x", title: "x", drillIds: ["band-only"], measurementIds: [] }], style: "backhand", drills: [band] });
    expect(practice(p).every((d) => d.drills.length === 0)).toBe(true);
  });

  it("tops up small pools so every fix has at least four drills to rotate", () => {
    for (const style of STYLES)
      for (const r of rulesFor(style)) expect(fixPool({ drillIds: r.drillIds, measurementIds: ruleMeasurements(r) }, style, ALL_DRILLS).length, `${style} ${r.id}`).toBeGreaterThanOrEqual(MIN_POOL);
  });
});

describe("drillDose", () => {
  it("fits the day into about 10 minutes", () => {
    for (const tempo of ["slow", "medium", "game"] as const)
      for (const n of [2, 3]) {
        const { minutes } = drillDose(tempo, n);
        expect(minutes * n).toBeGreaterThanOrEqual(DAY_MINUTES - 2);
        expect(minutes * n).toBeLessThanOrEqual(DAY_MINUTES + 0.5);
      }
  });
});
