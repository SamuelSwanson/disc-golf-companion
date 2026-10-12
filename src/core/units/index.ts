/**
 * Unit conversions. Pure functions, no DOM/React.
 *
 * Naming: "Mps" = metres per second (never "ms", which means milliseconds in this codebase).
 */

/** Exact by definition: 1 mile = 1609.344 m. */
export const METRES_PER_MILE = 1609.344;
const SECONDS_PER_HOUR = 3600;

// --- Speed ---------------------------------------------------------------

export function mphToKmh(mph: number): number {
  return (mph * METRES_PER_MILE) / 1000;
}
export function kmhToMph(kmh: number): number {
  return (kmh * 1000) / METRES_PER_MILE;
}
export function mphToMps(mph: number): number {
  return (mph * METRES_PER_MILE) / SECONDS_PER_HOUR;
}
export function mpsToMph(mps: number): number {
  return (mps * SECONDS_PER_HOUR) / METRES_PER_MILE;
}
export function kmhToMps(kmh: number): number {
  return (kmh * 1000) / SECONDS_PER_HOUR;
}
export function mpsToKmh(mps: number): number {
  return (mps * SECONDS_PER_HOUR) / 1000;
}

// --- Angles --------------------------------------------------------------

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}
export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

// --- Frames / time -------------------------------------------------------

/** Tolerance so that msToFrame(frameToMs(i)) === i despite floating-point error. */
const FRAME_EPSILON = 1e-6;

/** Throws RangeError unless fps is a finite number > 0. */
export function assertValidFps(fps: number): void {
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new RangeError(`fps must be a finite number greater than 0 (got ${fps})`);
  }
}

/** Duration of one frame in milliseconds. */
export function frameIntervalMs(fps: number): number {
  assertValidFps(fps);
  return 1000 / fps;
}

/** Start time (ms) of frame `frame` (0-based). Frame i covers [i/fps, (i+1)/fps). */
export function frameToMs(frame: number, fps: number): number {
  assertValidFps(fps);
  return (frame * 1000) / fps;
}

/** 0-based index of the frame displayed at time `ms`. Never negative. */
export function msToFrame(ms: number, fps: number): number {
  assertValidFps(fps);
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.max(0, Math.floor((ms * fps) / 1000 + FRAME_EPSILON));
}
