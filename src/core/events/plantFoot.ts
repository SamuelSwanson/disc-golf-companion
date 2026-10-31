/**
 * plant-foot-v1: automatic plant-foot contact detector.
 *
 * 1. Plant-foot speed = mean of the smoothed ankle and heel speeds (body-heights/s) of the plant
 *    foot (from getThrowSides — anatomical side, never mirrored).
 * 2. A "stop" is a run of ≥ minStillMs where the speed stays below stillBHps, with no gaps.
 * 3. A stop only counts if, within lookbackMs before it (over continuous data), the foot was
 *    moving faster than movingBHps — i.e. we saw the foot travel and then stop.
 * 4. The LAST such stop that starts before the throwing-wrist speed peak is taken.
 * 5. Contact frame = where the speed falls through contactFraction (50%) of the pre-stop peak
 *    foot speed (midpoint of the deceleration). Uncertainty grows with how gradual the
 *    deceleration was.
 *
 * All thresholds are UNTUNED first guesses pending comparison with manually marked real videos.
 */
import { speedSeries, averageAvailable } from "../signal/series";
import type { CameraView } from "../pose/types";
import type { DetectedEvent, EventConfidence } from "./types";
import type { DetectContext } from "./context";
import { fpsConfidence, frameIntervalMs, meanVisibility, minConfidence, notDetected, visibilityConfidence } from "./common";

export const PLANT_DETECTOR_VERSION = "plant-foot-v1";

export const PLANT_PARAMS = {
  /** Below this the foot is considered still (body-heights per second). */
  stillBHps: 0.3,
  /** Above this the foot is considered moving (body-heights per second). */
  movingBHps: 1.0,
  /** The foot must stay still at least this long. */
  minStillMs: 50,
  /** How far back to look for the movement that preceded the stop. */
  lookbackMs: 600,
  /** Contact = speed falls through this fraction of the pre-stop peak. */
  contactFraction: 0.5,
  /** Deceleration "start" for the uncertainty estimate. */
  transitionHighFraction: 0.8,
  /** Share of frames between the stop and the wrist peak where the foot must be tracked. */
  minCoverageToPeak: 0.7,
  /** Standstill check: how far back from the throwing-wrist peak the plant foot must have stayed put. */
  standstillLookMs: 800,
  /** Standstill stand-in anchor: this long before the wrist peak (≈ where a stepping throw plants). */
  standstillAnchorMs: 200,
} as const;

function viewConfidence(view: CameraView): EventConfidence {
  if (view === "side") return "high";
  if (view === "rear" || view === "front-oblique") return "moderate";
  return "low";
}

export interface PlantDetection {
  event: DetectedEvent;
  /** Array index into ctx.frames of the contact frame (null when not detected). */
  index: number | null;
}

/** Plant-foot speed per frame (mean of smoothed ankle and heel), in body heights per second. */
function plantFootSpeed(ctx: DetectContext, bodyHeight: number): (number | null)[] {
  const { fps, lm } = ctx;
  return averageAvailable([
    speedSeries(ctx.smoothed(lm.plant.ankle), fps, ctx.aspect),
    speedSeries(ctx.smoothed(lm.plant.heel), fps, ctx.aspect),
  ]).map((v) => (v === null ? null : v / bodyHeight));
}

export interface StandstillAnchor {
  /** Array index into ctx.frames of the stand-in anchor. */
  index: number;
  note: string;
}

/**
 * Standstill throws: the feet are set before the throw, so the plant foot never steps and there is
 * no landing for detectPlantFoot to find. When the plant foot was tracked through most of the
 * standstillLookMs before the throwing-wrist peak and never moved like a step (below movingBHps),
 * the other events are searched from a stand-in anchor standstillAnchorMs before the wrist peak.
 * Plant-foot contact itself stays not detected, so plant-timed measurements are skipped.
 * Only for use when no plant (automatic or manual) was found.
 */
export function detectStandstill(ctx: DetectContext): StandstillAnchor | null {
  const { fps, body, wristPeak } = ctx;
  if (!body || wristPeak === null) return null;
  const footSpeed = plantFootSpeed(ctx, body.value);
  const from = Math.max(0, wristPeak - Math.round((PLANT_PARAMS.standstillLookMs * fps) / 1000));
  let seen = 0;
  for (let j = from; j <= wristPeak; j++) {
    const s = footSpeed[j];
    if (s === null || s === undefined) continue;
    if (s >= PLANT_PARAMS.movingBHps) return null;
    seen++;
  }
  if (seen / (wristPeak - from + 1) < PLANT_PARAMS.minCoverageToPeak) return null;
  const index = Math.max(0, wristPeak - Math.round((PLANT_PARAMS.standstillAnchorMs * fps) / 1000));
  return {
    index,
    note:
      `No step was seen: the ${ctx.lm.sides.plantFoot} (plant) foot stayed in place through the throw (a standstill throw?), ` +
      `so this was searched from ${PLANT_PARAMS.standstillAnchorMs} ms before the throwing arm's fastest moment instead of from the plant.`,
  };
}

export function detectPlantFoot(ctx: DetectContext): PlantDetection {
  const { frames, fps, body, lm } = ctx;
  const nd = (note: string): PlantDetection => ({ event: notDetected("plant-foot-contact", fps, note, PLANT_DETECTOR_VERSION), index: null });
  if (!body) return nd("Not detected: the body could not be measured (nose and both ankles were not reliably visible in enough frames).");

  const footSpeed = plantFootSpeed(ctx, body.value);

  const n = frames.length;
  const minStill = Math.max(2, Math.ceil((PLANT_PARAMS.minStillMs * fps) / 1000));
  const lookback = Math.max(3, Math.round((PLANT_PARAMS.lookbackMs * fps) / 1000));
  const searchEnd = ctx.wristPeak ?? n - 1;

  let chosen: { stillStart: number; peakIdx: number; peak: number } | null = null;
  let i = 0;
  while (i < n) {
    const v = footSpeed[i];
    if (v === null || v === undefined || v >= PLANT_PARAMS.stillBHps) { i++; continue; }
    const start = i;
    while (i < n && footSpeed[i] !== null && (footSpeed[i] as number) < PLANT_PARAMS.stillBHps) i++;
    if (i - start < minStill || start > searchEnd) continue;
    // movement before the stop, over continuous data
    let peak = -Infinity, peakIdx = -1;
    for (let j = start - 1; j >= Math.max(0, start - lookback); j--) {
      const s = footSpeed[j];
      if (s === null || s === undefined) break;
      if (s > peak) { peak = s; peakIdx = j; }
    }
    if (peakIdx >= 0 && peak >= PLANT_PARAMS.movingBHps) chosen = { stillStart: start, peakIdx, peak };
  }

  // The chosen stop must be the FINAL one: between it and the wrist peak the foot must be
  // mostly observed and never seen moving again. Otherwise an earlier step could be mistaken
  // for the plant when the real plant was hidden.
  let rejectedReason: string | null = null;
  if (chosen && ctx.wristPeak !== null && ctx.wristPeak > chosen.stillStart) {
    let seen = 0, movedAgain = false;
    for (let j = chosen.stillStart; j <= ctx.wristPeak; j++) {
      const s = footSpeed[j];
      if (s === null || s === undefined) continue;
      seen++;
      if (s >= PLANT_PARAMS.movingBHps) movedAgain = true;
    }
    const coverage = seen / (ctx.wristPeak - chosen.stillStart + 1);
    if (movedAgain || coverage < PLANT_PARAMS.minCoverageToPeak) {
      rejectedReason = movedAgain
        ? "the foot was seen moving again before the throw, and the final plant was not clearly visible"
        : `the plant foot was only visible in ${(coverage * 100).toFixed(0)}% of frames between the stop and the throw`;
      chosen = null;
    }
  }

  if (!chosen) {
    if (rejectedReason) return nd(`Not detected: ${rejectedReason}. Mark plant-foot contact manually.`);
    return nd(
      `Not detected: the ${lm.sides.plantFoot} (plant) foot was never seen moving and then staying still ` +
        `(below ${PLANT_PARAMS.stillBHps} body-heights/s for ≥ ${PLANT_PARAMS.minStillMs} ms) before the throwing-arm speed peak. ` +
        "Mark plant-foot contact manually.",
    );
  }

  // Contact: first frame after the pre-stop peak where speed ≤ contactFraction × peak.
  const target = PLANT_PARAMS.contactFraction * chosen.peak;
  let k = chosen.stillStart;
  for (let j = chosen.peakIdx; j <= chosen.stillStart; j++) {
    if ((footSpeed[j] as number) <= target) { k = j; break; }
  }
  // Pick whichever of k−1 / k is closer to the crossing.
  if (k > chosen.peakIdx) {
    const a = footSpeed[k - 1] as number, b = footSpeed[k] as number;
    if (a - target < target - b) k = k - 1;
  }
  let hi = chosen.peakIdx;
  for (let j = chosen.peakIdx; j <= k; j++) if ((footSpeed[j] as number) >= PLANT_PARAMS.transitionHighFraction * chosen.peak) hi = j;
  const transitionFrames = chosen.stillStart - hi;
  const frameMs = frameIntervalMs(fps);
  const uncertaintyMs = frameMs * Math.max(1, transitionFrames / 2);

  const vis = meanVisibility(frames, [lm.plant.ankle, lm.plant.heel], hi, chosen.stillStart + minStill);
  const wristOk = ctx.wristPeak !== null;
  const confidence = minConfidence(
    fpsConfidence(fps),
    visibilityConfidence(vis),
    viewConfidence(ctx.setup.view),
    wristOk ? "high" : "low",
    ctx.aspectSupplied ? "high" : "moderate",
  );
  const f = frames[k];
  const parts = [
    `Automatic: the ${lm.sides.plantFoot} (plant) foot decelerated and stayed still for ≥ ${PLANT_PARAMS.minStillMs} ms` +
      (wristOk ? " before the throwing-arm speed peak." : "; the throwing wrist was not tracked, so the whole clip was searched."),
    `Contact is placed at the midpoint of the deceleration (±${uncertaintyMs.toFixed(0)} ms).`,
    `Plant-foot visibility ${(vis * 100).toFixed(0)}% on average; ${fps} fps; ${ctx.setup.view} view.`,
  ];
  if (!ctx.aspectSupplied) parts.push("Video aspect ratio not supplied, so sideways speeds were assumed square; confidence capped at moderate.");
  parts.push("Thresholds are untuned first guesses — check the frame and correct it if needed.");
  return {
    index: k,
    event: {
      type: "plant-foot-contact",
      status: "auto",
      frame: f ? f.frameIndex : null,
      timeMs: f ? f.timeMs : null,
      uncertaintyMs,
      confidence,
      note: parts.join(" "),
      detectorVersion: PLANT_DETECTOR_VERSION,
    },
  };
}
