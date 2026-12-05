/**
 * The plan the coach announces after the test throws: which drills, and what is said and shown.
 * Pure (the drill lookup is passed in), so it is tested without a camera or a voice.
 */
import type { LiveView } from "../../../core/live";
import { pickDrillView, planDrills } from "../../../core/session";
import type { Drill } from "../../../content/schema";
import type { PlannedDrill, SetPart } from "./types";
import { drillChoiceLine, line, scoreWithViews, shown, throwWord, type Spoken } from "./wording";
import { TEST_THROWS } from "./timing";

/** The drills for the focus, each with the view it will be done from (the one that needs no turn, if it has it). */
export function plannedDrills(before: SetPart, style: Parameters<typeof planDrills>[1], standing: LiveView, getDrill: (id: string) => Drill | undefined): PlannedDrill[] {
  return planDrills(before.focus, style, getDrill).map((id) => {
    const d = getDrill(id)!;
    const viewIndex = pickDrillView(d.live!, standing);
    const v = d.live!.views[viewIndex]!;
    return { id, name: d.name.replace(/\s*\(Live\)$/, ""), viewIndex, view: v.view, repTarget: v.repTarget, reps: 0, status: "todo" };
  });
}

export interface PlanLinesInput {
  before: SetPart;
  drills: readonly PlannedDrill[];
  /** How many views the retest will repeat. */
  retestViews: number;
  /** Raise-a-hand and "say next" are on. */
  gesture: boolean;
  voiceCommands: boolean;
}

/**
 * Said: "Test done." (and the drill pick). The score, the focus and the plan are shown, not said.
 * With spoken commands on and 2+ drills, the last line asks which to start with.
 */
export function planLines(i: PlanLinesInput): Spoken[] {
  const { before, drills } = i;
  const lines: Spoken[] = [];
  if (before.score.score === null) lines.push(line("Test done.", "I couldn't score those throws, so let's go straight to some drills."));
  else lines.push(line("Test done.", `Your score is ${scoreWithViews(before.score.score, before.views)}.`));
  if (before.focus[0]) lines.push(shown(`The main thing to work on: ${before.focus[0].title}.`));
  lines.push(shown(`Here's the plan: ${drills.map((d, n) => `drill ${throwWord(n)}, ${d.name}`).join(". ")}. Then ${TEST_THROWS * i.retestViews} more throws to see what changed.`));
  const ways = [i.gesture && "raise a hand above your head and hold it", i.voiceCommands && "say next"].filter(Boolean);
  if (ways.length) lines.push(shown(`To move on early, ${ways.join(", or ")}.`));
  if (i.voiceCommands && drills.length >= 2) lines.push(drillChoiceLine(drills.length));
  return lines;
}
