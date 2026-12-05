/** The data shapes of a Guided Session: what the controller holds and the page shows. No behaviour here. */
import type { CheckStatus, LiveCheckState, LiveView, Tempo } from "../../../core/live";
import type { ItemChange, LadderStage, ScoreChange, SessionFocus, SessionScore, ThrowerGuess, ViewGuess } from "../../../core/session";
import type { Handedness, ThrowStyle } from "../../../core/pose/types";
import type { CameraErrorCode } from "../../../video/liveCamera";
import type { TargetSide } from "../../live-coach/lib/controller";
import type { LivePrefs } from "../../live-coach/lib/prefs";
import type { SaveState } from "../../live-coach/lib/persistence";
import type { MeasuredThrow, PosedThrow } from "./analyseThrow";
import type { SessionPrefs } from "./prefs";
import type { SessionView } from "./wording";

export type SessionStage = "intro" | "starting" | "setup" | "throwing" | "analysing" | "talking" | "drill" | "results" | "error";
export type ThrowSet = "before" | "after";

export interface TestThrow {
  /** 0-based attempt number within its set. */
  attempt: number;
  /** The camera view it was filmed from (it's measured and scored for this view). */
  view: SessionView;
  posed: PosedThrow;
  measured: MeasuredThrow;
  guess: ThrowerGuess | null;
  /** Where the phone seemed to be, from the start of the clip (run-up and set-up). */
  viewGuess: ViewGuess | null;
  /** Scored by the "score the last seconds" button rather than the trigger. */
  manual: boolean;
}

export interface PlannedDrill {
  id: string;
  name: string;
  viewIndex: number;
  view: LiveView;
  repTarget: number;
  /** Reps done (when finished or skipped). */
  reps: number;
  status: "todo" | "now" | "done" | "skipped";
}

export interface DrillHud {
  count: number;
  target: number;
  tempo: LadderStage["tempo"];
  checks: LiveCheckState[];
  personVisible: boolean;
  stepCue: string | null;
}

export interface SetPart {
  /** The combined score of both views (core/session/score.ts). */
  score: SessionScore;
  /** Each view's own score (the median of its throws); views without a scored throw are missing. */
  views: Partial<Record<SessionView, SessionScore>>;
  focus: SessionFocus[];
}

export interface SessionResults {
  before: SetPart;
  after: SetPart | null;
  /** Combined score, before → after. */
  change: ScoreChange | null;
  /** Each view's score, before → after (views both sets scored). */
  viewChanges: Partial<Record<SessionView, ScoreChange>>;
  items: ItemChange[];
}

/** A 2-week plan's practice day to run hands-free (issue #57). */
export interface PlanDayInput {
  planId: string;
  /** 1–13. */
  day: number;
  /** The day's tempo, kept for every drill (no slow → game ladder inside a day). */
  tempo: Tempo;
  /** In order, with the plan's rep count for each. */
  drills: readonly { drillId: string; reps: number }[];
}

export interface SessionSnapshot {
  stage: SessionStage;
  /**
   * A plan day (issue #57): no test throws, plan or retest; the day's drills in order at its tempo
   * and rep counts, then the day is ticked off (`saved`). Null in a full Guided Session.
   */
  day: PlanDayInput | null;
  /** Which throws the test-throw stages are collecting. */
  set: ThrowSet;
  error: { code: CameraErrorCode | "model"; message: string } | null;
  /** While starting: opening the camera, then loading the pose models (shown as progress). */
  startStep: "camera" | "models" | null;
  /**
   * The camera stopped mid-session (unplugged, taken by another app, turned off). Everything waits
   * (paused) until `restartCamera()` opens it again.
   */
  cameraLost: boolean;
  /** hidden: the tab is in the background; user: "pause" was asked for. */
  paused: "hidden" | "user" | null;
  /** Hands-free control settings, and what the command listener last heard. */
  control: SessionPrefs & { speechSupported: boolean; micBlocked: boolean; heard: string | null };
  /** The view the test throws are being filmed from now (the current leg's). */
  view: SessionView;
  /** auto: the first test-throw view follows the stance in setup and the throws; user: as picked. */
  viewSource: "auto" | "user";
  /** Each set's views in the order they're filmed (a view the person never turned for is dropped). */
  legs: Record<ThrowSet, SessionView[]>;
  /** Which of the current set's legs is in progress. */
  leg: number;
  /** Which way the person is standing relative to the phone right now. */
  orientation: LiveView;
  style: ThrowStyle;
  handedness: Handedness;
  /** auto: hand and style follow the guess from the throws; user: as picked. */
  playerSource: "auto" | "user";
  /** The latest combined guess (shown so a wrong one can be corrected). */
  guess: ThrowerGuess | null;
  targetSide: TargetSide;
  targetSideSource: "default" | "auto" | "user";
  setup: { text: string; progress: number; framing: string } | null;
  before: TestThrow[];
  after: TestThrow[];
  plan: { focus: SessionFocus[]; drills: PlannedDrill[] } | null;
  drillIndex: number;
  drillHud: DrillHud | null;
  results: SessionResults | null;
  caption: string;
  edge: CheckStatus;
  liveFps: number | null;
  cameraFps: number | null;
  mirrored: boolean;
  videoAspect: number;
  prefs: LivePrefs;
  speechSupported: boolean;
  cameraCount: number;
  startedAt: string;
  /** Whether the finished session was saved to the history (a plan day: ticked off; empty = no reps, so not ticked off). */
  saved: SaveState;
  /** After the plan: waiting a few seconds for the person to pick which drill to start with. */
  choosingDrill: boolean;
  /** Testing aid: the recorded clip played instead of the camera, or null. */
  sourceName: string | null;
  /** While collecting test throws: the faster wrist's speed now and its peak over the last 3 s (body heights / s). */
  diag: { speed: number | null; peak: number | null; threshold: number } | null;
}
