import { describe, expect, it } from "vitest";
import { sessionStyle } from "./sessionStyle";

describe("sessionStyle", () => {
  it("uses the drill's style when it has only one", () => {
    expect(sessionStyle(["forehand"], "backhand")).toBe("forehand");
    expect(sessionStyle(["backhand"], "forehand")).toBe("backhand");
  });
  it("uses the player's default when the drill covers both", () => {
    expect(sessionStyle(["backhand", "forehand"], "forehand")).toBe("forehand");
  });
});
