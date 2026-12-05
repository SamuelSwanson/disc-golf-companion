import { describe, expect, it } from "vitest";
import { aimCell, initialNetState, netStep, summaryOf, type NetEvent, type NetState } from "./netFlow";

const run = (s: NetState, events: NetEvent[], random = () => 0) => events.reduce((acc, e) => netStep(acc.state, e, random), { state: s, say: null as string | null });
const tap = (x: number, y: number): NetEvent => ({ kind: "tap", point: { x, y }, aspect: 1 });

/** Corners of a 0.2-high square at the middle of a square picture. */
const SET_TARGET = [tap(0.4, 0.4), tap(0.6, 0.6)];

describe("single target", () => {
  it("waits for two corner taps, then asks for a throw", () => {
    const one = run(initialNetState(), [SET_TARGET[0]!]);
    expect(one.state.zone).toBeNull();
    expect(one.state.corners).toHaveLength(1);
    const two = run(initialNetState(), SET_TARGET);
    expect(two.state.zone).not.toBeNull();
    expect(two.say).toBe("Throw.");
  });

  it("starts the taps again when they are too close to be a target", () => {
    const r = run(initialNetState(), [tap(0.5, 0.5), tap(0.5, 0.505)]);
    expect(r.state.zone).toBeNull();
    expect(r.state.corners).toHaveLength(0);
    expect(r.say).toBe("Tap two opposite corners.");
  });

  it("says Hit for a tap in the square and the miss in inches otherwise", () => {
    const set = run(initialNetState(), SET_TARGET);
    expect(netStep(set.state, tap(0.5, 0.5)).say).toBe("Hit.");
    // 0.1 picture-heights = half a foot to the left of centre, and just outside the half-foot square edge.
    expect(netStep(set.state, tap(0.36, 0.5)).say).toBe("Miss. 8 in left.");
  });

  it("keeps the throws and a summary, and undo removes the last", () => {
    let r = run(initialNetState(), SET_TARGET);
    r = run(r.state, [tap(0.5, 0.5), tap(0.36, 0.5)]);
    expect(summaryOf(r.state)).toMatchObject({ throws: 2, hits: 1 });
    r = run(r.state, [{ kind: "undo" }]);
    expect(summaryOf(r.state).throws).toBe(1);
  });

  it("retarget clears the zone and throws", () => {
    const r = run(initialNetState(), [...SET_TARGET, tap(0.5, 0.5), { kind: "retarget" }]);
    expect(r.state.zone).toBeNull();
    expect(r.state.throws).toHaveLength(0);
  });
});

describe("game", () => {
  const SET_GAME = [tap(0.35, 0.35), tap(0.65, 0.65)];
  it("calls a cell once the zone is set, and scores each throw against it", () => {
    const r = run(initialNetState("game"), SET_GAME);
    expect(r.state.game?.call).not.toBeNull();
    expect(r.say).toMatch(/^[A-Z][a-z ]+\.$/);
    const cell = aimCell(r.state)!;
    // Tap the called cell's middle: a hit.
    const c = { x: 0.5 + (cell.col - 1) * 0.1, y: 0.5 + (cell.row - 1) * 0.1 };
    const next = netStep(r.state, { kind: "tap", point: c, aspect: 1 });
    expect(next.state.game?.hits).toBe(1);
    expect(next.say).toMatch(/^Hit\. /);
  });

  it("ends after the rounds and says the score", () => {
    let r = run(initialNetState("game"), SET_GAME);
    for (let i = 0; i < 10; i++) r = netStep(r.state, tap(0.5, 0.5));
    expect(r.state.game?.played).toBe(10);
    expect(r.say).toMatch(/^Done\. \d+ of 10\.$/);
    // Further taps change nothing.
    expect(netStep(r.state, tap(0.5, 0.5)).state.throws).toHaveLength(10);
  });

  it("play again keeps the zone and starts a fresh game", () => {
    let r = run(initialNetState("game"), SET_GAME);
    for (let i = 0; i < 10; i++) r = netStep(r.state, tap(0.5, 0.5));
    r = netStep(r.state, { kind: "again" });
    expect(r.state.zone).not.toBeNull();
    expect(r.state.game?.played).toBe(0);
    expect(r.state.throws).toHaveLength(0);
  });
});

describe("mode", () => {
  it("switching mode starts over", () => {
    const r = run(initialNetState(), [...SET_TARGET, { kind: "mode", mode: "game" }]);
    expect(r.state.mode).toBe("game");
    expect(r.state.zone).toBeNull();
  });
});

describe("timing", () => {
  it("keeps when each hit was marked, to pair it with the disc's own numbers", () => {
    const set = run(initialNetState(), SET_TARGET);
    const next = netStep(set.state, { kind: "tap", point: { x: 0.5, y: 0.5 }, aspect: 1, atMs: 1234 });
    expect(next.state.throws[0]?.atMs).toBe(1234);
  });
});
