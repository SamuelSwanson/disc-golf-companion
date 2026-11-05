/**
 * The 2-week plan (issue #55): after the throw test, 13 practice days of about 10 minutes for the
 * top 1–2 fixes, then the throw test again on day 14.
 *
 * Owner's rules: every practice day is easy and needs no equipment (bodyweight + a disc + the
 * phone: only drills whose drillGear() is ["none"]); no rest or light days; 2–3 drills a day; tempo
 * slow (days 1–5) → medium (6–9) → game speed (10–13); reps capped so nobody gets tired; drills
 * vary across days.
 *
 * How drills are picked, per fix:
 * 1. The pool: the fix's own drills (the coaching rule's list, best first), then other drills that
 *    work on the same measurements (most shared first), up to MAX_POOL. A pool still smaller than
 *    MIN_POOL is topped up with drills on the same topics, so a fix with one drill isn't 13 days of
 *    the same thing. Only easy, no-equipment drills with a Live Coach script for the throwing style.
 * 2. The days: with two fixes a day has three drills, two in turn from the first fix's pool (a
 *    sliding window: A+B, B+C, C+D …, so each drill comes back on two days running) and the second
 *    fix's next drill, passing over the first fix's drills and yesterday's where it can. When the
 *    two pools share so many drills that there are fewer than six between them (or there is only
 *    one fix), the days are two drills from one rotation through all of them. Every pool drill
 *    comes round and two days running are never the same.
 * 3. Within a day, body-only drills come first (a warm-up), then standstill, one-step, run-up.
 *
 * Pure and deterministic: same input, same plan.
 */
import { drillGear, isWorkout, type Drill, type DrillStage } from "../../content/schema";
import type { Tempo } from "../live/types";
import type { ThrowStyle } from "../pose/types";
import { FALLBACK_DRILLS } from "../session/plan";

export const PLAN_DAYS = 14;
/** Days 1–13; day 14 is the retest. */
export const PRACTICE_DAYS = 13;
/** Target length of a practice day. */
export const DAY_MINUTES = 10;
/** Explaining and setting up a drill (placing the phone, turning). */
export const SETUP_MINUTES = 1;
/** About how long a rep takes at each tempo, with the reset between reps. */
export const SECONDS_PER_REP: Record<Tempo, number> = { slow: 30, medium: 22, game: 20 };
/** Most reps of one drill in a day: enough to learn, not enough to get tired. */
export const REP_CAP: Record<Tempo, number> = { slow: 8, medium: 10, game: 10 };
export const MIN_REPS = 4;
/** Drills per fix, before topping up. */
export const MAX_POOL = 5;
export const MIN_POOL = 4;
/** Different drills two fixes need between them for three drills a day. */
export const MIN_UNION_FOR_THREE = 6;
/** Length of the day-14 throw test, for the strip and the Today screen. */
export const RETEST_MINUTES = 10;

const STAGE_ORDER: Record<DrillStage, number> = { "no-throw": 0, standstill: 1, "one-step": 2, "run-up": 3 };

/** One thing to work on, with what the coaching rule knows about it. */
export interface PlanFix {
  ruleId: string;
  title: string;
  /** The rule's own drills, best first (before any style filtering). */
  drillIds: readonly string[];
  /** The measurements the rule reads: other drills on them count as related. */
  measurementIds: readonly string[];
}

export interface PlanDrill {
  drillId: string;
  /** The fix this drill is for (null in an all-round plan, when nothing stood out). */
  ruleId: string | null;
  tempo: Tempo;
  reps: number;
  minutes: number;
}

export interface PlanDay {
  /** 1–14. */
  day: number;
  kind: "practice" | "retest";
  /** Null on the retest day. */
  tempo: Tempo | null;
  minutes: number;
  /** Empty on the retest day. */
  drills: PlanDrill[];
}

export interface TwoWeekPlan {
  style: ThrowStyle;
  /** The fixes the plan works on (empty: an all-round plan). */
  fixes: { ruleId: string; title: string }[];
  days: PlanDay[];
}

export interface PlanInput {
  /** Most important first; only the first two are used. */
  fixes: readonly PlanFix[];
  style: ThrowStyle;
  /** The drill catalogue. Its order breaks ties. */
  drills: readonly Drill[];
}

/** Slow on days 1–5, medium on 6–9, game speed on 10–13. */
export function dayTempo(day: number): Tempo {
  return day <= 5 ? "slow" : day <= 9 ? "medium" : "game";
}

/** Easy, no equipment, coached live, for this throwing style, and about technique. */
export function planEligible(d: Drill, style: ThrowStyle): boolean {
  const gear = drillGear(d);
  return (
    gear.length === 1 &&
    gear[0] === "none" &&
    d.styles.includes(style) &&
    !!d.live &&
    d.skillLevel !== "advanced" &&
    !isWorkout(d) &&
    !d.topics.includes("filming")
  );
}

/** The drills a fix rotates through, best first (see the file comment). */
export function fixPool(fix: Pick<PlanFix, "drillIds" | "measurementIds">, style: ThrowStyle, drills: readonly Drill[]): string[] {
  const byId = new Map(drills.map((d) => [d.id, d]));
  const eligible = drills.filter((d) => planEligible(d, style));
  const pool = fix.drillIds.filter((id) => {
    const d = byId.get(id);
    return !!d && planEligible(d, style);
  });
  const ranked = (score: (d: Drill) => number) =>
    eligible
      .map((d, i) => ({ d, i, n: score(d) }))
      .filter((x) => x.n > 0 && !pool.includes(x.d.id))
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .map((x) => x.d.id);

  const measures = new Set(fix.measurementIds);
  for (const id of ranked((d) => d.relatedMeasurementIds.filter((m) => measures.has(m)).length)) {
    if (pool.length >= MAX_POOL) break;
    pool.push(id);
  }
  // Top up one at a time: topics of the rule's own drills (even ones this style can't use) and of
  // the pool so far, so each drill added can bring its topics along.
  while (pool.length < MIN_POOL) {
    const topics = new Set([...fix.drillIds, ...pool].flatMap((id) => byId.get(id)?.topics ?? []));
    const id = ranked((d) => d.topics.filter((t) => topics.has(t)).length)[0];
    if (!id) break;
    pool.push(id);
  }
  return pool;
}

/** Reps and minutes for one drill on a day with `count` drills. */
export function drillDose(tempo: Tempo, count: number): { reps: number; minutes: number } {
  const repSeconds = (DAY_MINUTES / count - SETUP_MINUTES) * 60;
  const reps = Math.min(REP_CAP[tempo], Math.max(MIN_REPS, Math.floor(repSeconds / SECONDS_PER_REP[tempo])));
  return { reps, minutes: SETUP_MINUTES + (reps * SECONDS_PER_REP[tempo]) / 60 };
}

const roundHalf = (n: number) => Math.round(n * 2) / 2;

export function generatePlan({ fixes, style, drills }: PlanInput): TwoWeekPlan {
  const stageOf = new Map(drills.map((d) => [d.id, STAGE_ORDER[d.stage]]));
  const owners = fixes
    .slice(0, 2)
    .map((f) => ({ ruleId: f.ruleId, title: f.title, pool: fixPool(f, style, drills) }))
    .filter((t) => t.pool.length > 0);
  /** The fix a drill is for: the first whose pool has it. */
  const ownerOf = (id: string) => owners.find((o) => o.pool.includes(id))?.ruleId ?? null;
  const union = [...new Set(owners.flatMap((o) => o.pool))];

  let pools: string[][];
  if (owners.length === 0) {
    // Nothing stood out (or nothing usable): an all-round plan around the style's all-round drill.
    pools = [fixPool({ drillIds: [FALLBACK_DRILLS[style]], measurementIds: [] }, style, drills)].filter((p) => p.length > 0);
  } else if (owners.length === 2 && union.length >= MIN_UNION_FOR_THREE) {
    pools = owners.map((o) => o.pool);
  } else {
    // One fix, or two whose drills overlap so much that three a day would bring the same few back
    // nearly every day: one rotation through all their drills (the first fix's first).
    pools = [union];
  }
  const tracks = pools.map((pool) => ({ pool, start: 0, next: 0 }));
  // Two rotations: the first fix gets two slots a day and the second one. One rotation: two slots.
  const slots = tracks.length >= 2 ? [0, 0, 1] : tracks.length === 1 ? [0, 0] : [];
  const perDay = tracks.map((_, i) => slots.filter((s) => s === i).length) as number[];

  /**
   * The track's next drill in turn that isn't on the day yet (moving its place on), or null.
   * `avoid`: drills to pass over, most avoided first, while there is any other choice.
   */
  const take = (t: (typeof tracks)[number], taken: Set<string>, avoid: Set<string>[]): string | null => {
    for (const skip of [...avoid, new Set<string>()])
      for (let k = 0; k < t.pool.length; k++) {
        const id = t.pool[(t.next + k) % t.pool.length]!;
        if (!taken.has(id) && !skip.has(id)) {
          t.next = (t.next + k + 1) % t.pool.length;
          return id;
        }
      }
    return null;
  };

  const days: PlanDay[] = [];
  let yesterday = new Set<string>();
  for (let day = 1; day <= PRACTICE_DAYS; day++) {
    const tempo = dayTempo(day);
    const taken = new Set<string>();
    // A fix with two slots starts its day one drill further on than the day before: each drill
    // comes back on two days running (time to learn it) and the pairs change (A+B, B+C, C+D …).
    // A fix with one slot takes its next drill, passing over the other fix's drills and yesterday's
    // when it can: the two fixes' drills overlap, and this keeps a shared drill from being on
    // almost every day and two days running from being the same.
    tracks.forEach((t, i) => {
      if (perDay[i]! >= 2) t.next = t.start;
    });
    const picks: { drillId: string; ruleId: string | null; slot: number }[] = [];
    slots.forEach((ti, slot) => {
      // The slot's own fix first; if its drills are all on the day already, another fix's.
      for (const j of [ti, ...tracks.keys()].filter((j, k, all) => all.indexOf(j) === k)) {
        const others = new Set(tracks.flatMap((t, k) => (k === j ? [] : t.pool)));
        const id = take(tracks[j]!, taken, perDay[j]! >= 2 ? [] : [new Set([...yesterday, ...others]), yesterday]);
        if (id) {
          taken.add(id);
          picks.push({ drillId: id, ruleId: ownerOf(id), slot });
          return;
        }
      }
    });
    tracks.forEach((t, i) => {
      if (perDay[i]! >= 2) t.start = (t.start + 1) % t.pool.length;
    });
    yesterday = taken;
    picks.sort((a, b) => (stageOf.get(a.drillId) ?? 0) - (stageOf.get(b.drillId) ?? 0) || a.slot - b.slot);
    const dose = drillDose(tempo, Math.max(1, picks.length));
    const planned = picks.map((p) => ({ drillId: p.drillId, ruleId: p.ruleId, tempo, reps: dose.reps, minutes: roundHalf(dose.minutes) }));
    days.push({ day, kind: "practice", tempo, minutes: Math.round(picks.length * dose.minutes), drills: planned });
  }
  days.push({ day: PLAN_DAYS, kind: "retest", tempo: null, minutes: RETEST_MINUTES, drills: [] });
  return { style, fixes: owners.map((o) => ({ ruleId: o.ruleId, title: o.title })), days };
}
