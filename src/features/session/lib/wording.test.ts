import { describe, expect, it } from "vitest";
import type { SetupIssue } from "../../../core/live";
import { ALL_DRILLS } from "../../../content/drills";
import { planEligible } from "../../../core/plan";
import {
  briefLines,
  DAY_START,
  dayDoneLine,
  dayDrillLine,
  drillChoiceLine,
  goLine,
  LAST_TWO,
  SESSION_PLACEMENT_SAY,
  sessionSetupText,
  skipViewLine,
  spokenDrillName,
  throwCall,
  throwFeedback,
  viewSeenLine,
} from "./wording";

describe("throwFeedback", () => {
  const base = { index: 0, score: 62, note: null, previousNote: null, beforeScore: null };

  it("shows the score and one thing it saw", () => {
    expect(throwFeedback(base)).toBe("Throw one: 62.");
    expect(throwFeedback({ ...base, note: "Reach-back looked short" })).toBe("Throw one: 62. Reach-back looked short.");
  });

  it("shows 'again' instead of repeating the same note", () => {
    expect(throwFeedback({ ...base, index: 1, note: "Reach-back looked short", previousNote: "Reach-back looked short" })).toBe("Throw two: 62. Again: reach-back looked short.");
  });

  it("compares retest throws with the score before the drills", () => {
    expect(throwFeedback({ ...base, score: 70, beforeScore: 58 })).toBe("Throw one: 70, up from 58.");
    expect(throwFeedback({ ...base, score: 50, beforeScore: 58 })).toBe("Throw one: 50, down from 58.");
    expect(throwFeedback({ ...base, score: 58, beforeScore: 58 })).toBe("Throw one: 58, the same as before.");
  });
});

describe("the quiet coach's lines", () => {
  const words = (s: string) => s.trim().split(/\s+/).length;

  it("asks for a drill in a few words; the full offer is shown", () => {
    expect(drillChoiceLine(2)).toEqual({ say: "Drill one or two?", show: "Say drill one or drill two, or I'll start with drill one." });
    expect(drillChoiceLine(3).say).toBe("Drill one, two or three?");
  });

  it("setup corrections say what to do in a few words; the reason is shown", () => {
    const issues: SetupIssue[] = ["no-person", "too-close", "too-far", "head-cut", "hips-cut", "feet-cut", "shift-image-left", "shift-image-right", "part-hidden", "low-visibility", "target-mismatch"];
    for (const i of issues) {
      const t = sessionSetupText(i, "toward");
      expect(words(t.say), `${i}: ${t.say}`).toBeLessThanOrEqual(5);
      expect(t.show.length).toBeGreaterThan(0);
    }
  });

  it("the view, the throw call and the skip line are short when said", () => {
    expect(viewSeenLine("side")).toEqual({ say: "Side on.", show: "I can see you from the side." });
    expect(throwCall(1)).toBe("Throw two.");
    expect(skipViewLine("side", "rear")).toEqual({ say: "Skipping the back view.", show: "You still look side-on to the phone, so let's skip the throws from behind." });
    for (const v of ["auto", "side", "rear"] as const) expect(words(SESSION_PLACEMENT_SAY[v])).toBeLessThanOrEqual(8);
  });
});

describe("a plan day's lines (issue #57)", () => {
  const words = (s: string) => s.trim().split(/\s+/).length;

  it("every line said is five words or fewer, for every drill a plan can pick", () => {
    const names = ALL_DRILLS.filter((d) => planEligible(d, "backhand") || planEligible(d, "forehand")).map((d) => d.name);
    expect(names.length).toBeGreaterThan(10);
    for (const n of names) for (const i of [0, 1]) expect(words(dayDrillLine(i, 3, n).say), n).toBeLessThanOrEqual(5);
    for (let day = 1; day <= 13; day++) expect(words(dayDoneLine(day, true, 20).say)).toBeLessThanOrEqual(5);
    for (const t of [null, "slow", "medium", "game"] as const) expect(words(goLine(t).say)).toBeLessThanOrEqual(5);
    expect(words(DAY_START.say)).toBeLessThanOrEqual(5);
    expect(words(LAST_TWO)).toBeLessThanOrEqual(5);
  });

  it("says a drill's name short; the full name is shown", () => {
    expect(spokenDrillName("Backhand Shadow Swings (Tennis Style)")).toBe("Backhand Shadow Swings");
    expect(spokenDrillName("Fire the Hips to Pull Through (Live)")).toBe("Fire the Hips");
    expect(spokenDrillName("Short X-Step to the Pocket")).toBe("Short X-Step");
    expect(dayDrillLine(1, 3, "Pocket-Pause Throws")).toEqual({ say: "Next: Pocket-Pause Throws.", show: "Drill 2 of 3: Pocket-Pause Throws." });
    expect(dayDrillLine(0, 2, "Plant-and-Freeze").say).toBe("First: Plant-and-Freeze.");
  });

  it("the start, tempo and end lines", () => {
    expect(goLine("slow").say).toBe("Slow. Go.");
    expect(goLine("game").say).toBe("Game speed. Go.");
    expect(goLine(null).say).toBe("Go.");
    expect(dayDoneLine(4, true, 24)).toEqual({ say: "Day four done.", show: "Day 4 done: 24 reps." });
    expect(dayDoneLine(13, true, 24).say).toBe("Day thirteen done.");
    expect(dayDoneLine(4, false, 0).say).toBe("Done.");
  });

  it("the how-to is read out in full (the one long line), with the safety line when given", () => {
    expect(briefLines("Stand tall.", "Stop if it hurts.")).toEqual([
      { say: "Stand tall.", show: "Stand tall.", long: true },
      { say: "Stop if it hurts.", show: "Stop if it hurts.", long: true },
    ]);
    expect(briefLines("Stand tall.", null)).toHaveLength(1);
  });
});
