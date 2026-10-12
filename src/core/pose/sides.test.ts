import { getThrowSides } from "./sides";

describe("getThrowSides", () => {
  it.each([
    ["backhand", "right", "right", "right"],
    ["backhand", "left", "left", "left"],
    ["forehand", "right", "right", "left"],
    ["forehand", "left", "left", "right"],
  ] as const)("%s %s-handed → arm %s, plant %s", (style, hand, arm, plant) => {
    expect(getThrowSides(style, hand)).toEqual({ throwingArm: arm, plantFoot: plant });
  });
});
