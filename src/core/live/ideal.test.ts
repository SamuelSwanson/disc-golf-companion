import { describe, expect, it } from "vitest";
import { classify, StatusSmoother } from "./classify";
import { resolveLiveCheck } from "./ideal";
import { validateLiveScript } from "./validate";
import { IDEAL_RANGES } from "../measurements/idealRanges";
import type { LiveCheckSpec, LiveScript } from "./types";

const ELBOW: LiveCheckSpec = {
  id: "elbow-ahead",
  label: "Elbow ahead",
  measures: "Shoulder line to upper arm angle in the pocket.",
  measure: { kind: "value", source: "shoulder-arm-angle", aggregate: "median" },
  pass: { min: 70 }, // deliberately different: the range must win
  warnMargin: 5,
  views: ["side"],
  cues: { belowMin: ["Elbow ahead of your chest"], pass: ["Good pocket."], fixed: "That's it.", cantSee: "Face the phone." },
  idealRangeId: "shoulder-arm-angle",
};

const FOOT: LiveCheckSpec = {
  id: "plant-foot",
  label: "Plant foot",
  measures: "Plant foot direction to the target line, from behind.",
  measure: { kind: "value", source: "plant-foot-direction", aggregate: "median" },
  pass: { min: 80, max: 135 },
  warnMargin: 8,
  views: ["rear"],
  cues: { belowMin: ["Close the foot a bit"], aboveMax: ["Open the foot a bit"], pass: ["Good foot."], fixed: "Better.", cantSee: "Show me your feet." },
  idealRangeId: "plant-foot-angle",
};

const status = (c: ReturnType<typeof resolveLiveCheck>, v: number) => classify(v, c.pass, c.warnMargin, c).status;

describe("live thresholds from IDEAL_RANGES", () => {
  it("green = target, amber = watch, red = outside (a view the range marks 'best')", () => {
    const c = resolveLiveCheck(FOOT, "backhand", "rear");
    const r = IDEAL_RANGES["plant-foot-angle"];
    expect(c.pass).toEqual(r.target);
    expect(c.idealKey).toBe("plant-foot-angle");
    expect(status(c, 90)).toBe("pass");
    expect(status(c, 75)).toBe("warn");
    expect(status(c, 125)).toBe("warn");
    expect(status(c, 60)).toBe("fail");
    expect(status(c, 140)).toBe("fail");
    expect(classify(60, c.pass, c.warnMargin, c).direction).toBe("below");
    expect(classify(140, c.pass, c.warnMargin, c).direction).toBe("above");
  });

  it("a view the range marks 'rough' never shows red", () => {
    const c = resolveLiveCheck(ELBOW, "backhand", "side");
    expect(c.rough).toBe(true);
    expect(status(c, 95)).toBe("pass");
    expect(status(c, 85)).toBe("warn");
    expect(status(c, 50)).toBe("warn");
  });

  it("falls back to the check's own numbers for a style the range doesn't cover", () => {
    const c = resolveLiveCheck(ELBOW, "forehand", "side");
    expect(c.pass).toEqual({ min: 70 });
    expect(c.idealKey).toBeUndefined();
    expect(status(c, 60)).toBe("fail");
  });

  it("the live smoother uses the range's bands too", () => {
    const c = resolveLiveCheck(FOOT, "backhand", "rear");
    const sm = new StatusSmoother(c, 300, 0);
    let s = sm.update(125, 0);
    for (let t = 33; t <= 400; t += 33) s = sm.update(125, t);
    expect(s.status).toBe("warn");
  });

  it("the validator rejects unknown ranges, unit mismatches, views the range can't judge and missing cues", () => {
    const base: LiveScript = {
      repType: "slow-rep",
      intro: "Test",
      safety: "Test",
      limits: "Test",
      views: [{ view: "rear", repTarget: 5, placement: "Behind you", instructions: "Go", needsTarget: false, rep: { signal: "knee-angle", armAbove: 160, activeMax: 140, exitMargin: 10, minActiveMs: 200 } }],
      checks: [FOOT],
    };
    expect(validateLiveScript(base)).toEqual([]);
    const withCheck = (c: Partial<LiveCheckSpec>) => validateLiveScript({ ...base, checks: [{ ...FOOT, ...c }] });
    expect(withCheck({ idealRangeId: "no-such-range" }).join(" ")).toMatch(/unknown ideal range/);
    expect(withCheck({ idealRangeId: "stride-length" }).join(" ")).toMatch(/is in bodyHeights, but the check measures deg/);
    expect(withCheck({ idealRangeId: "plant-knee-at-plant" }).join(" ")).toMatch(/can't be judged from the rear view/);
    expect(withCheck({ cues: { ...FOOT.cues, aboveMax: undefined }, pass: { min: 80 } }).join(" ")).toMatch(/needs aboveMax cues/);
  });
});

describe("style-specific ranges (#hips → shoulders split)", () => {
  const check: LiveCheckSpec = {
    id: "hips-before-shoulders",
    label: "Hips start before shoulders",
    measures: "Gap from hips to shoulders.",
    measure: { kind: "gap", from: "hip-turn-start", to: "shoulder-turn-start" },
    pass: { min: 20, max: 100 },
    warnMargin: 20,
    views: ["rear"],
    cues: { belowMin: ["Hips first"], aboveMax: ["Shoulders follow"], pass: ["Good"], fixed: "Better", cantSee: "Can't see" },
    idealRangeId: "hips-before-shoulders",
  };
  it("uses the backhand range for backhand and the forehand sibling for forehand", () => {
    expect(resolveLiveCheck(check, "backhand", "rear").pass).toEqual(IDEAL_RANGES["hips-before-shoulders"].target);
    const fh = resolveLiveCheck(check, "forehand", "rear");
    expect(fh.idealKey).toBe("hips-before-shoulders-forehand");
    expect(fh.pass).toEqual(IDEAL_RANGES["hips-before-shoulders-forehand"].target);
  });
  it("the backhand gap is a little longer than the forehand one", () => {
    const bh = IDEAL_RANGES["hips-before-shoulders"].target, fh = IDEAL_RANGES["hips-before-shoulders-forehand"].target;
    expect(bh.max!).toBeGreaterThan(fh.max!);
    expect(IDEAL_RANGES["hips-before-shoulders"].watch.min).toBe(IDEAL_RANGES["hips-before-shoulders-forehand"].watch.min);
  });
});
