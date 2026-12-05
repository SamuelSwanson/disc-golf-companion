import { describe, expect, it } from "vitest";
import { setupMayEnd, stanceMismatch, type SetupEndInput } from "./stance";
import { VIEW_SETTLE_MS } from "./timing";

describe("stanceMismatch", () => {
  it("is false when there is no steady stance or it matches", () => {
    expect(stanceMismatch(null, "side", false)).toBe(false);
    expect(stanceMismatch("side", "side", false)).toBe(false);
  });
  it("is true when the stance is another view", () => {
    expect(stanceMismatch("rear", "side", false)).toBe(true);
    expect(stanceMismatch("front", "side", false)).toBe(true);
  });
  it("with the view left to the coach, only facing the phone counts", () => {
    expect(stanceMismatch("rear", "side", true)).toBe(false);
    expect(stanceMismatch("front", "side", true)).toBe(true);
  });
});

describe("setupMayEnd", () => {
  const base: SetupEndInput = { now: 10_000, readyAt: 0, holdUntil: 0, coachBusy: false, mismatch: false, turnAsked: false, autoView: false, viewSettled: false };
  it("ends when nothing holds it", () => expect(setupMayEnd(base)).toBe(true));
  it("waits while the coach is busy or a turn is awaited", () => {
    expect(setupMayEnd({ ...base, coachBusy: true })).toBe(false);
    expect(setupMayEnd({ ...base, holdUntil: 20_000 })).toBe(false);
    expect(setupMayEnd({ ...base, holdUntil: 9_000 })).toBe(true);
  });
  it("waits for the coach to ask for a turn that is needed", () => {
    expect(setupMayEnd({ ...base, mismatch: true, turnAsked: false })).toBe(false);
    expect(setupMayEnd({ ...base, mismatch: true, turnAsked: true })).toBe(true);
  });
  it("with the view left to the coach, waits for the stance to show it, then carries on", () => {
    const auto = { ...base, autoView: true, readyAt: 9_000 };
    expect(setupMayEnd(auto)).toBe(false);
    expect(setupMayEnd({ ...auto, viewSettled: true })).toBe(true);
    expect(setupMayEnd({ ...auto, now: 9_000 + VIEW_SETTLE_MS })).toBe(true);
  });
});
