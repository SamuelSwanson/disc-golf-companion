// These tests validate SOFTWARE CORRECTNESS on synthetic data only — not biomechanical validity.
import { detectEvents, detectEventsWithOptions, reachBackWindow, suggestReleaseWindow } from "./detect";
import { THROW_EVENT_TYPES, type DetectedEvent, type ThrowEventType } from "./types";
import { makeSyntheticThrow, type SyntheticOptions } from "./testing/syntheticThrow";
import { LM, type PoseFrame } from "../pose/types";
import { sideLandmarks } from "../pose/sides";

function run(o: SyntheticOptions = {}) {
  const clip = makeSyntheticThrow(o);
  const events = detectEventsWithOptions(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect });
  const get = (t: ThrowEventType) => events.find((e) => e.type === t) as DetectedEvent;
  return { clip, events, get };
}

describe("detectEvents — contract", () => {
  it("returns exactly one event per THROW_EVENT_TYPE, in order", () => {
    const { events } = run();
    expect(events.map((e) => e.type)).toEqual([...THROW_EVENT_TYPES]);
  });

  it("never returns a frame or time for not-detected events, and uncertainty ≥ half a frame", () => {
    for (const fps of [30, 60, 120, 240]) {
      const { events } = run({ fps });
      for (const e of events) {
        if (e.status === "not-detected") {
          expect(e.frame).toBeNull();
          expect(e.timeMs).toBeNull();
        } else {
          expect(e.frame).not.toBeNull();
          expect(e.timeMs).not.toBeNull();
        }
        expect(e.uncertaintyMs).toBeGreaterThanOrEqual(500 / fps - 1e-9);
        expect(e.note.length).toBeGreaterThan(10);
      }
    }
  });

  it("never auto-detects release", () => {
    for (const style of ["backhand", "forehand"] as const) {
      for (const handedness of ["right", "left"] as const) {
        const { get } = run({ style, handedness });
        const r = get("release");
        expect(r.status).toBe("not-detected");
        expect(r.frame).toBeNull();
        expect(r.note).toMatch(/manual/i);
      }
    }
  });

  it("handles empty input and unknown fps without fabricating events", () => {
    const setup = makeSyntheticThrow().setup;
    for (const events of [detectEvents([], setup, 120), detectEvents(makeSyntheticThrow().frames, setup, 0)]) {
      expect(events).toHaveLength(THROW_EVENT_TYPES.length);
      expect(events.every((e) => e.status === "not-detected" && e.frame === null)).toBe(true);
    }
  });
});

describe("plant-foot-contact (plant-foot-v1)", () => {
  it.each([
    ["backhand", "right"],
    ["backhand", "left"],
    ["forehand", "right"],
    ["forehand", "left"],
  ] as const)("%s %s-handed, side view, 120 fps: within ±1 frame", (style, handedness) => {
    const { clip, get } = run({ style, handedness });
    const p = get("plant-foot-contact");
    expect(p.status).toBe("auto");
    expect(p.detectorVersion).toBe("plant-foot-v1");
    expect(Math.abs((p.frame as number) - clip.truth.plantFrame)).toBeLessThanOrEqual(1);
    expect(p.confidence).toBe("high");
  });

  it("works with the target on the image-left too", () => {
    const { clip, get } = run({ targetDirection: "image-left", handedness: "left" });
    expect(Math.abs((get("plant-foot-contact").frame as number) - clip.truth.plantFrame)).toBeLessThanOrEqual(1);
  });

  it("uses the correct anatomical foot: a left-handed clip analysed as right-handed does not find the true plant", () => {
    const clip = makeSyntheticThrow({ handedness: "left" });
    const wrong = detectEventsWithOptions(clip.frames, { ...clip.setup, handedness: "right" }, clip.fps, { aspect: clip.aspect });
    const p = wrong.find((e) => e.type === "plant-foot-contact") as DetectedEvent;
    if (p.frame !== null) expect(Math.abs(p.frame - clip.truth.plantFrame)).toBeGreaterThan(3);
  });

  it("left- and right-handed mirror-anatomy clips give the same plant frame", () => {
    const a = run({ handedness: "right" }).get("plant-foot-contact");
    const b = run({ handedness: "left" }).get("plant-foot-contact");
    expect(a.frame).toBe(b.frame);
  });

  it("confidence follows the fps policy (240/120 high, 60 moderate, 30 low) and uncertainty grows as fps falls", () => {
    const at = (fps: number) => run({ fps }).get("plant-foot-contact");
    expect(at(240).confidence).toBe("high");
    expect(at(120).confidence).toBe("high");
    expect(at(60).confidence).toBe("moderate");
    const p30 = at(30);
    expect(p30.confidence).toBe("low");
    expect(p30.uncertaintyMs).toBeGreaterThanOrEqual(1000 / 30);
    expect(p30.uncertaintyMs).toBeGreaterThan(at(120).uncertaintyMs);
    // still roughly right at 30 fps (±2 frames)
    expect(Math.abs((p30.frame as number) - Math.round(0.9 * 30))).toBeLessThanOrEqual(2);
  });

  it("is less confident from rear/other views", () => {
    expect(run({ view: "rear" }).get("plant-foot-contact").confidence).toBe("moderate");
  });

  it("caps confidence and says so when the aspect ratio is not supplied", () => {
    const clip = makeSyntheticThrow({ aspect: 1 });
    const p = detectEvents(clip.frames, clip.setup, clip.fps).find((e) => e.type === "plant-foot-contact") as DetectedEvent;
    expect(p.status).toBe("auto");
    expect(Math.abs((p.frame as number) - clip.truth.plantFrame)).toBeLessThanOrEqual(1);
    expect(p.confidence).toBe("moderate");
    expect(p.note).toMatch(/aspect/i);
  });

  it("is not detected when the plant foot is hidden (low visibility) around contact", () => {
    const plant = sideLandmarks("right");
    const { get } = run({
      visibility: (_i, k, t) => ((k === plant.ankle || k === plant.heel) && t > 0.6 && t < 1.2 ? 0.2 : 0.95),
    });
    const p = get("plant-foot-contact");
    expect(p.status).toBe("not-detected");
    expect(p.frame).toBeNull();
  });

  it("does not fabricate a plant from pure noise", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const clip = makeSyntheticThrow({ seed });
      let s = seed * 9973;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const frames: PoseFrame[] = clip.frames.map((f) => ({
        ...f,
        landmarks: f.landmarks?.map((l) => ({ ...l, x: rnd(), y: rnd() })) ?? null,
      }));
      const ev = detectEventsWithOptions(frames, clip.setup, clip.fps, { aspect: clip.aspect });
      const p = ev.find((e) => e.type === "plant-foot-contact") as DetectedEvent;
      expect(p.status).toBe("not-detected");
    }
  });

  it("returns nothing when no person is detected", () => {
    const { events } = run({ dropFrame: () => true });
    expect(events.every((e) => e.status === "not-detected" && e.frame === null)).toBe(true);
  });

  it("tolerates moderate jitter", () => {
    const { clip, get } = run({ noiseSd: 0.002, seed: 7 });
    const p = get("plant-foot-contact");
    expect(p.status).toBe("auto");
    expect(Math.abs((p.frame as number) - clip.truth.plantFrame)).toBeLessThanOrEqual(2);
  });
});

describe("standstill throws (no step)", () => {
  it.each([
    ["backhand", "right", 60],
    ["backhand", "left", 30],
    ["forehand", "right", 60],
  ] as const)("%s %s-handed at %i fps: no plant, but the arm moments are still found and say why", (style, handedness, fps) => {
    const { get } = run({ standstill: true, style, handedness, fps, pocketArm: true });
    const p = get("plant-foot-contact");
    expect(p.status).toBe("not-detected");
    expect(p.note).toMatch(/standstill/);
    for (const t of ["arm-acceleration", "elbow-extension"] as const) {
      expect(get(t).status).toBe("estimated");
      expect(get(t).note).toMatch(/No step was seen/);
    }
  });

  it("finds full reach-back near the true frame", () => {
    const { clip, get } = run({ standstill: true, fps: 60, pocketArm: true });
    const rb = get("max-reach-back");
    expect(rb.status).toBe("estimated");
    expect(Math.abs((rb.frame as number) - clip.truth.reachBackFrame)).toBeLessThanOrEqual(3);
  });

  it("a stepping throw never gets the standstill note", () => {
    const { events } = run({ fps: 60 });
    expect(events.some((e) => /No step was seen|standstill/.test(e.note))).toBe(false);
  });

  it("no stand-in when the plant foot can't be seen", () => {
    const plant = sideLandmarks("right");
    const { get } = run({ standstill: true, visibility: (_i, k) => (k === plant.ankle || k === plant.heel ? 0.2 : 0.95) });
    expect(get("plant-foot-contact").note).not.toMatch(/standstill/);
    expect(get("arm-acceleration").status).toBe("not-detected");
  });
});

describe("estimated arm events", () => {
  it("arm-acceleration and elbow-extension are 'estimated', after plant and before/at release", () => {
    for (const handedness of ["right", "left"] as const) {
      const { clip, get } = run({ handedness });
      for (const t of ["arm-acceleration", "elbow-extension"] as const) {
        const e = get(t);
        expect(e.status).toBe("estimated");
        expect(["moderate", "low"]).toContain(e.confidence);
        expect(e.frame as number).toBeGreaterThan(clip.truth.plantFrame);
        expect(e.frame as number).toBeLessThanOrEqual(clip.truth.releaseFrame + 2);
      }
      // known peak elbow extension rate at R − 30 ms
      const expected = Math.round((1.05 - 0.03) * 120);
      expect(Math.abs((get("elbow-extension").frame as number) - expected)).toBeLessThanOrEqual(2);
      expect(get("arm-acceleration").frame as number).toBeLessThan(get("elbow-extension").frame as number);
    }
  });

  it("are not estimated without a plant anchor", () => {
    const plant = sideLandmarks("right");
    const { get } = run({ visibility: (_i, k) => (k === plant.ankle || k === plant.heel ? 0.1 : 0.95) });
    expect(get("arm-acceleration").status).toBe("not-detected");
    expect(get("elbow-extension").status).toBe("not-detected");
  });

  it("use a manual plant mark as the anchor when given", () => {
    const plant = sideLandmarks("right");
    const clip = makeSyntheticThrow({ visibility: (_i, k, t) => ((k === plant.ankle || k === plant.heel) && t > 0.6 && t < 1.2 ? 0.1 : 0.95) });
    expect(detectEventsWithOptions(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect }).find((e) => e.type === "elbow-extension")?.status).toBe("not-detected");
    const manual: DetectedEvent = {
      type: "plant-foot-contact", status: "manual", frame: clip.truth.plantFrame, timeMs: (clip.truth.plantFrame * 1000) / 120,
      uncertaintyMs: 4.2, confidence: "high", note: "manual", detectorVersion: "manual",
    };
    const ev = detectEventsWithOptions(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect, manualEvents: [manual] });
    expect(ev.find((e) => e.type === "elbow-extension")?.status).toBe("estimated");
  });
});

describe("rotation estimates (rotation-angle-v1: the hip turn followed frame by frame)", () => {
  const STYLES = [["backhand", "right"], ["backhand", "left"], ["forehand", "right"], ["forehand", "left"]] as const;
  /** Frame of the fastest true opening of the drawn pelvis. */
  const truePeak = (deg: number[]) => {
    let best = 1;
    for (let i = 1; i < deg.length - 1; i++) if ((deg[i + 1] as number) - (deg[i - 1] as number) > (deg[best + 1] as number) - (deg[best - 1] as number)) best = i;
    return best;
  };

  it("a side clip with no visible turn: not detected, and says a rear or front-oblique view is better", () => {
    const { get } = run({ view: "side" });
    for (const t of ["pelvis-rotation-start", "pelvis-rotation-peak", "torso-rotation-start"] as const) {
      expect(get(t).status).toBe("not-detected");
      expect(get(t).note).toMatch(/rear or front-oblique/);
    }
  });

  it("side view (backhand and forehand): a LOW-confidence estimate at the true hips-fire frame", () => {
    for (const [style, handedness] of STYLES)
      for (const targetDirection of ["image-right", "image-left"] as const) {
        const { clip, get } = run({ view: "side", sideHipTurn: true, style, handedness, targetDirection });
        const ps = get("pelvis-rotation-start"), pp = get("pelvis-rotation-peak");
        for (const e of [ps, pp]) {
          expect(e.status).toBe("estimated");
          expect(e.confidence).toBe("low");
          expect(e.detectorVersion).toBe("rotation-angle-v1");
          expect(e.note).toMatch(/rough hint/);
        }
        expect(Math.abs((ps.frame as number) - (clip.truth.hipsFireFrame as number))).toBeLessThanOrEqual(2);
        expect(Math.abs((pp.frame as number) - truePeak(clip.truth.pelvisOpenDeg))).toBeLessThanOrEqual(2);
        expect(get("torso-rotation-start").status).toBe("not-detected");
      }
  });

  describe.each(["rear", "front-oblique"] as const)("%s view", (view) => {
    it("normal throw (hips fire just after plant): hips fire, peak and torso start land on the true frames, for every style × hand", () => {
      for (const [style, handedness] of STYLES) {
        const { clip, get } = run({ view, style, handedness });
        const ps = get("pelvis-rotation-start"), pp = get("pelvis-rotation-peak"), ts = get("torso-rotation-start");
        for (const e of [ps, pp, ts]) {
          expect(e.status).toBe("estimated");
          expect(e.confidence).toBe("moderate");
          expect(e.detectorVersion).toBe("rotation-angle-v1");
        }
        // The old width method put hips fire ~11 frames BEFORE plant here (issue #6).
        expect(ps.frame as number).toBeGreaterThanOrEqual(clip.truth.plantFrame);
        expect(Math.abs((ps.frame as number) - (clip.truth.hipsFireFrame as number))).toBeLessThanOrEqual(2);
        expect(Math.abs((pp.frame as number) - truePeak(clip.truth.pelvisOpenDeg))).toBeLessThanOrEqual(2);
        expect(Math.abs((ts.frame as number) - (clip.truth.torsoStartFrame as number))).toBeLessThanOrEqual(2);
        expect(ps.note).not.toMatch(/spinning out/);
      }
    });

    it("spinning out (hips open 100 ms before plant): reported before plant, with the reason, not clamped to plant", () => {
      const { clip, get } = run({ view, hipsFireAfterPlantS: -0.1 });
      const ps = get("pelvis-rotation-start");
      expect(ps.frame as number).toBeLessThan(clip.truth.plantFrame - 6);
      expect(Math.abs((ps.frame as number) - (clip.truth.hipsFireFrame as number))).toBeLessThanOrEqual(2);
      expect(ps.note).toMatch(/before the plant foot landed — that can mean spinning out/);
      expect(ps.confidence).toBe("moderate"); // clearly turned by plant
    });

    it("hips only a hair early (30 ms before plant, a few degrees by plant): reported, but at low confidence", () => {
      const { clip, get } = run({ view, hipsFireAfterPlantS: -0.03 });
      const ps = get("pelvis-rotation-start");
      expect(ps.frame as number).toBeLessThan(clip.truth.plantFrame);
      expect(ps.confidence).toBe("low");
      expect(ps.note).toMatch(/so this is uncertain/);
    });

    it("arm-led (hips fire 100 ms after plant, well after full reach-back): found late", () => {
      const { clip, get } = run({ view, hipsFireAfterPlantS: 0.1 });
      const ps = get("pelvis-rotation-start");
      expect(Math.abs((ps.frame as number) - (clip.truth.hipsFireFrame as number))).toBeLessThanOrEqual(2);
      expect(ps.frame as number).toBeGreaterThan(clip.truth.reachBackFrame + 6);
    });

    it("noisy, squashed depth (z × 0.6 plus noise): still within 4 frames at 120 fps", () => {
      for (const seed of [1, 2, 3, 4])
        for (const fire of [-0.1, 0.02, 0.1]) {
          const { clip, get } = run({ view, seed, hipsFireAfterPlantS: fire, zScale: 0.6, zNoiseSd: 0.01, noiseSd: 0.002 });
          expect(Math.abs((get("pelvis-rotation-start").frame as number) - (clip.truth.hipsFireFrame as number))).toBeLessThanOrEqual(4);
        }
    });
  });

  it("works at 30, 60 and 240 fps (within 2 frames)", () => {
    for (const fps of [30, 60, 240]) {
      const { clip, get } = run({ view: "rear", fps });
      expect(Math.abs((get("pelvis-rotation-start").frame as number) - (clip.truth.hipsFireFrame as number))).toBeLessThanOrEqual(2);
    }
  });

  it("falls back to the older hip-width method (and says so) when the pose model gives no depth", () => {
    const clip = makeSyntheticThrow({ view: "rear" });
    const flat = clip.frames.map((f) => ({ ...f, landmarks: f.landmarks?.map((l) => ({ ...l, z: 0 })) ?? null }));
    const ev = detectEventsWithOptions(flat, clip.setup, clip.fps, { aspect: clip.aspect });
    const ps = ev.find((e) => e.type === "pelvis-rotation-start")!;
    expect(ps.detectorVersion).toBe("rotation-width-v1");
    expect(ps.note).toMatch(/older hip-width method/);
    expect(Math.abs((ps.frame as number) - (clip.truth.hipsFireFrame as number))).toBeLessThanOrEqual(3);
  });

  it("the old width method's side-view fallback is still backhand-only", () => {
    const clip = makeSyntheticThrow({ view: "side", sideHipTurn: true, style: "forehand" });
    const flat = clip.frames.map((f) => ({ ...f, landmarks: f.landmarks?.map((l) => ({ ...l, z: 0 })) ?? null }));
    const ps = detectEventsWithOptions(flat, clip.setup, clip.fps, { aspect: clip.aspect }).find((e) => e.type === "pelvis-rotation-start")!;
    expect(ps.status).toBe("not-detected");
    expect(ps.note).toMatch(/only estimated for backhands/);
  });
});

describe("other events", () => {
  it("approach-start, brace-established and follow-through are not detected, with a reason", () => {
    const { get } = run();
    for (const t of ["approach-start", "brace-established", "follow-through"] as const) {
      expect(get(t).status).toBe("not-detected");
      expect(get(t).note).toMatch(/manual/i);
    }
  });

  it("suggestReleaseWindow returns a labelled hint containing the true release", () => {
    const clip = makeSyntheticThrow();
    const hint = suggestReleaseWindow(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect });
    expect(hint?.kind).toBe("hint");
    expect(hint!.startFrame).toBeLessThanOrEqual(clip.truth.releaseFrame);
    expect(hint!.endFrame).toBeGreaterThanOrEqual(clip.truth.releaseFrame);
    expect(hint!.note).toMatch(/hint/i);
  });

  it("suggestReleaseWindow returns null without wrist data", () => {
    const clip = makeSyntheticThrow({ visibility: (_i, k) => (k === LM.rightWrist ? 0 : 0.95) });
    expect(suggestReleaseWindow(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect })).toBeNull();
  });
});

describe("full reach-back (reach-back-max-v1)", () => {
  const manualEv = (type: ThrowEventType, frame: number, fps = 120): DetectedEvent => ({
    type, status: "manual", frame, timeMs: (frame * 1000) / fps, uncertaintyMs: 500 / fps, confidence: "high", note: "manual", detectorVersion: "manual",
  });

  it("the synthetic throw reaches full reach-back just after plant", () => {
    const { truth } = makeSyntheticThrow();
    expect(truth.reachBackFrame).toBeGreaterThan(truth.plantFrame);
    expect(truth.reachBackFrame).toBeLessThan(truth.plantFrame + 0.1 * 120);
  });

  it.each([
    ["backhand", "right", "image-right"],
    ["backhand", "left", "image-right"],
    ["forehand", "right", "image-right"],
    ["forehand", "left", "image-left"],
  ] as const)("%s %s-handed (%s): estimated within ±1 frame of the true full reach-back", (style, handedness, targetDirection) => {
    const { clip, get } = run({ style, handedness, targetDirection });
    const e = get("max-reach-back");
    expect(e.status).toBe("estimated");
    expect(e.detectorVersion).toBe("reach-back-max-v1");
    expect(e.confidence).toBe("moderate");
    expect(Math.abs((e.frame as number) - clip.truth.reachBackFrame)).toBeLessThanOrEqual(1);
    expect(e.note).toMatch(/0\.25 s before plant/);
  });

  it("is ordered right after plant in the event list", () => {
    const i = THROW_EVENT_TYPES.indexOf("max-reach-back");
    expect(THROW_EVENT_TYPES[i - 1]).toBe("plant-foot-contact");
    expect(THROW_EVENT_TYPES[i + 1]).toBe("brace-established");
  });

  it("is not estimated without a plant, or from the rear view", () => {
    const plant = sideLandmarks("right");
    const noPlant = run({ visibility: (_i, k) => (k === plant.ankle || k === plant.heel ? 0.1 : 0.95) }).get("max-reach-back");
    expect(noPlant.status).toBe("not-detected");
    expect(noPlant.note).toMatch(/plant/i);
    const rear = run({ view: "rear" }).get("max-reach-back");
    expect(rear.status).toBe("not-detected");
    expect(rear.frame).toBeNull();
  });

  it("lowers confidence and says so when the furthest-back point is on the window's end", () => {
    const clip = makeSyntheticThrow();
    const p = clip.truth.plantFrame - 20;
    const manualEvents = [manualEv("plant-foot-contact", p), manualEv("release", p + 5)];
    const e = detectEventsWithOptions(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect, manualEvents }).find((x) => x.type === "max-reach-back")!;
    expect(e.status).toBe("estimated");
    expect(e.frame).toBe(p + 5);
    expect(e.confidence).toBe("low");
    expect(e.note).toMatch(/very end of the search window/);
    expect(e.note).toMatch(/may be later/);
  });

  it("lowers confidence and says so when the furthest-back point is on the window's start", () => {
    const clip = makeSyntheticThrow();
    const p = clip.truth.reachBackFrame + Math.round(0.25 * 120) + 6;
    const e = detectEventsWithOptions(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect, manualEvents: [manualEv("plant-foot-contact", p)] }).find(
      (x) => x.type === "max-reach-back",
    )!;
    expect(e.frame).toBe(p - 30);
    expect(e.confidence).toBe("low");
    expect(e.note).toMatch(/may be earlier/);
  });

  it("returns the automatic estimate even when the user has marked it (so 'Reset to automatic' has something to go back to)", () => {
    const clip = makeSyntheticThrow();
    const manualEvents = [manualEv("max-reach-back", 100)];
    const e = detectEventsWithOptions(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect, manualEvents }).find((x) => x.type === "max-reach-back")!;
    expect(e.status).toBe("estimated");
    expect(Math.abs((e.frame as number) - clip.truth.reachBackFrame)).toBeLessThanOrEqual(1);
  });

  it("a hand-marked arm acceleration ends the search window", () => {
    const clip = makeSyntheticThrow();
    const P = clip.truth.plantFrame;
    const manualEvents = [manualEv("arm-acceleration", P - 3)]; // before plant: ignored
    const a = detectEventsWithOptions(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect, manualEvents }).find((x) => x.type === "max-reach-back")!;
    expect(Math.abs((a.frame as number) - clip.truth.reachBackFrame)).toBeLessThanOrEqual(1);
    const cut = detectEventsWithOptions(clip.frames, clip.setup, clip.fps, { aspect: clip.aspect, manualEvents: [manualEv("arm-acceleration", P + 1)] }).find(
      (x) => x.type === "max-reach-back",
    )!;
    expect(cut.frame as number).toBeLessThanOrEqual(P + 1);
  });
});

describe("reachBackWindow", () => {
  it("runs from plant − 0.25 s to plant + 0.35 s by default", () => {
    expect(reachBackWindow(1000, 100, 500, null, null)).toEqual({ from: 475, to: 535, startClipped: false, endReason: "after-plant-limit" });
  });
  it("ends at the earliest of arm acceleration, plant + 0.35 s and release", () => {
    expect(reachBackWindow(1000, 100, 500, 520, 530)).toMatchObject({ to: 520, endReason: "arm-acceleration" });
    expect(reachBackWindow(1000, 100, 500, 520, 510)).toMatchObject({ to: 510, endReason: "release" });
    expect(reachBackWindow(1000, 100, 500, 600, 700)).toMatchObject({ to: 535, endReason: "after-plant-limit" });
  });
  it("ignores arm acceleration / release before the plant, and clips to the clip", () => {
    expect(reachBackWindow(1000, 100, 500, 490, 480)).toMatchObject({ to: 535, endReason: "after-plant-limit" });
    expect(reachBackWindow(520, 100, 10, null, null)).toEqual({ from: 0, to: 45, startClipped: true, endReason: "after-plant-limit" });
    expect(reachBackWindow(520, 100, 500, null, null)).toMatchObject({ to: 519, endReason: "clip-end" });
  });
  it("is null without a usable fps or plant", () => {
    expect(reachBackWindow(100, 0, 50, null, null)).toBeNull();
    expect(reachBackWindow(100, 100, 150, null, null)).toBeNull();
  });
});
