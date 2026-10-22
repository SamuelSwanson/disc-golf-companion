// These tests validate SOFTWARE CORRECTNESS on synthetic data only — not biomechanical validity.
import { bodyTurnSeries, frameOpeningDeg, lineOpeningDeg, turnAxes, unwrapDeg } from "./rotation";
import { makeSyntheticThrow, type SyntheticOptions } from "../events/testing/syntheticThrow";
import type { ThrowSetup } from "../pose/types";

const STYLES = [["backhand", "right"], ["backhand", "left"], ["forehand", "right"], ["forehand", "left"]] as const;

function maxError(o: SyntheticOptions) {
  const clip = makeSyntheticThrow({ sideHipTurn: true, ...o });
  const t = bodyTurnSeries(clip.frames, clip.setup, clip.fps, clip.aspect)!;
  let pelvis = 0, torso = 0, used = 0;
  clip.frames.forEach((_, i) => {
    const p = t.pelvis.deg[i], s = t.torso.deg[i];
    if (p != null) { pelvis = Math.max(pelvis, Math.abs(p - (clip.truth.pelvisOpenDeg[i] as number))); used++; }
    if (s != null) torso = Math.max(torso, Math.abs(s - (clip.truth.torsoOpenDeg[i] as number)));
  });
  return { clip, t, pelvis, torso, used };
}

describe("lineOpeningDeg — opening toward the target", () => {
  const rear = turnAxes({ view: "rear", targetDirection: "away-from-camera" })!;
  it("rear view: closed (along the target line) = 0°, square = 90°, past square > 90°, coiled < 0°", () => {
    // Right-side lead (RH backhand): the lead hip is further from the camera when closed, on the image right when square.
    expect(lineOpeningDeg(0, 0.16, rear, true)).toBeCloseTo(0, 6);
    expect(lineOpeningDeg(0.16, 0, rear, true)).toBeCloseTo(90, 6);
    expect(lineOpeningDeg(0.1, -0.1, rear, true)).toBeCloseTo(135, 6);
    expect(lineOpeningDeg(-0.05, 0.15, rear, true)).toBeLessThan(0);
    // Left-side lead: square puts the lead hip on the image LEFT from behind.
    expect(lineOpeningDeg(-0.16, 0, rear, false)).toBeCloseTo(90, 6);
  });

  it("refuses a zero-length or non-finite line", () => {
    expect(lineOpeningDeg(0, 0, rear, true)).toBeNull();
    expect(lineOpeningDeg(Number.NaN, 0.1, rear, true)).toBeNull();
  });

  it("other views and a side view without an image-left/right target have no axes", () => {
    expect(turnAxes({ view: "other", targetDirection: "image-right" })).toBeNull();
    expect(turnAxes({ view: "side", targetDirection: "away-from-camera" })).toBeNull();
    expect(turnAxes({ view: "side", targetDirection: "image-left" })?.reliability).toBe("rough");
    expect(turnAxes({ view: "front-oblique", targetDirection: "toward-camera" })?.reliability).toBe("good");
  });
});

describe("bodyTurnSeries on synthetic throws (z follows the drawn 3D turn)", () => {
  for (const view of ["rear", "front-oblique", "side"] as const)
    it.each(STYLES)(`${view} view, %s %s-handed: pelvis and torso opening match the drawn angles`, (style, handedness) => {
      for (const targetDirection of view === "side" ? (["image-right", "image-left"] as const) : ([view === "rear" ? "away-from-camera" : "toward-camera"] as const)) {
        const { t, pelvis, torso, used } = maxError({ view, style, handedness, targetDirection });
        expect(used).toBeGreaterThan(100);
        expect(pelvis).toBeLessThan(3); // smoothing rounds the fastest part a little
        expect(torso).toBeLessThan(3);
        expect(t.reliability).toBe(view === "side" ? "rough" : "good");
        expect(t.depthGain).toBeCloseTo(1, 1);
      }
    });

  it("calibrates squashed depth (z × 0.5) back to about the right scale", () => {
    const { t, pelvis } = maxError({ view: "rear", zScale: 0.5 });
    expect(t.depthGain).toBeCloseTo(2, 1);
    expect(pelvis).toBeLessThan(3);
  });

  it("noisy depth: still within ~12° frame by frame, and flagged in per-frame quality", () => {
    const { t, pelvis } = maxError({ view: "rear", zScale: 0.6, zNoiseSd: 0.01, noiseSd: 0.002 });
    expect(pelvis).toBeLessThan(12);
    const q = t.pelvis.quality.filter((v): v is number => v !== null);
    expect(Math.min(...q)).toBeLessThan(1);
  });

  it("separation = pelvis − torso (+ = hips more open), velocity + while opening", () => {
    const { clip, t } = maxError({ view: "rear" });
    const P = clip.truth.plantFrame;
    expect(t.separationDeg[P] as number).toBeCloseTo((clip.truth.pelvisOpenDeg[P] as number) - (clip.truth.torsoOpenDeg[P] as number), 0);
    const fire = clip.truth.hipsFireFrame as number;
    expect(t.pelvis.velocityDps[fire + 10] as number).toBeGreaterThan(300);
  });

  it("no depth at all (z = 0): reliability none, with a plain reason", () => {
    const clip = makeSyntheticThrow({ view: "rear" });
    const flat = clip.frames.map((f) => ({ ...f, landmarks: f.landmarks?.map((l) => ({ ...l, z: 0 })) ?? null }));
    const t = bodyTurnSeries(flat, clip.setup, clip.fps, clip.aspect)!;
    expect(t.reliability).toBe("none");
    expect(t.reasons.join(" ")).toMatch(/no usable depth/);
  });

  it("guards against bad input: NaN depth and missing frames never become angles", () => {
    const clip = makeSyntheticThrow({ view: "rear", dropFrame: (i) => i % 7 === 0 });
    clip.frames[50]!.landmarks![23]!.z = Number.NaN;
    const t = bodyTurnSeries(clip.frames, clip.setup, clip.fps, clip.aspect)!;
    expect(t.pelvis.deg.every((v) => v === null || Number.isFinite(v))).toBe(true);
    expect(bodyTurnSeries(clip.frames, clip.setup, Number.NaN, clip.aspect)).toBeNull();
    expect(bodyTurnSeries([], clip.setup, 120, clip.aspect)).toBeNull();
  });
});

describe("frameOpeningDeg (one frame, for the live coach)", () => {
  it("matches the drawn angle in a single frame, and is null when a hip is hidden", () => {
    const clip = makeSyntheticThrow({ view: "rear" });
    const i = (clip.truth.hipsFireFrame as number) + 10;
    const l = clip.frames[i]!.landmarks;
    const setup: ThrowSetup = clip.setup;
    expect(frameOpeningDeg(l, setup, clip.aspect, "pelvis")).toBeCloseTo(clip.truth.pelvisOpenDeg[i] as number, 0);
    expect(frameOpeningDeg(l, setup, clip.aspect, "torso")).toBeCloseTo(clip.truth.torsoOpenDeg[i] as number, 0);
    const hidden = l!.map((p, k) => (k === 23 ? { ...p, visibility: 0.1 } : p));
    expect(frameOpeningDeg(hidden, setup, clip.aspect, "pelvis")).toBeNull();
    expect(frameOpeningDeg(null, setup, clip.aspect, "pelvis")).toBeNull();
  });
});

describe("unwrapDeg", () => {
  it("removes 360° jumps across gaps", () => {
    expect(unwrapDeg([170, 179, -179, null, -170])).toEqual([170, 179, 181, null, 190]);
  });
});
