import { describe, expect, it } from "vitest";
import { throwFeedback } from "./wording";

describe("throwFeedback", () => {
  const base = { index: 0, score: 62, note: null, previousNote: null, beforeScore: null };

  it("says the score and one thing it saw", () => {
    expect(throwFeedback(base)).toBe("Throw one: 62.");
    expect(throwFeedback({ ...base, note: "Reach-back looked short" })).toBe("Throw one: 62. Reach-back looked short.");
  });

  it("says 'again' instead of repeating the same note", () => {
    expect(throwFeedback({ ...base, index: 1, note: "Reach-back looked short", previousNote: "Reach-back looked short" })).toBe("Throw two: 62. Again: reach-back looked short.");
  });

  it("compares retest throws with the score before the drills", () => {
    expect(throwFeedback({ ...base, score: 70, beforeScore: 58 })).toBe("Throw one: 70, up from 58.");
    expect(throwFeedback({ ...base, score: 50, beforeScore: 58 })).toBe("Throw one: 50, down from 58.");
    expect(throwFeedback({ ...base, score: 58, beforeScore: 58 })).toBe("Throw one: 58, the same as before.");
  });
});
