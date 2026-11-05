/**
 * Where a running plan is (issue #56). Days are done in order, one a day: "today" is the first day
 * not done yet, except that a day ticked off today stays on screen ("Day 4 done") until tomorrow.
 * Missing a calendar day doesn't skip a plan day.
 */
import { PLAN_DAYS } from "./generate";

export interface DayState {
  day: number;
  /** ISO time it was ticked off, or null. */
  completedAt: string | null;
}

export interface PlanProgress {
  /** The day to show: the one to do next, or the one just done today. */
  day: number;
  /** todo: `day` is next; done: `day` was ticked off today; finished: all 14 done. */
  state: "todo" | "done" | "finished";
  doneDays: number;
  /** The first day not done (null when finished). */
  next: number | null;
}

/** Same calendar day in local time. */
export function sameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function planProgress(days: readonly DayState[], now: Date): PlanProgress {
  const ordered = [...days].sort((a, b) => a.day - b.day);
  const doneDays = ordered.filter((d) => d.completedAt).length;
  const next = ordered.find((d) => !d.completedAt)?.day ?? null;
  if (next === null) return { day: ordered.at(-1)?.day ?? PLAN_DAYS, state: "finished", doneDays, next };
  const last = ordered
    .filter((d) => d.completedAt && d.day < next)
    .sort((a, b) => Date.parse(b.completedAt!) - Date.parse(a.completedAt!))[0];
  if (last && sameLocalDay(new Date(last.completedAt!), now)) return { day: last.day, state: "done", doneDays, next };
  return { day: next, state: "todo", doneDays, next };
}

/** Ticks off the first day not done yet. Returns the new days (unchanged when all are done). */
export function completeNextDay<T extends DayState>(days: readonly T[], at: Date): T[] {
  const next = [...days].sort((a, b) => a.day - b.day).find((d) => !d.completedAt);
  return days.map((d) => (d === next ? { ...d, completedAt: at.toISOString() } : d));
}
