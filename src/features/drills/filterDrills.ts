import type { Drill, SkillLevel, Topic } from "../../content/schema";
import type { ThrowStyle } from "../../core/pose/types";
import { MEASUREMENT_CATALOG } from "../../core/measurements/catalog";

export interface DrillFilters {
  query: string;
  skillLevel: SkillLevel | "";
  style: ThrowStyle | "";
  topic: Topic | "";
  measurementId: string;
}

export const EMPTY_FILTERS: DrillFilters = { query: "", skillLevel: "", style: "", topic: "", measurementId: "" };

function haystack(d: Drill): string {
  const labels = d.relatedMeasurementIds.map((id) => MEASUREMENT_CATALOG[id].label);
  return [d.name, d.objective, d.setup, ...d.steps, ...d.whatToObserve, ...d.topics, ...labels].join(" ").toLowerCase();
}

export function filterDrills(drills: Drill[], f: DrillFilters): Drill[] {
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean);
  return drills.filter((d) => {
    if (f.skillLevel && d.skillLevel !== f.skillLevel) return false;
    if (f.style && !d.styles.includes(f.style)) return false;
    if (f.topic && !d.topics.includes(f.topic)) return false;
    if (f.measurementId && !(d.relatedMeasurementIds as string[]).includes(f.measurementId)) return false;
    if (words.length) {
      const h = haystack(d);
      if (!words.every((w) => h.includes(w))) return false;
    }
    return true;
  });
}
