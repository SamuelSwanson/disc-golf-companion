/**
 * Drives a whole Guided Session through the controller with hand-made poses: no camera, no pose
 * model, no speech engine (jsdom has none, so the voice "speaks" on timers). The buffered frames
 * and their pose run are faked; measuring and scoring are real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeSyntheticThrow } from "../../../core/events/testing/syntheticThrow";
import { makePose } from "../../../core/live/testing/synthetic";
import { makeStance } from "../../../core/session/testing/syntheticStance";
import type { Landmark } from "../../../core/pose/types";
import { db } from "../../../data/db";
import { resetDb } from "../../../data/testing/fixtures";
import { GuidedSessionController, TEST_THROWS, type SessionSnapshot } from "./controller";

const synthetic = makeSyntheticThrow({ fps: 60, style: "backhand", handedness: "right", targetDirection: "image-right" });

vi.mock("./analyseThrow", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./analyseThrow")>();
  return { ...actual, poseThrow: vi.fn(async () => ({ frames: synthetic.frames, fps: synthetic.fps, detectionRate: 1 })) };
});

interface Internals {
  analyser: unknown;
  ring: unknown;
  beginThrowSetup(): void;
  onPose(l: Landmark[] | null, t: number): void;
  onHeard(text: string): void;
}

let clock = 0;
const FRAME = 33;

function setupController() {
  const c = new GuidedSessionController();
  const x = c as unknown as Internals;
  x.analyser = { init: async () => ({ backend: "worker", delegate: "GPU" }), detect: async () => null, close: () => undefined };
  x.ring = {
    take: () => Array.from({ length: 12 }, (_, i) => ({ bitmap: { close: () => undefined }, t: i, mediaTimeS: i / 60 })),
    clear: () => undefined,
    start: () => undefined,
    stop: () => undefined,
    dispose: () => undefined,
  };
  c.activate();
  return { c, x };
}

/**
 * Feeds standing poses (and lets speech timers run) until `done` or the time runs out. The default
 * pose faces the phone, square-on.
 */
async function stand(c: GuidedSessionController, x: Internals, done: (s: SessionSnapshot) => boolean, maxMs = 60000, pose: () => Landmark[] = () => makePose()) {
  for (let ms = 0; ms < maxMs && !done(c.getSnapshot()); ms += FRAME) {
    x.onPose(pose(), (clock += FRAME));
    await vi.advanceTimersByTimeAsync(FRAME);
  }
}

/** A fast right-wrist sweep, then standing still while the throw is "measured". */
async function throwOnce(c: GuidedSessionController, x: Internals) {
  for (let k = 0; k < 6; k++) {
    x.onPose(makePose({ rightWrist: { x: 0.1 + 0.08 * k, y: 0.45 } }), (clock += FRAME));
    await vi.advanceTimersByTimeAsync(FRAME);
  }
  await stand(c, x, (s) => s.stage === "analysing", 2000);
  expect(c.getSnapshot().stage).toBe("analysing");
  // The clip wait and the (fake) pose run.
  await stand(c, x, (s) => s.stage !== "analysing", 10000);
}

beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  clock = 1000;
  // One clock for poses, timers and the controller's performance.now().
  vi.spyOn(performance, "now").mockImplementation(() => clock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("GuidedSessionController", () => {
  it("runs test throws → plan → drills → retest → before/after", async () => {
    const { c, x } = setupController();
    x.beginThrowSetup();
    expect(c.getSnapshot().stage).toBe("setup");

    await stand(c, x, (s) => s.stage === "throwing");
    expect(c.getSnapshot().stage).toBe("throwing");

    for (let i = 0; i < TEST_THROWS; i++) {
      await throwOnce(c, x);
      if (i < TEST_THROWS - 1) await stand(c, x, (s) => s.stage === "throwing", 20000);
    }
    const afterBefore = c.getSnapshot();
    expect(afterBefore.before).toHaveLength(TEST_THROWS);
    expect(afterBefore.before.every((t) => t.measured.score.score !== null)).toBe(true);
    // Hand and style were worked out from the throws (the synthetic thrower is a right-hand backhand).
    expect(afterBefore.guess).toMatchObject({ handedness: "right", style: "backhand", confidence: "high" });

    // The plan is spoken, then drill one's setup starts.
    await stand(c, x, (s) => s.stage === "setup" && s.drillIndex === 0);
    const planned = c.getSnapshot().plan!;
    expect(planned.drills.length).toBeGreaterThan(0);
    expect(planned.drills[0]!.status).toBe("now");

    // Move through every drill: the raise-hand gesture for the first, the spoken "next" or the
    // button for the rest.
    for (let i = 0; i < planned.drills.length; i++) {
      await stand(c, x, (s) => s.drillIndex === i && s.plan!.drills[i]!.status === "now", 30000);
      if (i === 0) {
        // Set up, briefed, and coaching reps.
        await stand(c, x, (s) => s.stage === "drill" && s.drillHud !== null, 60000);
        expect(c.getSnapshot().drillHud).toMatchObject({ count: 0, target: planned.drills[0]!.repTarget });
        for (let ms = 0; ms < 1500 && c.getSnapshot().plan!.drills[0]!.status === "now"; ms += FRAME) {
          x.onPose(makePose({ rightWrist: { x: 0.45, y: 0.05 } }), (clock += FRAME));
          await vi.advanceTimersByTimeAsync(FRAME);
        }
      } else if (i === 1) {
        c.setControl({ voiceCommands: true });
        x.onHeard("next drill please");
      } else {
        c.nextDrill();
      }
      expect(c.getSnapshot().plan!.drills[i]!.status).toBe("skipped");
    }

    // Retest.
    await stand(c, x, (s) => s.set === "after" && s.stage === "throwing");
    expect(c.getSnapshot().stage).toBe("throwing");
    for (let i = 0; i < TEST_THROWS; i++) {
      await throwOnce(c, x);
      if (i < TEST_THROWS - 1) await stand(c, x, (s) => s.stage === "throwing", 20000);
    }
    await stand(c, x, (s) => s.stage === "results", 30000);
    const done = c.getSnapshot();
    expect(done.stage).toBe("results");
    expect(done.after).toHaveLength(TEST_THROWS);
    expect(done.results!.after).not.toBeNull();
    // Same throw before and after: no change.
    expect(done.results!.change).toEqual({ delta: 0, clear: false });
    expect(done.results!.items.length).toBeGreaterThan(0);
    // Saved to the history (summary only).
    vi.useRealTimers();
    await vi.waitFor(() => expect(c.getSnapshot().saved).toBe("saved"));
    const saved = await db.guidedSessions.toArray();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ style: "backhand", handedness: "right", change: { delta: 0, clear: false } });
    expect(saved[0]!.after!.throwScores).toHaveLength(TEST_THROWS);
    c.dispose();
  }, 60000);

  it("lets the person pick a drill by voice, go again, then carry on with the rest", async () => {
    const { c, x } = setupController();
    c.setControl({ voiceCommands: true });
    x.beginThrowSetup();
    await stand(c, x, (s) => s.stage === "throwing");
    for (let i = 0; i < TEST_THROWS; i++) {
      await throwOnce(c, x);
      if (i < TEST_THROWS - 1) await stand(c, x, (s) => s.stage === "throwing", 20000);
    }
    // The plan is spoken, ending with the offer to pick; the coach then waits.
    await stand(c, x, (s) => s.choosingDrill, 60000);
    const drills = c.getSnapshot().plan!.drills;
    expect(drills.length).toBeGreaterThanOrEqual(2);
    // Heard straight after "…say drill one or drill two…": could be the coach's own voice, ignored.
    x.onHeard("drill two");
    expect(c.getSnapshot().choosingDrill).toBe(true);
    // A real answer arrives a couple of seconds later.
    await stand(c, x, () => false, 2000);
    x.onHeard("drill two");
    expect(c.getSnapshot().choosingDrill).toBe(false);
    expect(c.getSnapshot().drillIndex).toBe(1);
    expect(c.getSnapshot().plan!.drills[1]!.status).toBe("now");

    await stand(c, x, () => false, 3000);
    x.onHeard("one more");
    expect(c.getSnapshot().drillIndex).toBe(1);
    expect(c.getSnapshot().plan!.drills[1]!.status).toBe("now");
    // The confirmation is spoken first, not cut off by the setup lines.
    expect(c.getSnapshot().caption).toBe("One more round.");

    await stand(c, x, () => false, 3000);
    x.onHeard("next drill");
    // Drill two had no reps, so it's skipped; drill one (still to do) comes next.
    await stand(c, x, (s) => s.drillIndex === 0 && s.plan!.drills[0]!.status === "now", 20000);
    expect(c.getSnapshot().plan!.drills[1]!.status).toBe("skipped");
    c.dispose();
  }, 60000);

  it("pausing while the coach waits for a drill pick stops the countdown", async () => {
    const { c, x } = setupController();
    c.setControl({ voiceCommands: true });
    x.beginThrowSetup();
    await stand(c, x, (s) => s.stage === "throwing");
    for (let i = 0; i < TEST_THROWS; i++) {
      await throwOnce(c, x);
      if (i < TEST_THROWS - 1) await stand(c, x, (s) => s.stage === "throwing", 20000);
    }
    await stand(c, x, (s) => s.choosingDrill, 60000);
    c.pause();
    await stand(c, x, () => false, 10000);
    expect(c.getSnapshot().drillIndex).toBe(-1);
    // The drill buttons do nothing while paused either.
    c.goToDrill(1);
    expect(c.getSnapshot().drillIndex).toBe(-1);
    c.resume();
    expect(c.getSnapshot().caption).toMatch(/Say drill one or drill two/);
    await stand(c, x, (s) => s.drillIndex === 0, 30000);
    expect(c.getSnapshot().drillIndex).toBe(0);
    c.dispose();
  }, 60000);

  it("starts drill one by itself when no drill is picked", async () => {
    const { c, x } = setupController();
    c.setControl({ voiceCommands: true });
    x.beginThrowSetup();
    await stand(c, x, (s) => s.stage === "throwing");
    for (let i = 0; i < TEST_THROWS; i++) {
      await throwOnce(c, x);
      if (i < TEST_THROWS - 1) await stand(c, x, (s) => s.stage === "throwing", 20000);
    }
    await stand(c, x, (s) => s.drillIndex === 0 && s.plan!.drills[0]!.status === "now", 60000);
    expect(c.getSnapshot().drillIndex).toBe(0);
    c.dispose();
  }, 60000);

  it("re-measures the throws when the person corrects hand or style", async () => {
    const { c, x } = setupController();
    x.beginThrowSetup();
    await stand(c, x, (s) => s.stage === "throwing");
    await throwOnce(c, x);
    const first = c.getSnapshot().before[0]!;
    expect(first.measured.setup.style).toBe("backhand");
    c.setPlayer("forehand", "right");
    const again = c.getSnapshot().before[0]!;
    expect(again.measured.setup.style).toBe("forehand");
    expect(again.posed).toBe(first.posed);
    expect(c.getSnapshot().playerSource).toBe("user");
    c.dispose();
  }, 30000);

  it("pauses and carries on by voice, and ignores its own voice", async () => {
    const { c, x } = setupController();
    x.beginThrowSetup();
    await stand(c, x, (s) => s.stage === "throwing");
    x.onHeard("stop");
    expect(c.getSnapshot().paused).toBe("user");
    // The coach's own "Paused. Say carry on…" heard back through the speaker must not resume it.
    x.onHeard("say carry on or tap resume");
    expect(c.getSnapshot().paused).toBe("user");
    x.onHeard("okay carry on");
    expect(c.getSnapshot().paused).toBeNull();
    expect(c.getSnapshot().control.heard).toBe("okay carry on");

    // The exact words the coach suggested still work once the coach has finished speaking.
    await stand(c, x, () => false, 10000);
    x.onHeard("pause");
    expect(c.getSnapshot().paused).toBe("user");
    await stand(c, x, () => false, 10000);
    x.onHeard("carry on");
    expect(c.getSnapshot().paused).toBeNull();
    c.dispose();
  }, 30000);

  it("ignores several coach lines heard back as one phrase", async () => {
    const { c, x } = setupController();
    x.beginThrowSetup();
    await stand(c, x, (s) => s.stage === "throwing");
    await stand(c, x, () => false, 3000);
    // "You're set." + "Make 3 throws… whenever you're ready." joined, as recognition may do.
    x.onHeard("you're set make 3 throws at your normal speed");
    expect(c.getSnapshot().control.heard).toBeNull();
    c.dispose();
  }, 30000);

  it("Finish while paused still ends the session and speaks the results", async () => {
    const { c, x } = setupController();
    x.beginThrowSetup();
    await stand(c, x, (s) => s.stage === "throwing");
    c.pause();
    c.finishNow();
    const s = c.getSnapshot();
    expect(s.stage).toBe("results");
    expect(s.paused).toBeNull();
    expect(s.caption).toMatch(/couldn't score any throws/);
    c.dispose();
  }, 30000);

  it("settings arriving late don't undo a hand / style picked on the intro", () => {
    const c = new GuidedSessionController();
    c.setDefaults("forehand", "left", true);
    c.setDefaults("backhand", "right");
    expect(c.getSnapshot()).toMatchObject({ style: "forehand", handedness: "left" });
  });

  describe("camera view", () => {
    /** Side-on to the phone at address, head turned to a target on the image right. */
    const sideOn = () => makeStance({ bodyDeg: 0, headDeg: 90 });
    /** Backhand address with the phone behind: body side-on to it, looking away at the target. */
    const fromBehind = () => makeStance({ bodyDeg: 90, headDeg: 180, faceVisibility: 0.4 });
    const said = (c: GuidedSessionController, re: RegExp) => c.report().log.filter((e) => e.kind === "say" && re.test(e.detail)).length;

    it("works out a rear view from the stance and says it once; two side-on throws overturn it", async () => {
      const { c, x } = setupController();
      x.beginThrowSetup();
      expect(c.getSnapshot().caption).toMatch(/side-on to it, or with your back to it/);
      await stand(c, x, (s) => s.stage === "throwing", 60000, fromBehind);
      expect(c.getSnapshot()).toMatchObject({ stage: "throwing", view: "rear", viewSource: "auto", orientation: "rear" });
      // Said with "You're set", before the first throw is asked for.
      await stand(c, x, (s) => /Throw one/.test(s.caption), 10000, fromBehind);
      expect(said(c, /I can see you from behind\./)).toBe(1);

      // The (faked) clip is a side-on throw: one isn't enough to overturn what the stance showed…
      await throwOnce(c, x);
      let s = c.getSnapshot();
      expect(s.before[0]!.viewGuess).toMatchObject({ view: "side", confidence: "high" });
      expect(s.view).toBe("rear");
      expect(s.before[0]!.measured.setup).toMatchObject({ view: "rear", targetDirection: "away-from-camera" });

      // …two are, and every throw is re-measured (and re-guessed) side-on.
      await stand(c, x, (st) => st.stage === "throwing", 20000);
      await throwOnce(c, x);
      s = c.getSnapshot();
      expect(s.view).toBe("side");
      expect(s.before.map((t) => t.measured.setup.view)).toEqual(["side", "side"]);
      expect(s.guess).toMatchObject({ handedness: "right", style: "backhand", confidence: "high" });
      await stand(c, x, (st) => /Throw three/.test(st.caption), 20000);
      expect(said(c, /Those throws look side-on/)).toBe(1);
      c.dispose();
    }, 60000);

    it("asks someone facing the phone to turn, once, and waits for the turn", async () => {
      const { c, x } = setupController();
      x.beginThrowSetup();
      await stand(c, x, (s) => /facing the phone/.test(s.caption), 30000);
      expect(c.getSnapshot().caption).toMatch(/^You seem to be facing the phone\. Turn side-on to the phone/);
      expect(c.getSnapshot().stage).toBe("setup");
      await stand(c, x, (s) => s.stage === "throwing", 30000, sideOn);
      expect(c.getSnapshot()).toMatchObject({ stage: "throwing", view: "side", viewSource: "auto" });
      await stand(c, x, (s) => /Throw one/.test(s.caption), 10000, sideOn);
      expect(said(c, /facing the phone/)).toBe(1);
      expect(said(c, /I can see you from the side\./)).toBe(1);
      c.dispose();
    }, 60000);

    it("carries on after a while when the person stays facing the phone", async () => {
      const { c, x } = setupController();
      x.beginThrowSetup();
      await stand(c, x, (s) => s.stage === "throwing", 60000);
      expect(c.getSnapshot()).toMatchObject({ stage: "throwing", view: "side" });
      expect(said(c, /facing the phone/)).toBe(1);
      c.dispose();
    }, 60000);

    it("keeps a picked view, and points out a stance that doesn't match it once", async () => {
      const { c, x } = setupController();
      c.setView("rear");
      expect(c.getSnapshot()).toMatchObject({ view: "rear", viewSource: "user" });
      x.beginThrowSetup();
      expect(c.getSnapshot().caption).toMatch(/with your back to it/);
      await stand(c, x, (s) => s.stage === "throwing", 60000, sideOn);
      expect(c.getSnapshot().view).toBe("rear");
      expect(said(c, /^Turn your back to the phone\./)).toBe(1);
      expect(said(c, /I can see you/)).toBe(0);
      c.dispose();
    }, 60000);

    it("re-measures the throws when the person picks another view", async () => {
      const { c, x } = setupController();
      x.beginThrowSetup();
      await stand(c, x, (s) => s.stage === "throwing", 60000, sideOn);
      await throwOnce(c, x);
      const first = c.getSnapshot().before[0]!;
      expect(first.measured.setup.view).toBe("side");
      c.setView("rear");
      const again = c.getSnapshot().before[0]!;
      expect(again.measured.setup).toMatchObject({ view: "rear", targetDirection: "away-from-camera" });
      expect(again.posed).toBe(first.posed);
      expect(c.getSnapshot()).toMatchObject({ view: "rear", viewSource: "user" });
      c.dispose();
    }, 30000);
  });

  it("takes a spoken hand / style correction", async () => {
    const { c, x } = setupController();
    x.beginThrowSetup();
    await stand(c, x, (s) => s.stage === "throwing");
    await throwOnce(c, x);
    x.onHeard("no I'm left handed");
    const s = c.getSnapshot();
    expect(s.handedness).toBe("left");
    expect(s.playerSource).toBe("user");
    expect(s.before[0]!.measured.setup.handedness).toBe("left");
    c.dispose();
  }, 30000);

  it("finishing during the test throws shows the results without a retest", async () => {
    const { c, x } = setupController();
    x.beginThrowSetup();
    await stand(c, x, (s) => s.stage === "throwing");
    await throwOnce(c, x);
    await stand(c, x, (s) => s.stage === "throwing", 20000);
    c.finishNow();
    const s = c.getSnapshot();
    expect(s.stage).toBe("results");
    expect(s.results!.after).toBeNull();
    expect(s.results!.before.score.n).toBe(1);

    // The session report has the log, the wrist-speed trace and the throw's skeleton (no images).
    const r = c.report();
    expect(r.kind).toBe("guided-session-report");
    expect(r.throws).toHaveLength(1);
    expect(r.throws[0]!.frames.length).toBeGreaterThan(0);
    expect(r.throws[0]!.score).toBe(s.before[0]!.measured.score.score);
    expect(r.log.some((e) => e.kind === "trigger")).toBe(true);
    expect(r.log.some((e) => e.kind === "stage" && e.detail === "results")).toBe(true);
    expect(r.wristSpeed.length).toBeGreaterThan(0);
    expect(r.params.trigger.minPeakBhPerS).toBeGreaterThan(0);
    expect(JSON.stringify(r)).not.toMatch(/ImageBitmap|data:image/);
    c.dispose();
  }, 30000);
});
