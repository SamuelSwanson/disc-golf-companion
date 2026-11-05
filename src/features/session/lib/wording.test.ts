import { describe, expect, it } from "vitest";
import type { SetupIssue } from "../../../core/live";
import { drillChoiceLine, SESSION_PLACEMENT_SAY, sessionSetupText, skipViewLine, throwCall, throwFeedback, viewSeenLine } from "./wording";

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
