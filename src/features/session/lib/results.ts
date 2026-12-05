/**
 * Pure results logic of a Guided Session: set scores, before → after, and the closing summary.
 * No camera, voice or state here, so each piece is tested on its own (results.test.ts).
 */
import { combineFindings, compareItems, compareSets, setScore, type SetScore } from "../../../core/session";
import type { SessionResults, SetPart, TestThrow } from "./types";
import { scoreWithViews, VIEW_FROM, type SessionView } from "./wording";

/** Each throw's score with the view it was filmed from, for the set scores. */
export function viewThrows(ts: readonly TestThrow[]) {
  return ts.map((t) => ({ view: t.view, score: t.measured.score }));
}

/** A set's scores (combined and per view) and what to work on, from the throws of both views. */
export function setPart(throws: readonly TestThrow[], score: SetScore = setScore(viewThrows(throws))): SetPart {
  const scoredThrows = throws.filter((t) => t.measured.score.score !== null);
  return {
    score: score.overall,
    views: score.views,
    focus: combineFindings(
      scoredThrows.map((t) => t.measured.coaching),
      2,
      scoredThrows.map((t) => t.view),
    ),
  };
}

/** Combined and per-view scores, before → after (like-for-like: see compareSets). */
export function buildResults(before: readonly TestThrow[], after: readonly TestThrow[]): SessionResults {
  if (!after.length) return { before: setPart(before), after: null, change: null, viewChanges: {}, items: [] };
  const cmp = compareSets(viewThrows(before), viewThrows(after));
  const scoredItems = (ts: readonly TestThrow[]) => ts.filter((t) => t.measured.score.score !== null).map((t) => t.measured.score.items);
  return {
    before: setPart(before, cmp.before),
    after: setPart(after, cmp.after),
    change: cmp.overall,
    viewChanges: cmp.views,
    items: compareItems(scoredItems(before), scoredItems(after)),
  };
}

/** The retest repeats the views the first set scored (like-for-like), starting with the one the person stands in. */
export function retestLegs(beforeLegs: readonly SessionView[], before: readonly TestThrow[], standing: SessionView | string): SessionView[] {
  const scored = beforeLegs.filter((v) => before.some((t) => t.view === v && t.measured.score.score !== null));
  const views = scored.length ? scored : beforeLegs;
  return [...views].sort((a, b) => Number(b === standing) - Number(a === standing));
}

/** The closing line: what is said, and the fuller text shown. */
export function completionLines(results: SessionResults): { said: string; shown: string } {
  const lines: string[] = [];
  const after = results.after;
  const b = results.before.score.score, a = after?.score.score ?? null;
  const c = after && a !== null && b !== null ? results.change : null;
  const said = `${c?.clear ? `${c.delta > 0 ? "Up" : "Down"} ${Math.abs(c.delta)}.` : "Done."} Check your phone.`;
  if (after && a !== null && b !== null) {
    lines.push(`Complete. Before, ${b}. After, ${a}.`);
    if (!c) lines.push("Those were filmed from different sides, so I can't compare them.");
    else if (c.clear) lines.push(c.delta > 0 ? `That's up ${c.delta} points. Nice work.` : `That's down ${-c.delta} points. New movements often get worse before they get better.`);
    else lines.push("That's within the normal throw-to-throw wobble, so keep at it.");
    // Each view, when both were compared: "From the side, 55 to 60. From behind, 61 to 68."
    const per = (["side", "rear"] as const).flatMap((v) => {
      const vb = results.before.views[v]?.score, va = after.views[v]?.score;
      return results.viewChanges[v] && vb != null && va != null ? [`${VIEW_FROM[v].charAt(0).toUpperCase()}${VIEW_FROM[v].slice(1)}, ${vb} to ${va}.`] : [];
    });
    if (per.length > 1) lines.push(per.join(" "));
    const best = results.items.find((x) => x.delta >= 0.25);
    if (best) lines.push(`Biggest improvement: ${best.label}.`);
  } else if (b !== null) {
    lines.push(`Your score is ${scoreWithViews(b, results.before.views)}.`);
    if (results.before.focus[0]) lines.push(`The main thing to work on: ${results.before.focus[0].title}.`);
  } else {
    lines.push("I couldn't score any throws this time. Check the setup tips on the screen and try again.");
  }
  lines.push("The details are on the screen.");
  return { said, shown: lines.join(" ") };
}
