import { describe, expect, it } from "vitest";
import { getDrill } from "../../content/drills";
import { IDEAL_RANGES } from "../measurements/idealRanges";
import { LiveViewEngine } from "./engine";
import { ctx } from "./testing/synthetic";
import type { LiveScript } from "./types";

function engineFor(id: string, tempo: "slow" | "medium" | "game", freeReps = false) {
  const script = getDrill(id)!.live!;
  const view = script.views[0]!.view;
  return new LiveViewEngine(script, 0, ctx({ view, targetDir: view === "side" ? 1 : null }), undefined, { tempo, freeReps });
}

const check = (e: LiveViewEngine, id: string) => e.checks.find((c) => c.id === id)!;

describe("checks at each coached tempo (#10)", () => {
  it("slow tempo keeps only the lower limit of a timing check that spans step calls", () => {
    // hips-lead-rotations: hips → shoulders (two body events, so the coach's pause can fall between them).
    const e = engineFor("hips-lead-rotations", "slow");
    const c = check(e, "hips-before-shoulders");
    const judged = e.checkAtTempo(c)!;
    expect(judged.pass.max).toBeUndefined();
    expect(judged.pass.min).toBe(IDEAL_RANGES["hips-before-shoulders"].target.min);
  });

  it("game speed uses the whole ideal range where a drill asks for it", () => {
    for (const [id, checkId, key] of [
      ["hips-lead-rotations", "hips-before-shoulders", "hips-before-shoulders"],
      ["closed-plant-step-throughs", "hips-after-plant", "plant-to-hips-fire"],
    ] as const) {
      const e = engineFor(id, "game");
      expect(e.checkAtTempo(check(e, checkId))!.pass).toEqual(IDEAL_RANGES[key].target);
      // Medium tempo keeps the drill's own (lower-limit) check.
      const m = engineFor(id, "medium");
      expect(m.checkAtTempo(check(m, checkId))!.pass.max).toBeUndefined();
    }
  });

  it("per-tempo limits keep the view's 'rough' leniency", () => {
    const base = getDrill("hips-lead-rotations")!.live!;
    const e = engineFor("hips-lead-rotations", "game");
    const c = { ...check(e, "hips-before-shoulders"), rough: true };
    const judged = e.checkAtTempo(c)!;
    expect(judged.rough).toBe(true);
    const own = base.checks.find((x) => x.id === "hips-before-shoulders")!.tempoPass!.game!;
    expect(judged.watch).toEqual({ min: own.pass.min! - own.warnMargin, max: own.pass.max! + own.warnMargin });
  });

  it("free reps judge every check as written", () => {
    const e = engineFor("hips-lead-rotations", "slow", true);
    const c = check(e, "hips-before-shoulders");
    expect(e.checkAtTempo(c)).toBe(c);
  });

  it("`tempos` limits where a check is judged; a timing check with no lower limit isn't judged at slow tempo", () => {
    const base = getDrill("hips-lead-rotations")!.live!;
    const only = { ...base.checks.find((c) => c.id === "hips-before-shoulders")!, id: "game-only", tempos: ["game" as const] };
    const upperOnly = { ...only, id: "upper-only", tempos: undefined, tempoPass: undefined, pass: { max: 120 }, idealRangeId: undefined };
    const script: LiveScript = { ...base, checks: [...base.checks, only, upperOnly] };
    const slow = new LiveViewEngine(script, 0, ctx({ view: "rear", targetDir: null }), undefined, { tempo: "slow" });
    expect(slow.checkAtTempo(check(slow, "game-only"))).toBeNull();
    expect(slow.checkAtTempo(check(slow, "upper-only"))).toBeNull();
    const game = new LiveViewEngine(script, 0, ctx({ view: "rear", targetDir: null }), undefined, { tempo: "game" });
    expect(game.checkAtTempo(check(game, "game-only"))).not.toBeNull();
    expect(game.checkAtTempo(check(game, "upper-only"))!.pass).toEqual({ max: 120 });
  });

  it("checks of non-sequence drills are untouched", () => {
    const e = engineFor("x-step-plant-then-hips", "slow");
    const c = check(e, "hips-after-plant");
    expect(e.checkAtTempo(c)).toBe(c);
  });
});
