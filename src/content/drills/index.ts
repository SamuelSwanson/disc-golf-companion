// CONTRACT (owned by the coaching/drills agent). Minimal shape other modules may rely on:
// every drill has at least { id, name, objective }. The full `Drill` type is a superset.
import type { Drill } from "../schema";
import { BACKHAND_DRILLS } from "./backhand";
import { FOREHAND_DRILLS, GENERAL_DRILLS } from "./forehand-and-general";

export interface DrillSummary {
  id: string;
  name: string;
  objective: string;
}

export type { Drill } from "../schema";

export const ALL_DRILLS: Drill[] = [...BACKHAND_DRILLS, ...FOREHAND_DRILLS, ...GENERAL_DRILLS];

export function getDrill(id: string): Drill | undefined {
  return ALL_DRILLS.find((d) => d.id === id);
}
