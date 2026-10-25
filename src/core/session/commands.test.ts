import { describe, expect, it } from "vitest";
import { makePose } from "../live/testing/synthetic";
import { GESTURE_PARAMS, HandRaiseGesture, parseCommand } from "./commands";

describe("parseCommand", () => {
  it.each([
    ["Next drill", "next"],
    ["okay next", "next"],
    ["skip this", "next"],
    ["I'm done", "next"],
    ["can you repeat that", "repeat"],
    ["say that again", "repeat"],
    ["pause", "pause"],
    ["stop", "pause"],
    ["hold on", "pause"],
    ["carry on", "resume"],
    ["I'm back", "resume"],
    ["finish", "finish"],
    ["end the session", "finish"],
    ["you missed my throw", "missed"],
    ["score that", "missed"],
  ])("%s → %s", (heard, kind) => {
    expect(parseCommand(heard)?.kind).toBe(kind);
  });

  it.each([
    ["one more", "again"],
    ["let's do it again", "again"],
    ["another round", "again"],
    ["again", "again"],
    ["say that again", "repeat"],
    ["again please", "repeat"],
    ["repeat", "repeat"],
    ["next one", "next"],
    ["wait a second", "pause"],
  ])("%s → %s", (heard, kind) => {
    expect(parseCommand(heard)?.kind).toBe(kind);
  });

  it("hears which drill to go to", () => {
    expect(parseCommand("drill two")).toEqual({ kind: "drill", index: 1 });
    expect(parseCommand("Drill 2")).toEqual({ kind: "drill", index: 1 });
    expect(parseCommand("let's start with the first one")).toEqual({ kind: "drill", index: 0 });
    expect(parseCommand("number three")).toEqual({ kind: "drill", index: 2 });
    expect(parseCommand("second drill")).toEqual({ kind: "drill", index: 1 });
    // "A second" is time, not a drill.
    expect(parseCommand("hold on a second, one more")?.kind).not.toBe("drill");
    expect(parseCommand("wait a second one sec")?.kind).toBe("pause");
  });

  it("hears hand and style corrections", () => {
    expect(parseCommand("no it's a forehand")).toEqual({ kind: "player", style: "forehand", handedness: undefined });
    expect(parseCommand("I'm left handed")).toEqual({ kind: "player", style: undefined, handedness: "left" });
    expect(parseCommand("Right-hand backhand")).toEqual({ kind: "player", style: "backhand", handedness: "right" });
    expect(parseCommand("lefty")).toEqual({ kind: "player", style: undefined, handedness: "left" });
  });

  it("ignores ordinary speech", () => {
    expect(parseCommand("that felt pretty good")).toBeNull();
    expect(parseCommand("turn left a bit")).toBeNull();
    expect(parseCommand("you're right")).toBeNull();
    expect(parseCommand("")).toBeNull();
  });
});

describe("HandRaiseGesture", () => {
  // STANDING: nose at y 0.2, body-height proxy ≈ 0.68; a raised hand at y 0.05 is ≈ 0.22 bh above the nose.
  const raised = () => makePose({ rightWrist: { x: 0.45, y: 0.05 } });
  const down = () => makePose();

  it("fires once after the hand is held up, and needs it lowered before firing again", () => {
    const g = new HandRaiseGesture(1);
    let fired = 0, t = 0;
    for (; t < 600; t += 33) if (g.step(down(), t)) fired++;
    for (const end = t + GESTURE_PARAMS.holdMs + 500; t < end; t += 33) if (g.step(raised(), t)) fired++;
    expect(fired).toBe(1);
    for (const end = t + 300; t < end; t += 33) if (g.step(down(), t)) fired++;
    for (const end = t + GESTURE_PARAMS.holdMs + 100; t < end; t += 33) if (g.step(raised(), t)) fired++;
    expect(fired).toBe(2);
  });

  it("ignores a quick wave above the head", () => {
    const g = new HandRaiseGesture(1);
    let fired = false;
    for (let t = 0; t < 2000; t += 33) if (g.step(t % 600 < 400 ? raised() : down(), t)) fired = true;
    expect(fired).toBe(false);
  });

  it("ignores a hand at head height", () => {
    const g = new HandRaiseGesture(1);
    let fired = false;
    for (let t = 0; t < 3000; t += 33) if (g.step(makePose({ rightWrist: { x: 0.45, y: 0.19 } }), t)) fired = true;
    expect(fired).toBe(false);
  });
});
