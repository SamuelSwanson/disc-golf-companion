import { MIN_RELIABLE_VISIBILITY, type PoseFrame } from "../../../core/pose/types";

/** Pose frame with `frameIndex === index`. Fast path when frames are dense and ordered. */
export function frameAt(frames: readonly PoseFrame[], index: number): PoseFrame | undefined {
  const direct = frames[index];
  if (direct && direct.frameIndex === index) return direct;
  return frames.find((f) => f.frameIndex === index);
}

/** Total frames covered by pose data (max frameIndex + 1). */
export function poseFrameCount(frames: readonly PoseFrame[]): number {
  let max = -1;
  for (const f of frames) if (f.frameIndex > max) max = f.frameIndex;
  return max + 1;
}

/** Body landmarks that matter for throwing analysis (shoulders to feet; face ignored). */
const KEY_LANDMARKS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];

export type FrameQuality = "good" | "partial" | "missing" | "none";

/** good: ≥ 75 % of key landmarks reliably visible; partial: some; missing: no person; none: not analysed. */
export function frameQuality(frame: PoseFrame | undefined): FrameQuality {
  if (!frame) return "none";
  if (!frame.landmarks) return "missing";
  let ok = 0;
  for (const i of KEY_LANDMARKS) if ((frame.landmarks[i]?.visibility ?? 0) >= MIN_RELIABLE_VISIBILITY) ok++;
  const frac = ok / KEY_LANDMARKS.length;
  if (frac >= 0.75) return "good";
  if (frac > 0) return "partial";
  return "missing";
}

export interface QualityRun {
  start: number;
  /** Exclusive. */
  end: number;
  level: FrameQuality;
}

/** Run-length encode per-frame quality for the timeline strip. */
export function qualityRuns(frames: readonly PoseFrame[], frameCount: number): QualityRun[] {
  const byIndex = new Map<number, PoseFrame>();
  for (const f of frames) byIndex.set(f.frameIndex, f);
  const runs: QualityRun[] = [];
  for (let i = 0; i < frameCount; i++) {
    const level = frameQuality(byIndex.get(i));
    const last = runs[runs.length - 1];
    if (last && last.level === level) last.end = i + 1;
    else runs.push({ start: i, end: i + 1, level });
  }
  return runs;
}

// ---------------------------------------------------------------------------------------------
// Time-based pose lookup (keeps the overlay in sync with the picture actually on screen).
//
// PoseFrame.timeMs is recorded by the pose runner as the presented frame's mediaTime
// (requestVideoFrameCallback) — or, when rVFC didn't fire, the seek target, which is always at
// or after the presented frame's timestamp and before the next frame's. So for the frame that
// was presented at media time T, the pose computed from that same picture has
// timeMs ∈ [T, T_next). Pose timestamps earlier than T belong to an earlier picture. The lookup
// therefore takes the first pose frame at or after T (within a small epsilon for float/rounding
// noise), which is the nearest timestamp in the normal case where both are presented times.
// ---------------------------------------------------------------------------------------------

/** Pose frames sorted by recorded time, for binary search. Build once per frames array. */
export interface PoseTimeline {
  /** Pose frames in ascending timeMs order (ties keep ascending frameIndex). */
  frames: readonly PoseFrame[];
  times: readonly number[];
}

export function buildPoseTimeline(frames: readonly PoseFrame[]): PoseTimeline {
  const sorted = frames
    .filter((f) => Number.isFinite(f.timeMs))
    .slice()
    .sort((a, b) => a.timeMs - b.timeMs || a.frameIndex - b.frameIndex);
  return { frames: sorted, times: sorted.map((f) => f.timeMs) };
}

/** First position with times[i] >= t (n when none). */
function lowerBound(times: readonly number[], t: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (times[mid]! < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * matched: the pose is for the picture on screen (draw normally).
 * approx: probably the right pose but the timestamps disagree by more than ~0.6 frame (draw faded).
 * none: no pose frame for this picture (draw nothing rather than a wrong pose).
 */
export type PoseMatchStatus = "matched" | "approx" | "none";

export interface PoseMatch {
  status: PoseMatchStatus;
  /** Pose to draw; undefined when status is "none". */
  frame: PoseFrame | undefined;
  /** Closest candidate considered (also set for "none"; for the sync readout). */
  candidate: PoseFrame | undefined;
  /** candidate.timeMs − video time, ms (null when there is no candidate). */
  deltaMs: number | null;
}

const NO_MATCH: PoseMatch = { status: "none", frame: undefined, candidate: undefined, deltaMs: null };

/** Timestamp noise tolerated as "the same instant": ≤ 1.5 ms and ≤ 20 % of a frame. */
export function sameInstantEpsMs(fps: number): number {
  return Math.min(1.5, 0.2 * (1000 / fps));
}

/** Among pose frames whose time equals times[pos] (within eps), the one closest to `hint`. */
function pickAmongDuplicates(tl: PoseTimeline, pos: number, eps: number, hint: number | undefined): PoseFrame {
  const t0 = tl.times[pos]!;
  let best = tl.frames[pos]!;
  if (hint === undefined) return best;
  for (let i = pos + 1; i < tl.times.length && tl.times[i]! - t0 <= eps; i++) {
    const f = tl.frames[i]!;
    if (Math.abs(f.frameIndex - hint) < Math.abs(best.frameIndex - hint)) best = f;
  }
  return best;
}

function classify(candidate: PoseFrame, deltaMs: number, matchedWithinMs: number, approxWithinMs: number): PoseMatch {
  const d = Math.abs(deltaMs);
  if (d <= matchedWithinMs) return { status: "matched", frame: candidate, candidate, deltaMs };
  if (d <= approxWithinMs) return { status: "approx", frame: candidate, candidate, deltaMs };
  return { status: "none", frame: undefined, candidate, deltaMs };
}

/**
 * Pose for the picture presented at media time `presentedMs` (requestVideoFrameCallback's
 * metadata.mediaTime × 1000). `hintFrame` breaks ties between duplicate timestamps (the same
 * picture analysed twice, e.g. when the confirmed fps is higher than the real frame rate).
 * Matched within 0.6 frame; approx up to 1 frame later (seek-target fallback timestamps).
 */
export function poseAtPresentedTime(tl: PoseTimeline, presentedMs: number, fps: number, hintFrame?: number): PoseMatch {
  const n = tl.times.length;
  if (n === 0 || !Number.isFinite(presentedMs) || !(fps > 0)) return NO_MATCH;
  const interval = 1000 / fps;
  const eps = sameInstantEpsMs(fps);
  const pos = lowerBound(tl.times, presentedMs - eps);
  if (pos >= n) {
    // Every pose is from an earlier picture (video ran past the analysed range).
    const last = tl.frames[n - 1]!;
    return { status: "none", frame: undefined, candidate: last, deltaMs: last.timeMs - presentedMs };
  }
  const candidate = pickAmongDuplicates(tl, pos, eps, hintFrame);
  return classify(candidate, candidate.timeMs - presentedMs, 0.6 * interval, interval);
}

/**
 * Pose for playback-clock time `clockMs` (video.currentTime × 1000, used only when
 * requestVideoFrameCallback is unavailable). The picture on screen is the last one that
 * started at or before the clock, so take the last pose at or before it.
 */
export function poseAtClockTime(tl: PoseTimeline, clockMs: number, fps: number, hintFrame?: number): PoseMatch {
  const n = tl.times.length;
  if (n === 0 || !Number.isFinite(clockMs) || !(fps > 0)) return NO_MATCH;
  const interval = 1000 / fps;
  const eps = sameInstantEpsMs(fps);
  const end = lowerBound(tl.times, clockMs + eps + 1e-9); // first strictly after clock + eps
  if (end === 0) {
    const first = tl.frames[0]!;
    return { status: "none", frame: undefined, candidate: first, deltaMs: first.timeMs - clockMs };
  }
  // Start of the duplicate group containing the last pose ≤ clock.
  const lastT = tl.times[end - 1]!;
  let pos = end - 1;
  while (pos > 0 && lastT - tl.times[pos - 1]! <= eps) pos--;
  const candidate = pickAmongDuplicates(tl, pos, eps, hintFrame);
  // The clock may run up to one frame past the start of the picture on screen.
  return classify(candidate, candidate.timeMs - clockMs, interval + eps, interval + eps);
}

/** What the player knows about the picture on screen (see usePlayback's Presentation). */
export interface PresentedPicture {
  mediaTimeMs: number;
  source: "rvfc" | "seeked" | "clock";
  targetFrame: number;
}

/**
 * Pose to draw for the picture on screen.
 * - rvfc: presented timestamp → time lookup (exact in the normal case).
 * - seeked: paused after seeking to frame N with no frame callback: the player used the same
 *   seek time as the pose runner for frame N, so the picture is pose frame N's picture.
 * - clock: currentTime polled during playback (no rVFC) → last pose at or before it.
 */
export function resolvePresentedPose(tl: PoseTimeline, frames: readonly PoseFrame[], p: PresentedPicture, fps: number): PoseMatch {
  if (p.source === "rvfc") return poseAtPresentedTime(tl, p.mediaTimeMs, fps, p.targetFrame);
  if (p.source === "seeked") {
    const f = frameAt(frames, p.targetFrame);
    if (f) return { status: "matched", frame: f, candidate: f, deltaMs: Number.isFinite(f.timeMs) ? f.timeMs - p.mediaTimeMs : null };
  }
  return poseAtClockTime(tl, p.mediaTimeMs, fps, p.targetFrame);
}
