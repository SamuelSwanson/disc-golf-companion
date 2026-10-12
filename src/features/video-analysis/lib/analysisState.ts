/**
 * Analysis state: setup, confirmed fps, pose frames, events and everything derived from them.
 * Derived results (measurements, coaching) are recomputed inside the reducer whenever an input
 * changes, so the UI can never show stale numbers. Pure apart from calling the core modules.
 */
import { runCoaching } from "../../../core/coaching/engine";
import type { CoachingResult } from "../../../core/coaching/types";
import { detectEventsWithOptions } from "../../../core/events/detect";
import type { DetectedEvent, ThrowEventType } from "../../../core/events/types";
import { computeIntervalsWithOptions, computeMeasurementsWithOptions } from "../../../core/measurements/compute";
import type { Measurement } from "../../../core/measurements/types";
import type { PoseFrame, ThrowSetup } from "../../../core/pose/types";
import { clearedEvent, completeEvents, emptyEvent, isUserOwned, manualEvent, mergeAutoWithUser, retimeEvents } from "./events";

export const DEFAULT_SETUP: ThrowSetup = { style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" };

export interface AnalysisState {
  setup: ThrowSetup;
  /** fps the user confirmed; null until confirmed. */
  fps: number | null;
  frames: PoseFrame[];
  modelUsed: "full" | "heavy" | null;
  /** Video width ÷ height. Needed for correct angles and speeds; null when unknown. */
  aspect: number | null;
  /** Latest automatic detection results (kept so a user override can be reverted). */
  autoEvents: DetectedEvent[];
  /** One entry per THROW_EVENT_TYPES, in order. */
  events: DetectedEvent[];
  /** Posture/joint measurements followed by timing intervals. */
  measurements: Measurement[];
  coaching: CoachingResult | null;
  /** Problems from core modules (shown to the user rather than crashing the page). */
  derivationErrors: string[];
  /** Unsaved user changes. */
  dirty: boolean;
}

export type AnalysisAction =
  | { type: "setSetup"; setup: Partial<ThrowSetup> }
  | { type: "setFps"; fps: number }
  | { type: "setPoseResult"; frames: PoseFrame[]; modelUsed: "full" | "heavy" | null; aspect?: number | null }
  | { type: "setEventFrame"; eventType: ThrowEventType; frame: number }
  | { type: "clearEvent"; eventType: ThrowEventType }
  | { type: "resetEvent"; eventType: ThrowEventType }
  | {
      type: "load";
      setup: ThrowSetup;
      fps: number;
      frames: PoseFrame[];
      events: DetectedEvent[];
      modelUsed: "full" | "heavy" | null;
      aspect?: number | null;
    }
  | { type: "markSaved" }
  | { type: "reset"; setup?: ThrowSetup };

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Auto event detection, never throwing. */
export function safeDetect(
  frames: PoseFrame[],
  setup: ThrowSetup,
  fps: number,
  aspect: number | null = null,
  userEvents: DetectedEvent[] = [],
): { events: DetectedEvent[]; error: string | null } {
  if (frames.length === 0) return { events: [], error: null };
  try {
    // Hand-marked events (e.g. plant) anchor the arm/rotation estimates.
    const manualEvents = userEvents.filter((e) => e.status === "manual" && e.frame != null);
    return { events: detectEventsWithOptions(frames, setup, fps, { aspect: aspect ?? undefined, manualEvents }) ?? [], error: null };
  } catch (e) {
    return { events: [], error: `Automatic event detection failed: ${message(e)}` };
  }
}

export interface Derived {
  measurements: Measurement[];
  coaching: CoachingResult | null;
  errors: string[];
}

/** measurements + intervals → coaching. Each step is isolated so one failure doesn't hide the rest. */
export function deriveResults(frames: PoseFrame[], setup: ThrowSetup, fps: number | null, events: DetectedEvent[], aspect: number | null = null): Derived {
  if (fps == null) return { measurements: [], coaching: null, errors: [] };
  const errors: string[] = [];
  let posture: Measurement[] = [];
  let intervals: Measurement[] = [];
  try {
    posture = computeMeasurementsWithOptions(frames, setup, fps, events, { aspect: aspect ?? undefined }) ?? [];
  } catch (e) {
    errors.push(`Measurements could not be calculated: ${message(e)}`);
  }
  try {
    intervals = computeIntervalsWithOptions(events, fps, { view: setup.view }) ?? [];
  } catch (e) {
    errors.push(`Timing intervals could not be calculated: ${message(e)}`);
  }
  const measurements = [...posture, ...intervals];
  let coaching: CoachingResult | null = null;
  try {
    coaching = runCoaching({ setup, fps, events, measurements });
  } catch (e) {
    errors.push(`Coaching observations could not be generated: ${message(e)}`);
  }
  return { measurements, coaching, errors };
}

function withDerived(state: AnalysisState, extraErrors: string[] = []): AnalysisState {
  const d = deriveResults(state.frames, state.setup, state.fps, state.events, state.aspect);
  return { ...state, measurements: d.measurements, coaching: d.coaching, derivationErrors: [...extraErrors, ...d.errors] };
}

/** Re-run detection after the user changed `events` (keeping everything they own), then re-derive. */
function redetect(state: AnalysisState, events: DetectedEvent[]): AnalysisState {
  if (state.fps == null || state.frames.length === 0) return withDerived({ ...state, events, dirty: true });
  const det = safeDetect(state.frames, state.setup, state.fps, state.aspect, events);
  if (det.error || det.events.length === 0) return withDerived({ ...state, events, dirty: true }, det.error ? [det.error] : []);
  // Types the user just handed back to automatic are not user-owned, so they take the new result.
  return withDerived({ ...state, autoEvents: det.events, events: mergeAutoWithUser(det.events, events), dirty: true });
}

export function initialAnalysisState(setup: ThrowSetup = DEFAULT_SETUP): AnalysisState {
  return {
    setup,
    fps: null,
    frames: [],
    modelUsed: null,
    aspect: null,
    autoEvents: [],
    events: completeEvents([]),
    measurements: [],
    coaching: null,
    derivationErrors: [],
    dirty: false,
  };
}

export function analysisReducer(state: AnalysisState, action: AnalysisAction): AnalysisState {
  switch (action.type) {
    case "setSetup": {
      const setup = { ...state.setup, ...action.setup };
      // Setup changes how events are detected (which side is the plant foot), so re-run detection,
      // keeping anything the user marked by hand.
      const det = state.fps != null ? safeDetect(state.frames, setup, state.fps, state.aspect, state.events) : { events: [], error: null };
      const events = mergeAutoWithUser(det.events, state.events);
      return withDerived({ ...state, setup, autoEvents: det.events, events, dirty: true }, det.error ? [det.error] : []);
    }
    case "setFps": {
      if (!(action.fps > 0) || action.fps === state.fps) return state;
      // Pose frames were sampled at the old rate and no longer line up with frame numbers, so
      // they (and the auto events derived from them) are dropped. User-marked events keep
      // pointing at the same moment in the video.
      const dropPose = state.frames.length > 0;
      const frames: PoseFrame[] = dropPose ? [] : state.frames;
      const base = dropPose ? state.events.map((e) => (isUserOwned(e) ? e : emptyEvent(e.type))) : state.events;
      const events = retimeEvents(base, state.fps, action.fps, frames);
      return withDerived({
        ...state,
        fps: action.fps,
        frames,
        modelUsed: dropPose ? null : state.modelUsed,
        autoEvents: dropPose ? [] : state.autoEvents,
        events,
        dirty: true,
      });
    }
    case "setPoseResult": {
      if (state.fps == null) return state;
      const aspect = action.aspect ?? state.aspect;
      const det = safeDetect(action.frames, state.setup, state.fps, aspect, state.events);
      const events = mergeAutoWithUser(det.events, state.events);
      return withDerived(
        { ...state, frames: action.frames, modelUsed: action.modelUsed, aspect, autoEvents: det.events, events, dirty: true },
        det.error ? [det.error] : [],
      );
    }
    case "setEventFrame": {
      if (state.fps == null) return state;
      const fps = state.fps;
      const marked = state.events.map((e) => (e.type === action.eventType ? manualEvent(action.eventType, action.frame, fps, state.frames) : e));
      // Re-run detection so estimates anchored on this mark (e.g. arm events after plant) update.
      const det = safeDetect(state.frames, state.setup, fps, state.aspect, marked);
      const events = det.events.length ? mergeAutoWithUser(det.events, marked) : marked;
      return withDerived({ ...state, autoEvents: det.events.length ? det.events : state.autoEvents, events, dirty: true }, det.error ? [det.error] : []);
    }
    case "clearEvent": {
      const cleared = state.events.map((e) => (e.type === action.eventType ? clearedEvent(action.eventType) : e));
      return redetect(state, cleared);
    }
    case "resetEvent": {
      const auto = completeEvents(state.autoEvents).find((e) => e.type === action.eventType);
      if (!auto) return state;
      // The cleared/marked flag goes; detection re-runs so estimates anchored on this event
      // (e.g. arm events and full reach-back after plant) follow the automatic value.
      const reverted = state.events.map((e) => (e.type === action.eventType ? auto : e));
      return redetect(state, reverted);
    }
    case "load": {
      const saved = completeEvents(action.events);
      const aspect = action.aspect ?? null;
      const det = safeDetect(action.frames, action.setup, action.fps, aspect, saved);
      // Records saved before an event type existed (e.g. "max-reach-back") get the automatic
      // result for that type instead of a blank.
      const present = new Set(action.events.map((e) => e.type));
      const autoFull = det.events.length ? completeEvents(det.events) : null;
      const events = autoFull ? saved.map((e, i) => (present.has(e.type) ? e : autoFull[i]!)) : saved;
      return withDerived(
        { ...initialAnalysisState(action.setup), fps: action.fps, frames: action.frames, modelUsed: action.modelUsed, aspect, autoEvents: det.events, events },
        det.error ? [det.error] : [],
      );
    }
    case "markSaved":
      return { ...state, dirty: false };
    case "reset":
      return initialAnalysisState(action.setup ?? state.setup);
  }
}

/** Whether an event type has an automatic result that differs from the current one (for "Revert"). */
export function hasAutoAlternative(state: AnalysisState, type: ThrowEventType): boolean {
  const auto = state.autoEvents.find((e) => e.type === type);
  const cur = state.events.find((e) => e.type === type);
  return !!auto && auto.status !== "not-detected" && !!cur && cur.detectorVersion === "manual";
}
