/**
 * Whip score (issue #65): how well the throw moves like a whip. The plant leg and hip are the
 * handle: they stop, and the energy runs up the chain (hips → shoulders → elbow → hand), each
 * link peaking after the one before and the hand moving fastest.
 *
 * Three things are scored from one camera, each 0–100, and averaged:
 *  - order:   do the hips, shoulders, elbow and hand peak in that order? (peak times)
 *  - speedUp: does the hand get much faster than the elbow? (peak speed ratio)
 *  - brake:   does the body's forward travel stop by the time the hand peaks? (hip speed drop)
 *
 * ESTIMATE ONLY. A 2D camera sees one angle of a 3D motion, the hip and shoulder turn comes from
 * the model's rough depth, and the thresholds below are placeholders until real throws have been
 * checked. Pure and framework-free; speeds are in body heights per second so the camera distance
 * does not matter.
 */
import { setupLandmarks } from "../pose/sides";
import { LM, type PoseFrame, type ThrowSetup } from "../pose/types";
import { bodyHeightScale, bodyTurnSeries, extractLandmarkSeries, smoothSeries, speedSeries, type SmoothedSeries } from "../signal";

export const WHIP_VERSION = "whip-v1";

/** Placeholder tuning (synthetic throws only). */
export const WHIP_PARAMS = {
  /** A link may peak this much (ms) before the one it should follow and still count as in order. */
  orderSlackMs: 15,
  /** Further early than slack, the pair's credit falls to 0 over this many ms. */
  orderFadeMs: 150,
  /** Hand peak ÷ elbow peak: at 1 no speed-up (0 points); at this ratio or more, 100 points. */
  fullSpeedUpRatio: 1.6,
  /** Body-travel drop (0–1) that earns 100 brake points. */
  fullBrake: 0.7,
  /** The body must have been moving at least this fast (body heights/s) for a brake to mean anything. */
  minTravelSpeed: 0.15,
  /** Component below this is the one worth a cue. */
  cueBelow: 60,
  minFrames: 10,
} as const;

export type WhipLinkId = "pelvis" | "torso" | "elbow" | "wrist";

export interface WhipLink {
  id: WhipLinkId;
  label: string;
  /** When the link peaked (ms on the clip's clock). */
  peakMs: number;
  /** Turn speed (deg/s) for pelvis and torso; travel speed (body heights/s) for elbow and wrist. */
  peak: number;
}

export interface WhipResult {
  version: typeof WHIP_VERSION;
  /** The links found, in chain order (pelvis, torso, elbow, wrist); a link that couldn't be seen is missing. */
  links: WhipLink[];
  /** 0–100, or null when it can't be scored (too little seen). */
  order: number | null;
  speedUp: number | null;
  brake: number | null;
  /** Mean of the parts that could be scored. */
  score: number | null;
  /** One short coaching line for the weakest part, or null when all are fine or nothing was scored. */
  cue: string | null;
  /** Why parts are missing or rough. */
  notes: string[];
}

const LABEL: Record<WhipLinkId, string> = { pelvis: "Hips", torso: "Shoulders", elbow: "Elbow", wrist: "Hand" };
const CHAIN: WhipLinkId[] = ["pelvis", "torso", "elbow", "wrist"];

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));

function argMax(values: (number | null)[]): number | null {
  let best: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v != null && (best === null || v > (values[best] as number))) best = i;
  }
  return best;
}

/** 0–100 for how well consecutive links peak in order, from the gaps between their peak times (ms). */
export function orderScore(peaksMs: readonly number[]): number | null {
  if (peaksMs.length < 2) return null;
  const { orderSlackMs: slack, orderFadeMs: fade } = WHIP_PARAMS;
  let total = 0;
  for (let i = 1; i < peaksMs.length; i++) {
    const gap = (peaksMs[i] as number) - (peaksMs[i - 1] as number);
    total += gap >= -slack ? 1 : Math.max(0, 1 + (gap + slack) / fade);
  }
  return (total / (peaksMs.length - 1)) * 100;
}

/** 0–100 for the hand's speed-up over the elbow (ratio of their peak speeds). */
export function speedUpScore(handPeak: number, elbowPeak: number): number | null {
  if (!(elbowPeak > 0) || !(handPeak > 0)) return null;
  return clamp(((handPeak / elbowPeak - 1) / (WHIP_PARAMS.fullSpeedUpRatio - 1)) * 100);
}

/** 0–100 for how much the body's forward travel has stopped when the hand peaks. */
export function brakeScore(travelPeak: number, travelAtHand: number): number | null {
  if (!(travelPeak >= WHIP_PARAMS.minTravelSpeed)) return null;
  return clamp(((1 - travelAtHand / travelPeak) / WHIP_PARAMS.fullBrake) * 100);
}

/** The short line for the weakest part (the quiet coach: a few words), or null when none is weak. */
export function whipCue(parts: { order: number | null; speedUp: number | null; brake: number | null }): string | null {
  const weak = (["order", "brake", "speedUp"] as const)
    .map((k) => [k, parts[k]] as const)
    .filter((p): p is readonly [typeof p[0], number] => p[1] !== null && p[1] < WHIP_PARAMS.cueBelow)
    .sort((a, b) => a[1] - b[1])[0];
  if (!weak) return null;
  return { order: "Hips first, then arm.", brake: "Stop the hip.", speedUp: "Let it whip." }[weak[0]];
}

/**
 * The whip score of one throw clip. `frames` must be on the real-world clock with `fps` the capture
 * rate, and `aspect` the video's width ÷ height.
 */
export function whipScore(frames: PoseFrame[], setup: ThrowSetup, fps: number, aspect: number): WhipResult {
  const empty: WhipResult = { version: WHIP_VERSION, links: [], order: null, speedUp: null, brake: null, score: null, cue: null, notes: [] };
  if (frames.length < WHIP_PARAMS.minFrames || !(fps > 0) || !(aspect > 0)) return { ...empty, notes: ["Too little of the throw was seen."] };
  const scale = bodyHeightScale(frames, aspect);
  if (!scale) return { ...empty, notes: ["I couldn't see your whole body to size the throw."] };

  const sorted = [...frames].sort((a, b) => a.frameIndex - b.frameIndex);
  const cache = new Map<number, SmoothedSeries>();
  const sm = (lm: number): SmoothedSeries => {
    let s = cache.get(lm);
    if (!s) cache.set(lm, (s = smoothSeries(extractLandmarkSeries(sorted, lm), fps)));
    return s;
  };
  const timeMs = sorted.map((f) => f.timeMs);
  const lm = setupLandmarks(setup);
  const notes: string[] = [];
  const links: WhipLink[] = [];

  // Hips and shoulders: peak opening speed from the body-turn curves.
  const turn = bodyTurnSeries(sorted, setup, fps, aspect, sm);
  if (turn && turn.reliability !== "none") {
    for (const [id, line] of [["pelvis", turn.pelvis], ["torso", turn.torso]] as const) {
      const i = argMax(line.velocityDps);
      if (i !== null && (line.velocityDps[i] as number) > 0) links.push({ id, label: LABEL[id], peakMs: timeMs[i] as number, peak: line.velocityDps[i] as number });
    }
    if (turn.reliability === "rough") notes.push("The hip and shoulder turn is rough from this side.");
  } else {
    notes.push("The hip and shoulder turn couldn't be seen from this view.");
  }

  // Elbow and hand: peak travel speed, in body heights per second.
  const speedOf = (landmark: number) => speedSeries(sm(landmark), fps, aspect).map((v) => (v === null ? null : v / scale.value));
  const wristSpeed = speedOf(lm.arm.wrist);
  const elbowSpeed = speedOf(lm.arm.elbow);
  for (const [id, speeds] of [["elbow", elbowSpeed], ["wrist", wristSpeed]] as const) {
    const i = argMax(speeds);
    if (i !== null) links.push({ id, label: LABEL[id], peakMs: timeMs[i] as number, peak: speeds[i] as number });
  }
  links.sort((a, b) => CHAIN.indexOf(a.id) - CHAIN.indexOf(b.id));

  const hand = links.find((l) => l.id === "wrist");
  const elbow = links.find((l) => l.id === "elbow");
  const order = orderScore(links.map((l) => l.peakMs));
  const speedUp = hand && elbow ? speedUpScore(hand.peak, elbow.peak) : null;

  // Brake: the hip midpoint's travel speed, peak before the hand peaks vs. at the hand's peak.
  let brake: number | null = null;
  if (hand) {
    const lh = sm(LM.leftHip), rh = sm(LM.rightHip);
    const mid = { x: lh.x.map((v, i) => (v !== null && rh.x[i] != null ? (v + (rh.x[i] as number)) / 2 : null)), y: lh.y.map((v, i) => (v !== null && rh.y[i] != null ? (v + (rh.y[i] as number)) / 2 : null)), timeMs };
    const travel = speedSeries(mid, fps, aspect).map((v) => (v === null ? null : v / scale.value));
    const at = timeMs.findIndex((t) => t >= hand.peakMs);
    if (at > 0) {
      const before = travel.slice(0, at + 1).filter((v): v is number => v !== null);
      const peak = before.length ? Math.max(...before) : 0;
      const around = travel.slice(Math.max(0, at - 1), at + 2).filter((v): v is number => v !== null);
      const atHand = around.length ? around.reduce((s, v) => s + v, 0) / around.length : null;
      if (atHand !== null) brake = brakeScore(peak, atHand);
    }
  }
  if (brake === null) notes.push("Not enough body travel to judge the brake (a standstill throw has little).");
  if (order === null) notes.push("Not every link of the chain could be seen.");

  const parts = [order, speedUp, brake].filter((v): v is number => v !== null);
  const score = parts.length ? Math.round(parts.reduce((s, v) => s + v, 0) / parts.length) : null;
  return { version: WHIP_VERSION, links, order, speedUp, brake, score, cue: whipCue({ order, speedUp, brake }), notes };
}

export interface WhipSummary {
  /** Middle score of the throws that had one (0–100). */
  score: number;
  /** How many throws it comes from. */
  throws: number;
  /** The weakest part's line, taken from the middle of the throws (null when it's fine). */
  cue: string | null;
  /** Each part's middle value, null when no throw had it. */
  order: number | null;
  speedUp: number | null;
  brake: number | null;
}

const middle = (v: number[]): number | null => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};

/** The whip result of a set of throws: the middle of each part, so one odd throw doesn't decide. Null when none was scored. */
export function summariseWhip(results: readonly WhipResult[]): WhipSummary | null {
  const scored = results.filter((r) => r.score !== null);
  if (!scored.length) return null;
  const pick = (k: "order" | "speedUp" | "brake") => middle(scored.map((r) => r[k]).filter((v): v is number => v !== null));
  const order = pick("order"), speedUp = pick("speedUp"), brake = pick("brake");
  return { score: Math.round(middle(scored.map((r) => r.score as number)) as number), throws: scored.length, cue: whipCue({ order, speedUp, brake }), order, speedUp, brake };
}
