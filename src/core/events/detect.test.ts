// These tests validate SOFTWARE CORRECTNESS on synthetic data only — not biomechanical validity.
import { detectEvents, detectEventsWithOptions, suggestReleaseWindow } from "./detect";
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

describe("rotation estimates", () => {
  it("are not detected in side view", () => {
    const { get } = run({ view: "side" });
    for (const t of ["pelvis-rotation-start", "pelvis-rotation-peak", "torso-rotation-start"] as const) {
      expect(get(t).status).toBe("not-detected");
      expect(get(t).note).toMatch(/rear or front-oblique/);
    }
  });

  it("are estimated in rear view, pelvis before torso, peak near the true fastest hip-width change", () => {
    const { clip, get } = run({ view: "rear" });
    const ps = get("pelvis-rotation-start"), pp = get("pelvis-rotation-peak"), ts = get("torso-rotation-start");
    for (const e of [ps, pp, ts]) {
      expect(e.status).toBe("estimated");
      expect(e.confidence).not.toBe("high");
    }
    expect(ps.frame as number).toBeLessThan(pp.frame as number);
    expect(ps.frame as number).toBeLessThan(ts.frame as number);
    const w = clip.truth.hipWidth;
    let best = 1;
    for (let i = 1; i < w.length - 1; i++) if (Math.abs((w[i + 1] as number) - (w[i - 1] as number)) > Math.abs((w[best + 1] as number) - (w[best - 1] as number))) best = i;
    expect(Math.abs((pp.frame as number) - best)).toBeLessThanOrEqual(2);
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
