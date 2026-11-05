// CONTRACT (owned by the coaching/drills agent). Minimal shape other modules may rely on:
// every drill has at least { id, name, objective }. The full `Drill` type is a superset.
import type { Drill } from "../schema";
import { BACKHAND_DRILLS } from "./backhand";
import { FOREHAND_DRILLS, GENERAL_DRILLS } from "./forehand-and-general";
import { LIVE_DRILLS } from "./live";
import { BACKHAND_TENNIS_DRILLS, FOREHAND_PITCHING_DRILLS, WORKOUT_DRILLS } from "./crosstrain";
import { LIVE_SCRIPTS_FOOTWORK } from "./live-scripts-footwork";
import { LIVE_SCRIPTS_ARM } from "./live-scripts-arm";
import { LIVE_SCRIPTS_FOREHAND } from "./live-scripts-forehand";
import { EASY_FIX_DRILLS } from "./easy-fixes";

export interface DrillSummary {
  id: string;
  name: string;
  objective: string;
}

export type { Drill } from "../schema";

/** Live scripts written separately (one file per drill group), attached by drill id. */
export const LIVE_SCRIPTS: Record<string, NonNullable<Drill["live"]>> = { ...LIVE_SCRIPTS_FOOTWORK, ...LIVE_SCRIPTS_ARM, ...LIVE_SCRIPTS_FOREHAND };

export const ALL_DRILLS: Drill[] = [
  ...BACKHAND_DRILLS,
  ...FOREHAND_DRILLS,
  ...GENERAL_DRILLS,
  ...LIVE_DRILLS,
  ...FOREHAND_PITCHING_DRILLS,
  ...BACKHAND_TENNIS_DRILLS,
  ...WORKOUT_DRILLS,
  ...EASY_FIX_DRILLS,
].map((d) =>
  !d.live && LIVE_SCRIPTS[d.id] ? { ...d, live: LIVE_SCRIPTS[d.id] } : d,
);

export function getDrill(id: string): Drill | undefined {
  return ALL_DRILLS.find((d) => d.id === id);
}
