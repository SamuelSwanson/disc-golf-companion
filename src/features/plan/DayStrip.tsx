import type { PlanDayRecord } from "../../data/types";
import s from "./plan.module.css";

/** The 14 days in a row: done days filled, today outlined, day 14 marked "Test". */
export function DayStrip({ days, today }: { days: readonly PlanDayRecord[]; today: number | null }) {
  return (
    <ol className={s.strip} aria-label="Your 14 days">
      {days.map((d) => {
        const done = !!d.completedAt;
        const isToday = d.day === today;
        const test = d.kind === "retest";
        const cls = [s.cell, done && s.cellDone, isToday && s.cellToday, test && s.cellTest].filter(Boolean).join(" ");
        const label = `${test ? "Day 14, throw test" : `Day ${d.day}`}: ${done ? "done" : isToday ? "today" : "to do"}`;
        return (
          <li key={d.day} className={cls} aria-label={label} aria-current={isToday ? "step" : undefined}>
            <span aria-hidden>{test ? "Test" : d.day}</span>
          </li>
        );
      })}
    </ol>
  );
}
