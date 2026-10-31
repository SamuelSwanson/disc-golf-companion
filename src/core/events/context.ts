/**
 * Shared per-clip kinematics used by the event detectors: body scale, smoothed landmark series
 * and throwing-wrist speed. Computed once per detectEvents call.
 */
import { bodyHeightScale, type BodyScale } from "../signal/bodyScale";
import { extractLandmarkSeries, smoothSeries, speedSeries, type SmoothedSeries } from "../signal/series";
import { bodyTurnSeries, type BodyTurn } from "../signal/rotation";
import { setupLandmarks } from "../pose/sides";
import type { PoseFrame, ThrowSetup } from "../pose/types";
import type { DetectedEvent } from "./types";
import { argMax } from "./common";

export interface DetectOptions {
  /**
   * Video width ÷ height. Needed to measure motion equally in x and y. When omitted, 1 is used
   * (correct only for square video) and the affected events say so in their note.
   */
  aspect?: number;
  /**
   * Events the user has already marked (status "manual"). A manual plant-foot contact is used
   * as the anchor for the arm and rotation estimates instead of the automatic one.
   */
  manualEvents?: DetectedEvent[];
}

export interface DetectContext {
  frames: PoseFrame[];
  setup: ThrowSetup;
  fps: number;
  aspect: number;
  aspectSupplied: boolean;
  body: BodyScale | null;
  lm: ReturnType<typeof setupLandmarks>;
  smoothed: (landmark: number) => SmoothedSeries;
  /** Throwing-wrist speed in body-heights per second (null = gap or no body scale). */
  wristSpeed: (number | null)[];
  /** Array index of the peak throwing-wrist speed, or null. */
  wristPeak: number | null;
  manualEvents: DetectedEvent[];
  /** Per-frame hip and shoulder turn (signal/rotation.ts), computed on first use from `smoothed`. */
  turn: () => BodyTurn | null;
}

export function buildContext(frames: PoseFrame[], setup: ThrowSetup, fps: number, opts: DetectOptions): DetectContext {
  const aspectSupplied = opts.aspect !== undefined && Number.isFinite(opts.aspect) && opts.aspect > 0;
  const aspect = aspectSupplied ? (opts.aspect as number) : 1;
  const sorted = [...frames].sort((a, b) => a.frameIndex - b.frameIndex);
  const cache = new Map<number, SmoothedSeries>();
  const smoothed = (landmark: number) => {
    let s = cache.get(landmark);
    if (!s) {
      s = smoothSeries(extractLandmarkSeries(sorted, landmark), fps);
      cache.set(landmark, s);
    }
    return s;
  };
  let turn: BodyTurn | null | undefined;
  const lm = setupLandmarks(setup);
  const body = bodyHeightScale(sorted, aspect);
  let wristSpeed: (number | null)[] = sorted.map(() => null);
  if (body) {
    wristSpeed = speedSeries(smoothed(lm.arm.wrist), fps, aspect).map((v) => (v === null ? null : v / body.value));
  }
  return {
    frames: sorted,
    setup,
    fps,
    aspect,
    aspectSupplied,
    body,
    lm,
    smoothed,
    wristSpeed,
    wristPeak: argMax(wristSpeed),
    manualEvents: opts.manualEvents ?? [],
    turn: () => {
      if (turn === undefined) turn = bodyTurnSeries(sorted, setup, fps, aspect, smoothed);
      return turn;
    },
  };
}

/** Map an event frame number (PoseFrame.frameIndex) to an index into ctx.frames. */
export function indexOfFrame(frames: PoseFrame[], frameIndex: number): number | null {
  let best: number | null = null, bestD = Infinity;
  for (let i = 0; i < frames.length; i++) {
    const d = Math.abs((frames[i] as PoseFrame).frameIndex - frameIndex);
    if (d < bestD) { bestD = d; best = i; }
  }
  return bestD <= 1 ? best : null;
}
