/**
 * Guided Session — guessing where the phone is (side-on, behind, or in front of the player) from
 * how the player stands, so nobody has to pick the camera view.
 *
 * What the views mean here (SESSION_PLACEMENT, drill turn lines in plan.ts):
 * - side: the target line runs across the picture. A backhand player at address shows chest or
 *   back to the phone, a forehand player is closer to edge-on; either way they LOOK AT THE TARGET,
 *   which is off to one side, so the camera sees their head in profile.
 * - rear: the phone is behind the player on the target line. The player looks away from the phone
 *   toward the target, so the camera sees the back of the head.
 * - front: the player faces the phone. Only some drills use it; test throws can't.
 *
 * So the main cue is the HEAD, not the body. Shoulder width on its own can't tell side from rear:
 * a backhand stance looks wide from the side and narrow from behind, a forehand stance the other
 * way round. Cues, per frame:
 * - Head turn: how far the nose sits to one side of the middle of the ears, against how far apart
 *   the ears look. 0 = face (or back of the head) square to the camera, 1 = profile.
 *   Profile → side.
 * - Square head → front or rear, by three votes that each say "facing the phone" or "facing away":
 *   the face (nose and eyes) clearly seen or not; the left/right order of the shoulders (facing
 *   the camera, the person's LEFT shoulder is on the image RIGHT; landmarks are raw camera
 *   coordinates, the selfie preview is only mirrored on screen); and the nose being nearer the
 *   camera than the ears in the pose model's depth (z). The order and depth come from the same
 *   model guess and fail together when it mistakes a back for a front, so the face counts as much.
 * - Front also needs the shoulders to look wide. A face turned to the phone above a narrow,
 *   side-on body is someone looking at the phone, not standing facing it.
 * Lengths are in torso lengths (shoulder midpoint → hip midpoint), which hardly change as the body
 * turns. Frames are combined with medians, and most frames must agree on their own.
 *
 * Pure. Thresholds are hand-picked placeholders, untested on real camera footage.
 */
import { median } from "../live/classify";
import type { LiveView } from "../live/types";
import { LM, type Landmark } from "../pose/types";

export const VIEW_GUESS_PARAMS = {
  /** Head turn at or above this (0 square … 1 profile) = head side-on to the camera (≈ 50° or more). */
  profileMin: 0.6,
  /** Head turn at or below this = head square to the camera (≈ 20° or less). Between the two: unsure. */
  squareMax: 0.35,
  /** Nose and eyes: median visibility at or above this = face seen (facing the phone)… */
  faceSeenMin: 0.8,
  /** …at or below this = face hidden (back to the phone). */
  faceHiddenMax: 0.5,
  /** The shoulders' left/right order only counts when they look at least this wide (torso lengths). */
  orderMinWidth: 0.25,
  /** Nose at least this much nearer (or further) than the ears in the model's depth = facing (away). Torso lengths. */
  noseDepth: 0.05,
  /** Facing the phone needs shoulders at least this wide (torso lengths; square-on ≈ 0.65). */
  frontMinWidth: 0.4,
  /** The head must look at least this big (nose offset + half the ear spread, torso lengths) to judge its turn. */
  minHeadSize: 0.08,
  /** Shoulders and hips must be at least this visible to place the torso. */
  bodyMinVisibility: 0.3,
  /** Share of usable frames whose own answer must match the overall one. */
  agreeShare: 0.7,
  /** Fewest usable frames, and their least share of all frames, to answer at all. */
  minFrames: 8,
  minUsableShare: 0.5,
  /** Test throws: the share of a clip (from its start) used — the run-up and set-up, before the throw turns the head. */
  throwLeadShare: 0.6,
  /** Live: how much camera history one guess looks at… */
  windowMs: 1000,
  /** …and how long the same confident answer must hold before it counts. */
  steadyMs: 1000,
} as const;

export interface ViewGuess {
  view: LiveView;
  /** "high" only when the cues are clear and most frames agree. */
  confidence: "high" | "low";
  /** Plain reasons a guess is low-confidence. */
  doubts: string[];
}

/** One frame's cues (lengths in torso lengths). */
interface ViewCues {
  /** 0 square … 1 profile. */
  headTurn: number;
  /** Median visibility of the nose and eyes. */
  face: number;
  /** Signed shoulder width: + = the person's left shoulder on the image right (facing the camera). */
  order: number;
  /** Nose depth minus ear depth: − = nose nearer the camera. Null when the model gave no depth. */
  depth: number | null;
}

/** Positions are used however faint (from behind the nose is hidden but still placed), only if they're in the picture. */
function placed(l: readonly Landmark[], i: number): Landmark | null {
  const p = l[i];
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? p : null;
}

function frameCues(l: readonly Landmark[] | null, aspect: number): ViewCues | null {
  if (!l || l.length < 33) return null;
  const P = VIEW_GUESS_PARAMS;
  const body = [LM.leftShoulder, LM.rightShoulder, LM.leftHip, LM.rightHip].map((i) => placed(l, i));
  if (body.some((p) => !p || p.visibility < P.bodyMinVisibility)) return null;
  const [ls, rs, lh, rh] = body as Landmark[];
  const torso = Math.hypot(((ls!.x + rs!.x) / 2 - (lh!.x + rh!.x) / 2) * aspect, (ls!.y + rs!.y) / 2 - (lh!.y + rh!.y) / 2);
  if (!(torso > 0)) return null;

  const nose = placed(l, LM.nose), le = placed(l, LM.leftEar), re = placed(l, LM.rightEar);
  if (!nose || !le || !re) return null;
  const earMidX = (le.x + re.x) / 2;
  const off = (Math.abs(nose.x - earMidX) * aspect) / torso;
  const halfSpread = (Math.abs(le.x - re.x) * aspect) / 2 / torso;
  if (off + halfSpread < P.minHeadSize) return null;

  const face = median([LM.nose, LM.leftEye, LM.rightEye].map((i) => l[i]?.visibility ?? 0))!;
  const zs = [nose.z, le.z, re.z];
  const depth = zs.every((z) => Number.isFinite(z)) && zs.some((z) => z !== 0) ? ((nose.z - (le.z + re.z) / 2) * aspect) / torso : null;
  return { headTurn: off / (off + halfSpread), face, order: ((ls!.x - rs!.x) * aspect) / torso, depth };
}

/** The answer from one set of cues (one frame, or the medians of many). */
function decide(c: ViewCues): ViewGuess {
  const P = VIEW_GUESS_PARAMS;
  const doubts: string[] = [];
  if (c.headTurn >= (P.profileMin + P.squareMax) / 2) {
    if (c.headTurn < P.profileMin) doubts.push("Your head was turned only part-way, so I couldn't be sure you were side-on.");
    return { view: "side", confidence: doubts.length ? "low" : "high", doubts };
  }
  if (c.headTurn > P.squareMax) doubts.push("Your head was turned part-way, so I couldn't be sure the phone was straight in front or behind.");
  // +1 = facing the phone, −1 = facing away, 0 = can't tell.
  const votes = [
    c.face >= P.faceSeenMin ? 1 : c.face <= P.faceHiddenMax ? -1 : 0,
    Math.abs(c.order) < P.orderMinWidth ? 0 : Math.sign(c.order),
    c.depth === null || Math.abs(c.depth) < P.noseDepth ? 0 : -Math.sign(c.depth),
  ];
  const sum = votes.reduce((s, v) => s + v, 0);
  const view: LiveView = sum > 0 ? "front" : "rear";
  if (sum === 0) doubts.push("I couldn't tell whether you were facing the phone or had your back to it.");
  else if (votes.includes(1) && votes.includes(-1)) doubts.push("Some signs said you were facing the phone, others that you had your back to it.");
  if (view === "front" && Math.abs(c.order) < P.frontMinWidth) doubts.push("You seemed to be looking at the phone rather than standing facing it.");
  return { view, confidence: doubts.length ? "low" : "high", doubts };
}

/**
 * The camera view from a run of frames where the person stands (or sets up) the way they throw.
 * Null when too few frames show the head and torso clearly.
 */
export function guessView(frames: readonly (readonly Landmark[] | null)[], aspect: number): ViewGuess | null {
  const P = VIEW_GUESS_PARAMS;
  const cues = frames.map((l) => frameCues(l, aspect)).filter((c): c is ViewCues => c !== null);
  if (cues.length < P.minFrames || cues.length < frames.length * P.minUsableShare) return null;
  const depths = cues.map((c) => c.depth).filter((d): d is number => d !== null);
  const typical: ViewCues = {
    headTurn: median(cues.map((c) => c.headTurn))!,
    face: median(cues.map((c) => c.face))!,
    order: median(cues.map((c) => c.order))!,
    depth: depths.length * 2 >= cues.length ? median(depths) : null,
  };
  const g = decide(typical);
  const agree = cues.filter((c) => decide(c).view === g.view).length / cues.length;
  const doubts = [...g.doubts];
  if (agree < P.agreeShare) doubts.push("You moved around too much for me to be sure.");
  return { view: g.view, confidence: doubts.length ? "low" : "high", doubts };
}

/** One test throw: the start of the clip (run-up and set-up, while the head is on the target). */
export function guessViewFromThrow(frames: readonly { landmarks: Landmark[] | null }[], aspect: number): ViewGuess | null {
  const lead = frames.slice(0, Math.max(1, Math.round(frames.length * VIEW_GUESS_PARAMS.throwLeadShare)));
  return guessView(lead.map((f) => f.landmarks), aspect);
}

/**
 * One answer from several test throws: the most common view; confident only when more than half
 * agree and at least `minSure` of them were confident on their own.
 */
export function combineViewGuesses(guesses: readonly (ViewGuess | null)[], minSure = 1): ViewGuess | null {
  const gs = guesses.filter((g): g is ViewGuess => g !== null);
  if (gs.length === 0) return null;
  const count = (v: LiveView) => gs.filter((g) => g.view === v).length;
  const sure = (v: LiveView) => gs.filter((g) => g.view === v && g.confidence === "high").length;
  const view = (["side", "rear", "front"] as const).reduce((a, b) => (count(b) > count(a) || (count(b) === count(a) && sure(b) > sure(a)) ? b : a));
  const ok = count(view) * 2 > gs.length && sure(view) >= minSure;
  return { view, confidence: ok ? "high" : "low", doubts: ok ? [] : [...new Set(gs.flatMap((g) => g.doubts))] };
}

export interface ViewWatch {
  /** The guess from the last `windowMs` of frames (null until there's enough). */
  guess: ViewGuess | null;
  /** A confident view that has held for `steadyMs`, else null. */
  steady: LiveView | null;
}

/** Live: guesses the view from the last second of poses and reports it once it has held steady. */
export class ViewTracker {
  private buf: { t: number; l: Landmark[] | null }[] = [];
  private held: { view: LiveView; since: number } | null = null;

  constructor(private aspect: number) {}

  setAspect(aspect: number): void {
    this.aspect = aspect;
  }

  step(l: Landmark[] | null, t: number): ViewWatch {
    const P = VIEW_GUESS_PARAMS;
    this.buf.push({ t, l });
    while (this.buf.length > 0 && t - this.buf[0]!.t > P.windowMs) this.buf.shift();
    // Wait for (nearly) a full window, so a guess never rests on a moment.
    const guess = t - this.buf[0]!.t >= P.windowMs * 0.8 ? guessView(this.buf.map((f) => f.l), this.aspect) : null;
    if (guess?.confidence !== "high") this.held = null;
    else if (this.held?.view !== guess.view) this.held = { view: guess.view, since: t };
    return { guess, steady: this.held && t - this.held.since >= P.steadyMs ? this.held.view : null };
  }

  /** Start over (a new setup, or after a pause). */
  reset(): void {
    this.buf = [];
    this.held = null;
  }
}
