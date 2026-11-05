/**
 * Drives a whole Guided Session through the controller with hand-made poses: no camera, no pose
 * model, no speech engine (jsdom has none, so the voice "speaks" on timers). The buffered frames
 * and their pose run are faked; measuring and scoring are real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDrill } from "../../../content/drills";
import { makeSyntheticThrow } from "../../../core/events/testing/syntheticThrow";
import { makePose, transformPose } from "../../../core/live/testing/synthetic";
import { makeStance } from "../../../core/session/testing/syntheticStance";
import type { LiveViewEngine } from "../../../core/live";
import { LM, type Landmark } from "../../../core/pose/types";
import { db } from "../../../data/db";
import { makePlan, resetDb } from "../../../data/testing/fixtures";
import { GuidedSessionController, TEST_THROWS, TEST_VIEWS, type SessionSnapshot } from "./controller";

const synthetic = makeSyntheticThrow({ fps: 60, style: "backhand", handedness: "right", targetDirection: "image-right" });
const rearSynthetic = makeSyntheticThrow({ fps: 60, style: "backhand", handedness: "right", view: "rear", targetDirection: "away-from-camera" });
/** The clip the (faked) pose run returns: side-on unless a test says otherwise. */
let clip = synthetic;

vi.mock("./analyseThrow", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./analyseThrow")>();
  return { ...actual, poseThrow: vi.fn(async () => ({ frames: clip.frames, fps: clip.fps, detectionRate: 1 })) };
});

interface Internals {
  analyser: unknown;
  ring: unknown;
  engine: LiveViewEngine | null;
  beginThrowSetup(): void;
  beginDay(): void;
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

/**
 * A whole set of test throws, both views: each throw is a clip filmed from the view the coach is
 * on. Between the views the coach asks for a turn; `pose` is how the person stands meanwhile (the
 * default faces the phone, which isn't the view before, so the coach carries on after a wait).
 */
async function throwSet(c: GuidedSessionController, x: Internals, pose?: () => Landmark[]) {
  for (let i = 0; i < TEST_THROWS * TEST_VIEWS.length; i++) {
    await stand(c, x, (s) => s.stage === "throwing", 60000, pose);
    clip = c.getSnapshot().view === "rear" ? rearSynthetic : synthetic;
    await throwOnce(c, x);
  }
}

beforeEach(async () => {
  await resetDb();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  clock = 1000;
  clip = synthetic;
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

    await throwSet(c, x);
    const afterBefore = c.getSnapshot();
    expect(afterBefore.before).toHaveLength(TEST_THROWS * TEST_VIEWS.length);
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
        // The how-to was read out in full (the person can't read the screen), then the short start line.
        const script = getDrill(planned.drills[0]!.id)!.live!;
        const log = c.report().log;
        expect(log.filter((e) => e.kind === "brief").map((e) => e.detail)).toEqual([script.views[planned.drills[0]!.viewIndex]!.instructions, script.safety]);
        expect(log.filter((e) => e.kind === "say").at(-1)?.detail).toMatch(/^(Slow\. )?Go\.$/);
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
    await throwSet(c, x);
    await stand(c, x, (s) => s.stage === "results", 30000);
    const done = c.getSnapshot();
    expect(done.stage).toBe("results");
    expect(done.after).toHaveLength(TEST_THROWS * TEST_VIEWS.length);
    expect(done.results!.after).not.toBeNull();
    // Same throws before and after: no change, overall or from either side.
    expect(done.results!.change).toEqual({ delta: 0, clear: false });
    expect(done.results!.viewChanges).toEqual({ side: { delta: 0, clear: false }, rear: { delta: 0, clear: false } });
    expect(done.results!.items.length).toBeGreaterThan(0);
    // The retest started in the view the last drill left the person in.
    expect(done.after.map((t) => t.view)).toEqual(done.legs.after.flatMap((v) => Array(TEST_THROWS).fill(v)));
    // The summary is shown (the combined scores, then each side); the voice only says to look.
    await stand(c, x, (s) => /details are on the screen/.test(s.caption), 30000);
    const spoken = c.report().log.filter((e) => e.kind === "say").map((e) => e.detail);
    expect(c.getSnapshot().caption).toContain(`Complete. Before, ${done.results!.before.score.score}. After, ${done.results!.after!.score.score}.`);
    expect(c.getSnapshot().caption).toMatch(/From the side, \d+ to \d+\. From behind, \d+ to \d+\./);
    expect(spoken.at(-1)).toBe("Done. Check your phone.");
    // The quiet coach: every line said in the whole session is a few words, and no scores are read out.
    expect(spoken.length).toBeGreaterThan(10);
    for (const l of spoken) expect(l.split(/\s+/).length, l).toBeLessThanOrEqual(8);
    expect(spoken.filter((l) => /out of 100|Before,|throw-to-throw/.test(l))).toEqual([]);
    // Saved to the history (summary only), with each view's own score.
    vi.useRealTimers();
    await vi.waitFor(() => expect(c.getSnapshot().saved).toBe("saved"));
    const saved = await db.guidedSessions.toArray();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ style: "backhand", handedness: "right", view: "side", change: { delta: 0, clear: false } });
    expect(saved[0]!.after!.throwScores).toHaveLength(TEST_THROWS * TEST_VIEWS.length);
    expect(saved[0]!.before.views!.side!.throwScores).toHaveLength(TEST_THROWS);
    expect(saved[0]!.before.views!.rear!.score).toBe(done.results!.before.views.rear!.score);
    expect(saved[0]!.viewChanges).toEqual({ side: { delta: 0, clear: false }, rear: { delta: 0, clear: false } });
    c.dispose();
  }, 60000);

  it("lets the person pick a drill by voice, go again, then carry on with the rest", async () => {
    const { c, x } = setupController();
    c.setControl({ voiceCommands: true });
    x.beginThrowSetup();
    await stand(c, x, (s) => s.stage === "throwing");
    await throwSet(c, x);
    // The plan is spoken, ending with the offer to pick; the coach then waits.
    await stand(c, x, (s) => s.choosingDrill, 60000);
    const drills = c.getSnapshot().plan!.drills;
    expect(drills.length).toBeGreaterThanOrEqual(2);
    // The coach asked "Drill one or two?" (the full offer is on screen); its own voice heard back is ignored.
    expect(c.getSnapshot().caption).toMatch(/Say drill one or drill two/);
    x.onHeard("drill one or two");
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
    // The confirmation is said first, not cut off by the setup lines (and isn't the "one more" command itself).
    expect(c.getSnapshot().caption).toMatch(/^One more round\. Drill two: /);
    expect(c.report().log.filter((e) => e.kind === "say").at(-1)?.detail).toBe("Once more.");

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
    await throwSet(c, x);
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
    await throwSet(c, x);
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
    // The coach only says "Paused." (the how-to-resume is on screen); heard back, it changes nothing.
    expect(c.getSnapshot().caption).toMatch(/^Paused\. Say carry on/);
    x.onHeard("paused");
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
    // The last two lines said (e.g. "Turn side-on to me." + "Throw one.") joined, as recognition may do.
    const spoken = c.report().log.filter((e) => e.kind === "say").map((e) => e.detail);
    x.onHeard(spoken.slice(-2).join(" "));
    expect(c.getSnapshot().control.heard).toBeNull();
    c.dispose();
  }, 30000);

  it("waits quietly when the camera stops mid-session, and carries on once it's back", async () => {
    const { c, x } = setupController();
    const cam = x as unknown as { onCameraEnded(): void; openStream(): Promise<void> };
    x.beginThrowSetup();
    await stand(c, x, (s) => s.stage === "throwing");
    const said = c.report().log.filter((e) => e.kind === "say").length;
    cam.onCameraEnded();
    expect(c.getSnapshot()).toMatchObject({ cameraLost: true, paused: "user", stage: "throwing" });
    // Nothing new is said, and "carry on" can't resume without a camera.
    expect(c.report().log.filter((e) => e.kind === "say")).toHaveLength(said);
    x.onHeard("carry on");
    expect(c.getSnapshot().paused).toBe("user");

    // jsdom has no camera: the first try fails and it keeps waiting.
    await c.restartCamera();
    expect(c.getSnapshot()).toMatchObject({ cameraLost: true, paused: "user" });

    cam.openStream = async () => undefined;
    await c.restartCamera();
    expect(c.getSnapshot()).toMatchObject({ cameraLost: false, paused: null, stage: "throwing" });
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
      // Said with the first throw ("From behind. Throw one."), shown in full.
      await stand(c, x, (s) => /throw one/.test(s.caption), 10000, fromBehind);
      expect(c.getSnapshot().caption).toMatch(/I can see you from behind\./);
      expect(said(c, /^From behind\.$/)).toBe(1);
      await stand(c, x, () => said(c, /^Throw one\.$/) > 0, 5000, fromBehind);
      expect(said(c, /^Throw one\.$/)).toBe(1);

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
      // The throws from behind now come second.
      expect(s.legs.before).toEqual(["side", "rear"]);
      expect(s.guess).toMatchObject({ handedness: "right", style: "backhand", confidence: "high" });
      await stand(c, x, (st) => /throw three/.test(st.caption), 20000);
      // Shown, not said: the voice only asks for the next throw.
      expect(c.getSnapshot().caption).toMatch(/Those throws look side-on/);
      expect(said(c, /Those throws/)).toBe(0);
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
      await stand(c, x, (s) => /throw one/.test(s.caption), 10000, sideOn);
      // Said: "Turn side-on to me." once, then "Side on. Throw one."
      expect(said(c, /^Turn side-on to me\.$/)).toBe(1);
      expect(said(c, /facing the phone/)).toBe(0);
      expect(said(c, /^Side on\.$/)).toBe(1);
      c.dispose();
    }, 60000);

    it("carries on after a while when the person stays facing the phone", async () => {
      const { c, x } = setupController();
      x.beginThrowSetup();
      await stand(c, x, (s) => s.stage === "throwing", 60000);
      expect(c.getSnapshot()).toMatchObject({ stage: "throwing", view: "side" });
      expect(said(c, /^Turn side-on to me\.$/)).toBe(1);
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
      expect(said(c, /^Turn your back to me\.$/)).toBe(1);
      expect(said(c, /^(Side on|From behind)\.$/)).toBe(0);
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
      expect(c.getSnapshot()).toMatchObject({ view: "rear", viewSource: "user", legs: { before: ["rear", "side"] } });
      c.dispose();
    }, 30000);

    it("films 3 side-on throws, asks for a turn, then 3 from behind", async () => {
      const { c, x } = setupController();
      x.beginThrowSetup();
      await stand(c, x, (s) => s.stage === "throwing", 60000, sideOn);
      expect(c.getSnapshot()).toMatchObject({ view: "side", leg: 0, legs: { before: ["side", "rear"] } });
      await stand(c, x, (s) => /throw one/.test(s.caption), 10000, sideOn);
      // Said "Side on. Throw one."; the set is explained on screen.
      expect(c.getSnapshot().caption).toMatch(/^You're set\. I can see you from the side\. Make 6 throws at your normal speed: 3 from the side, then 3 from behind\..*Side view, throw one, whenever you're ready\.$/);
      expect(said(c, /^Side on\.$/)).toBe(1);
      for (let i = 0; i < TEST_THROWS; i++) {
        // Let the coach finish asking for the throw first.
        await stand(c, x, (s) => s.stage === "throwing" && /ready\.$/.test(s.caption), 20000, sideOn);
        await throwOnce(c, x);
      }
      // The turn: the phone stays put, the person turns their back to it.
      await stand(c, x, (s) => s.stage === "setup", 20000, sideOn);
      expect(c.getSnapshot()).toMatchObject({ view: "rear", leg: 1 });
      await stand(c, x, (s) => /^That's the side view done\. Now 3 from behind\. Turn your back to the phone/.test(s.caption), 20000, sideOn);
      expect(said(c, /^Throw two\.$/)).toBe(1);
      expect(said(c, /^Throw three\.$/)).toBe(1);
      // Only the turn is said; "That's the side view done…" is shown.
      expect(said(c, /view done/)).toBe(0);
      expect(said(c, /^Turn your back to me\.$/)).toBe(1);
      await stand(c, x, (s) => s.stage === "throwing", 30000, fromBehind);
      await stand(c, x, (s) => /Back view, throw one, whenever you're ready/.test(s.caption), 10000, fromBehind);
      clip = rearSynthetic;
      for (let i = 0; i < TEST_THROWS; i++) {
        await stand(c, x, (s) => s.stage === "throwing", 20000, fromBehind);
        await throwOnce(c, x);
      }
      // Six throws, each measured for the view it was filmed from, then the plan.
      const s = c.getSnapshot();
      expect(s.before.map((t) => t.view)).toEqual(["side", "side", "side", "rear", "rear", "rear"]);
      expect(s.before.map((t) => t.measured.setup.view)).toEqual(["side", "side", "side", "rear", "rear", "rear"]);
      expect(s.before.map((t) => t.attempt)).toEqual([0, 1, 2, 3, 4, 5]);
      await stand(c, x, (st) => st.plan !== null, 30000, fromBehind);
      expect(c.getSnapshot().caption).toMatch(/^Your score is \d+ out of 100: \d+ from the side, \d+ from behind\. /);
      expect(said(c, /^Test done\.$/)).toBe(1);
      await stand(c, x, (st) => /more throws/.test(st.caption), 30000, fromBehind);
      expect(c.getSnapshot().caption).toMatch(/Then 6 more throws to see what changed\./);
      // Drills start in the view the person ended in when they can (no extra turn).
      for (const d of c.getSnapshot().plan!.drills) {
        const views = getDrill(d.id)!.live!.views.map((v) => v.view);
        expect(d.view).toBe(views.includes("rear") ? "rear" : views[0]);
      }

      // Correcting the hand re-measures every throw, each for its own view.
      c.setPlayer("backhand", "left");
      const again = c.getSnapshot().before;
      expect(again.map((t) => t.measured.setup.view)).toEqual(["side", "side", "side", "rear", "rear", "rear"]);
      expect(again.map((t) => t.measured.setup.handedness)).toEqual(Array(6).fill("left"));
      expect(again.slice(3).every((t) => t.measured.setup.targetDirection === "away-from-camera")).toBe(true);
      expect(again.slice(0, 3).every((t) => t.measured.setup.targetDirection !== "away-from-camera")).toBe(true);
      c.dispose();
    }, 60000);

    it("skips the second view when the person never turns, and carries on with what was scored", async () => {
      const { c, x } = setupController();
      c.setControl({ voiceCommands: false });
      x.beginThrowSetup();
      for (let i = 0; i < TEST_THROWS; i++) {
        await stand(c, x, (s) => s.stage === "throwing", 60000, sideOn);
        await throwOnce(c, x);
      }
      // Still side-on after being asked twice (the setup line, then once more).
      await stand(c, x, (s) => /skip the throws from behind/.test(s.caption), 60000, sideOn);
      expect(c.getSnapshot().caption).toBe("You still look side-on to the phone, so let's skip the throws from behind.");
      expect(said(c, /^Turn your back to me\.$/)).toBe(2);
      expect(said(c, /^Skipping the back view\.$/)).toBe(1);
      expect(c.getSnapshot()).toMatchObject({ legs: { before: ["side"] }, view: "side" });
      await stand(c, x, (s) => s.plan !== null, 30000, sideOn);
      const s = c.getSnapshot();
      expect(s.before.map((t) => t.view)).toEqual(["side", "side", "side"]);
      expect(s.caption).toMatch(/^Your score is \d+ out of 100\.( |$)/);
      // The retest repeats only the side-on throws, so before and after stay like-for-like.
      await stand(c, x, (st) => /more throws/.test(st.caption), 30000, sideOn);
      expect(c.getSnapshot().caption).toMatch(/Then 3 more throws to see what changed\./);
      c.finishNow();
      await stand(c, x, (st) => st.set === "after" && st.stage === "setup", 30000, sideOn);
      expect(c.getSnapshot().legs.after).toEqual(["side"]);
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

describe("a plan day (issue #57)", () => {
  /** Side-on to the phone, upright. */
  const sideOn = () => makeStance({ bodyDeg: 0, headDeg: 90 });
  /** Side-on, the trunk leaning `deg` forward from the hips (the hip-hinge hold). */
  const leaning = (deg: number) => () => {
    const l = sideOn();
    const mid = (a: number, b: number) => ({ x: (l[a]!.x + l[b]!.x) / 2, y: (l[a]!.y + l[b]!.y) / 2 });
    const sh = mid(LM.leftShoulder, LM.rightShoulder), hp = mid(LM.leftHip, LM.rightHip);
    const dx = ((hp.y - sh.y) * Math.tan((deg * Math.PI) / 180)) / (16 / 9);
    // Everything above the hips (face, shoulders, arms) moves forward.
    return l.map((p, i) => (i < LM.leftHip ? { ...p, x: p.x + dx } : p));
  };
  /** Side-on and closer: head to hips fill the picture (upper-body drills). */
  const upperBody = () => {
    const l = transformPose(sideOn(), 2);
    return transformPose(l, 1, 0, 0.78 - (l[LM.leftHip]!.y + l[LM.rightHip]!.y) / 2);
  };
  const said = (c: GuidedSessionController) => c.report().log.filter((e) => e.kind === "say").map((e) => e.detail);
  const HINGE = "hip-hinge-posture-holds", REACH = "reach-back-line-check";

  async function startDay(drills: { drillId: string; reps: number }[], day = 4) {
    const plan = makePlan();
    await db.plans.put(plan);
    const { c, x } = setupController();
    c.setPlanDay({ planId: plan.id, day, tempo: "slow", drills });
    x.beginDay();
    return { c, x, plan };
  }

  it("runs the day's drills hands-free (no test throws), at the day's tempo and reps, then ticks the day off", async () => {
    const { c, x, plan } = await startDay([
      { drillId: HINGE, reps: 3 },
      { drillId: REACH, reps: 4 },
    ]);
    let s = c.getSnapshot();
    expect(s.stage).toBe("setup");
    expect(s.plan!.drills.map((d) => [d.id, d.repTarget, d.view, d.status])).toEqual([
      [HINGE, 3, "side", "now"],
      [REACH, 4, "side", "todo"],
    ]);

    // Drill one: set up, the how-to read out in full, then the reps (a hold: no tempo).
    await stand(c, x, (st) => st.stage === "drill" && st.drillHud !== null, 60000, sideOn);
    expect(c.getSnapshot().drillHud).toMatchObject({ count: 0, target: 3, tempo: null });
    const hinge = getDrill(HINGE)!.live!;
    expect(c.report().log.filter((e) => e.kind === "brief").map((e) => e.detail)).toEqual([hinge.views[0]!.instructions, hinge.safety]);
    expect(said(c)).toEqual(["Phone up. Step back.", "First: Hip-Hinge Posture Holds.", "Turn side-on to me.", "Go."]);

    // Three holds: stand tall, hinge and hold for five seconds, stand tall again. The coach moves
    // on by itself once the plan's reps are done.
    for (let r = 0; r < 3; r++) {
      await stand(c, x, (st) => st.stage !== "drill", 1500, sideOn);
      await stand(c, x, (st) => st.stage !== "drill" || st.drillHud!.count > r, 8000, leaning(20));
    }
    await stand(c, x, (st) => st.drillIndex === 1, 10000, sideOn);
    s = c.getSnapshot();
    expect(s.plan!.drills[0]).toMatchObject({ status: "done", reps: 3 });

    // Drill two: same view, so no turn; "next" during its how-to skips the rest of it and starts the reps.
    await stand(c, x, (st) => st.stage === "talking" && c.report().log.at(-1)?.kind === "brief", 60000, upperBody);
    c.command({ kind: "next" });
    expect(c.getSnapshot().stage).toBe("drill");
    await stand(c, x, (st) => st.drillHud !== null, 2000, upperBody);
    // The day's tempo, not a slow → game ladder, and the plan's reps.
    expect(c.getSnapshot().drillHud).toMatchObject({ target: 4, tempo: "slow" });
    expect(said(c)).toContain("Next: Reach-Back Line Check.");
    expect(said(c).filter((l) => l === "Turn side-on to me.")).toHaveLength(1);

    // "Next" during the reps ends the drill; it was the last one, so the day is over.
    c.command({ kind: "next" });
    s = c.getSnapshot();
    expect(s.stage).toBe("results");
    expect(s.plan!.drills[1]).toMatchObject({ status: "skipped", reps: 0 });
    expect(s.caption).toBe("Day 4 done: 3 reps.");
    const spoken = said(c);
    expect(spoken.at(-1)).toBe("Day four done.");
    // The quiet coach: every line said (the how-to aside) is a few words; never a test throw.
    for (const l of spoken) expect(l.split(/\s+/).length, l).toBeLessThanOrEqual(5);
    expect(spoken.filter((l) => /^Throw /.test(l))).toEqual([]);
    expect(c.report().log.filter((e) => e.kind === "stage").map((e) => e.detail)).not.toContain("throwing");
    expect(s.before).toEqual([]);

    // Ticked off, with a small summary (no video, no pose frames).
    vi.useRealTimers();
    await vi.waitFor(() => expect(c.getSnapshot().saved).toBe("saved"));
    const day = (await db.plans.get(plan.id))!.days[3]!;
    expect(day.completedAt).not.toBeNull();
    expect(day.summary!.drills).toEqual([
      { drillId: HINGE, reps: 3, target: 3, status: "done" },
      { drillId: REACH, reps: 0, target: 4, status: "skipped" },
    ]);
    expect(await db.guidedSessions.count()).toBe(0);
    c.dispose();
  }, 120000);

  it("says 'Last two.' when the rep two from the end got no cue of its own", async () => {
    const { c, x } = await startDay([{ drillId: REACH, reps: 4 }]);
    await stand(c, x, (st) => st.stage === "talking" && c.report().log.at(-1)?.kind === "brief", 60000, upperBody);
    c.command({ kind: "next" });
    const e = x.engine!;
    const step = e.step.bind(e);
    // A clean second rep (no cue), as the engine would report it.
    let fake = true;
    e.step = (l, t) => {
      const out = step(l, t);
      if (!fake) return out;
      fake = false;
      return { ...out, count: 2, rep: { view: "side", index: 2, startMs: t - 2000, endMs: t, checks: [] }, cue: null };
    };
    await stand(c, x, () => said(c).includes("Last two."), 3000, upperBody);
    expect(said(c).at(-1)).toBe("Last two.");
    c.dispose();
  }, 60000);

  it("finishing with no reps doesn't tick the day off", async () => {
    const { c, x, plan } = await startDay([{ drillId: REACH, reps: 4 }]);
    await stand(c, x, (st) => st.stage === "talking", 30000, sideOn);
    c.finishNow();
    expect(c.getSnapshot()).toMatchObject({ stage: "results", saved: "empty" });
    expect(said(c).at(-1)).toBe("Done.");
    expect((await db.plans.get(plan.id))!.days[3]!.completedAt).toBeNull();
    c.dispose();
  }, 60000);
});
