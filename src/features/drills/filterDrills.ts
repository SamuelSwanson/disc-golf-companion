import { DRILL_STAGES, DRILL_STAGE_LABELS, drillGear, isWorkout, SKILL_LEVELS, type Drill, type DrillStage, type Gear, type SkillLevel, type Topic } from "../../content/schema";
import type { ThrowStyle } from "../../core/pose/types";
import { MEASUREMENT_CATALOG } from "../../core/measurements/catalog";

export interface DrillFilters {
  query: string;
  skillLevel: SkillLevel | "";
  stage: DrillStage | "";
  style: ThrowStyle | "";
  topic: Topic | "";
  measurementId: string;
  /** Drills that need this gear ("none" = bodyweight only). */
  gear: Gear | "";
}

export const EMPTY_FILTERS: DrillFilters = { query: "", skillLevel: "", stage: "", style: "", topic: "", measurementId: "", gear: "" };

function haystack(d: Drill): string {
  const labels = d.relatedMeasurementIds.map((id) => MEASUREMENT_CATALOG[id].label);
  return [d.name, d.objective, d.setup, ...d.steps, ...d.whatToObserve, ...d.topics, DRILL_STAGE_LABELS[d.stage], ...labels].join(" ").toLowerCase();
}

export function filterDrills(drills: Drill[], f: DrillFilters): Drill[] {
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean);
  return drills.filter((d) => {
    if (f.skillLevel && d.skillLevel !== f.skillLevel) return false;
    if (f.stage && d.stage !== f.stage) return false;
    if (f.style && !d.styles.includes(f.style)) return false;
    if (f.topic && !d.topics.includes(f.topic)) return false;
    if (f.measurementId && !(d.relatedMeasurementIds as string[]).includes(f.measurementId)) return false;
    if (f.gear && !drillGear(d).includes(f.gear)) return false;
    if (words.length) {
      const h = haystack(d);
      if (!words.every((w) => h.includes(w))) return false;
    }
    return true;
  });
}

/** Guides that aren't training drills (filming tips); left out of the Progression view. */
export function isTrainingDrill(d: Drill): boolean {
  return !d.topics.includes("filming");
}

/**
 * Drills grouped by footwork stage, in progression order (every stage is listed, even when empty).
 * Within a stage: beginner → advanced, otherwise in library order.
 */
export function groupByStage(drills: Drill[]): { stage: DrillStage; drills: Drill[] }[] {
  const level = (d: Drill) => SKILL_LEVELS.indexOf(d.skillLevel);
  return DRILL_STAGES.map((stage) => ({
    stage,
    drills: drills.filter((d) => d.stage === stage && isTrainingDrill(d)).sort((a, b) => level(a) - level(b)),
  }));
}

export type ThrowGroup = "backhand" | "forehand" | "both";

/** Technique drills by throw: backhand only, forehand only, then both (workouts and filming tips left out). */
export function groupByThrow(drills: Drill[]): { group: ThrowGroup; drills: Drill[] }[] {
  const technique = drills.filter((d) => isTrainingDrill(d) && !isWorkout(d));
  const only = (style: "backhand" | "forehand") => technique.filter((d) => d.styles.length === 1 && d.styles[0] === style);
  return [
    { group: "backhand", drills: only("backhand") },
    { group: "forehand", drills: only("forehand") },
    { group: "both", drills: technique.filter((d) => d.styles.length > 1) },
  ];
}

/** Workouts, grouped by the gear they need (bodyweight first). */
export function groupWorkoutsByGear(drills: Drill[]): { gear: Gear; drills: Drill[] }[] {
  const workouts = drills.filter(isWorkout);
  const gears = [...new Set(workouts.map((d) => drillGear(d)[0]!))];
  gears.sort((a, b) => (a === "none" ? -1 : b === "none" ? 1 : a.localeCompare(b)));
  return gears.map((gear) => ({ gear, drills: workouts.filter((d) => drillGear(d)[0] === gear) }));
}
