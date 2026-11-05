/**
 * Runs a whole Guided Session in the browser (issues #48–#50). The phone stays put; the voice
 * leads, and the person only looks at the screen at the end.
 *
 *   setup → 3 test throws from one view → turn → setup → 3 from the other ("before") →
 *   plan (score, what to work on, drills) →
 *   for each drill: turn if needed → setup → brief → reps, slow → medium → game speed →
 *   3 + 3 retest throws the same way ("after") → before/after results.
 *
 * A 2-week plan's practice day (issue #57, setPlanDay) uses only the drill part: the day's drills in
 * order (setup → brief → reps at the day's tempo and the plan's rep count), then the day is ticked
 * off (finishDay). Every drill's how-to is read out before its reps; "next" skips it.
 *
 * Each set of test throws has a "leg" per camera view (side, rear). The first leg is the view the
 * person already stands in; if they never turn for the second, it's skipped and the session
 * carries on with what was scored. The retest repeats the views the first set scored.
 *
 * Test throws: a live wrist-speed trigger spots each throw; the buffered camera frames around it
 * get the full pose model once (poseThrow), then are measured and scored (measureThrow). The
 * throwing hand, style and target side are guessed from the throws (#49) and every throw is
 * re-measured when that guess, or the person's own choice, changes. The camera view is worked out
 * the same way: from the stance during setup (viewGuess), then checked on each throw's run-up.
 *
 * Per-frame state lives outside React like the Live Coach controller; the page subscribes to a
 * snapshot.
 */
import {
  CueThrottler,
  estimateSpeechMs,
  FpsMeter,
  initialLiveModel,
  isLiveCheck,
  LiveViewEngine,
  SetupTracker,
  viewFraming,
  FRAMING_TEXT,
  type CheckStatus,
  type CueRequest,
  type LiveCheckState,
  type LiveContext,
  type LiveView,
  type SetupState,
  type Tempo,
} from "../../../core/live";
import { facing as facingOf } from "../../../core/live/setup";
import { getThrowSides } from "../../../core/pose/sides";
import type { Handedness, Landmark, ThrowSetup, ThrowStyle } from "../../../core/pose/types";
import {
  combineFindings,
  combineGuesses,
  NOT_TECHNIQUE_RULES,
  HandRaiseGesture,
  parseCommand,
  type SessionCommand,
  compareItems,
  compareSets,
  guessThrower,
  pickDrillView,
  planDrills,
  setScore,
  tempoLadder,
  ThrowTrigger,
  THROW_TRIGGER_PARAMS,
  THROW_CLIP_PARAMS,
  MAX_THROW_CLIP_MS,
  clipWindow,
  turnLine,
  combineViewGuesses,
  guessViewFromThrow,
  ViewTracker,
  type ViewGuess,
  type ItemChange,
  type LadderStage,
  type ScoreChange,
  type SessionFocus,
  type SessionScore,
  type SetScore,
  type ThrowDetection,
  type ThrowerGuess,
} from "../../../core/session";
import { getDrill } from "../../../content/drills";
import type { Drill } from "../../../content/schema";
import { initFirstAvailable, type PoseDetector } from "../../../video/detector";
import { FrameRing } from "../../../video/frameRing";
import { cameraErrorFrom, countCameras, LivePoseDetector, openCamera, stopStream, streamFacing, type CameraErrorCode, type CameraFacing } from "../../../video/liveCamera";
import { MainThreadPoseDetector } from "../../../video/mainThreadDetector";
import { WorkerPoseDetector } from "../../../video/workerDetector";
import { sideFromDir, targetDirFromSide, type TargetSide } from "../../live-coach/lib/controller";
import { drawOverlay } from "../../live-coach/lib/drawOverlay";
import { arcLandmarks } from "../../live-coach/lib/overlayMath";
import { loadPrefs, savePrefs, type LivePrefs, type ModelPref } from "../../live-coach/lib/prefs";
import { Voice, type VoicePrefs } from "../../live-coach/lib/voice";
import { formatValue } from "../../live-coach/lib/wording";
import { measureThrow, poseThrow, type MeasuredThrow, type PosedThrow } from "./analyseThrow";
import { createCommandListener } from "./listener";
import { isNativeApp, keepScreenOn } from "../../../platform/native";
import { loadSessionPrefs, saveSessionPrefs, type SessionPrefs } from "./prefs";
import { saveSession } from "./persistence";
import { buildReport, type SessionLogEntry, type SessionLogKind, type SessionReport } from "./report";
import type { SaveState } from "../../live-coach/lib/persistence";
import { newId } from "../../../data/backup/backup";
import { finishPlanDay } from "../../../data/repositories/plans";
import type { PlanDaySummary } from "../../../data/types";
import {
  briefLines,
  DAY_START,
  dayDoneLine,
  dayDrillLine,
  goLine,
  LAST_TWO,
  drillChoiceLine,
  facingPhoneLine,
  legDoneLine,
  legsPlan,
  line,
  otherView,
  playerWords,
  scoreWithViews,
  shown,
  skipViewLine,
  throwCall,
  throwPrompt,
  VIEW_FROM,
  SESSION_PLACEMENT,
  SESSION_PLACEMENT_AUTO,
  SESSION_PLACEMENT_SAY,
  sessionSetupText,
  throwFeedback,
  throwWord,
  viewFromThrowsLine,
  viewSeenLine,
  type SessionView,
  type Spoken,
} from "./wording";

/** Scored test throws per camera view: a test set is this many side-on, then as many from behind (or the other way round). */
export const TEST_THROWS = 3;
/** The views every test set is filmed from. The phone never moves: the person turns between them. */
export const TEST_VIEWS: readonly SessionView[] = ["side", "rear"];
/** Give up on a view after this many tries (unscorable throws don't count toward the 3). */
export const MAX_ATTEMPTS = 6;
/** How much camera history is kept while test throws are collected: the longest clip (clipWindow) plus a margin. */
export const RING_KEEP_MS = MAX_THROW_CLIP_MS + 500;
/** Recognition results can arrive this long after the speech they heard. */
export const ECHO_GRACE_MS = 1500;
/** After the plan (spoken commands on): how long to wait for "drill two" before starting drill one. */
export const DRILL_CHOICE_MS = 6000;
/** Setup waits this long for a turn the coach asked for, then carries on anyway (the guess may be wrong). */
export const TURN_WAIT_MS = 8000;
/** After the setup's own instructions, how long the person gets to turn before a stance that doesn't match is pointed out. */
export const TURN_GRACE_MS = 3000;
/** Auto view: once setup is otherwise done, it waits this long for the stance to show the view (else the throws decide). */
export const VIEW_SETTLE_MS = 4000;
/** Said on resume when nothing was interrupted (not "carry on": that's a command). */
const BACK_TO_IT = "Back to it.";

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

/** What the setup stage is preparing for. */
type SetupFor = { kind: "throws" } | { kind: "drill"; index: number };

function isMobile(): boolean {
  const uad = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uad?.mobile !== undefined) return uad.mobile;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Each throw's score with the view it was filmed from, for the set scores. */
function viewThrows(ts: readonly TestThrow[]) {
  return ts.map((t) => ({ view: t.view, score: t.measured.score }));
}

/** The one thing worth saying about a throw: its top technique observation, if any. */
function topNote(t: TestThrow): string | null {
  return t.measured.coaching?.observations.find((o) => !NOT_TECHNIQUE_RULES.includes(o.ruleId))?.title ?? null;
}

export class GuidedSessionController {
  private snap: SessionSnapshot;
  private listeners = new Set<() => void>();
  private voice = new Voice();
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private stream: MediaStream | null = null;
  private live: LivePoseDetector | null = null;
  private analyser: PoseDetector | null = null;
  /** Long enough to find a throw a few seconds after it ("you missed it"); 480 px wide keeps it ≈ 140 MB at 60 fps. */
  private ring = new FrameRing({ keepMs: RING_KEEP_MS, maxWidth: 480 });
  private trigger: ThrowTrigger | null = null;
  private setupTracker: SetupTracker | null = null;
  private setupFor: SetupFor = { kind: "throws" };
  private throttler = new CueThrottler({ minGapMs: 1500, keyCooldownMs: 8000 });
  private engine: LiveViewEngine | null = null;
  private ladder: LadderStage[] = [];
  private ladderIndex = 0;
  private completingSince: number | null = null;
  private fps = new FpsMeter();
  private raf = 0;
  private lastHud = 0;
  /** Tries in the current leg (for MAX_ATTEMPTS), and in the whole set (to number the throws). */
  private attempts = 0;
  private setAttempts = 0;
  /** Index into the current set's throws where the current leg's throws start. */
  private legStart = 0;
  private analyses = 0;
  private announced: string | null = null;
  private wakeLock: { release(): Promise<void> } | null = null;
  private disposed = false;
  private token = 0;
  /**
   * The spoken step in progress, restarted after a pause (cancelling speech drops its "done").
   * `caption`: the whole step's on-screen text. `brief`: a drill's how-to before its reps ("next" skips it).
   */
  private chain: { lines: Spoken[]; k: number; then?: () => void; caption: string; brief: boolean } | null = null;
  /** The last line the voice said (for "repeat"). */
  private lastSaid = "";
  private listener = createCommandListener((text) => this.onHeard(text), isNativeApp());
  private gesture = new HandRaiseGesture(16 / 9);
  /** Where the gesture is listening; a raise must be held within one stage. */
  private gestureStage: string | null = null;
  /** What the coach said lately, to ignore its own voice coming back through the microphone. */
  private recentSpeech: string[] = [];
  /** When the coach's current speech ends (an estimate until it really ends). */
  private speechEndsAt = 0;
  private playerPicked = false;
  /** Where the phone is, from the stance during setup. */
  private viewTracker = new ViewTracker(16 / 9);
  /** This setup: the steady stance view (null = not clear), and when the setup's own instructions ended. */
  private stance: LiveView | null = null;
  private instructedAt: number | null = null;
  /** This setup: a turn was asked for (once per setup), and until when setup waits for it. */
  private turnAsked = false;
  private holdUntil = 0;
  /** This setup (test throws, auto view): the stance showed the view; when setup was otherwise ready. */
  private viewSettled = false;
  private readyAt: number | null = null;
  /** Said with the first throw ("Side on. Throw one."): the view, said once a session. */
  private viewLine: Spoken | null = null;
  private viewAnnounced = false;
  /** The view came from a steady stance: the throws must then agree twice to change it. */
  private viewFromStance = false;
  private choiceTimer: ReturnType<typeof setTimeout> | null = null;
  private choiceOnResume = false;
  /** The page shows the diagnostics strip: update it 10 times a second (otherwise twice). */
  private diagnostics = false;
  /** The drill run most recently (for "one more" after it ended). */
  private lastDrillIndex = -1;
  /** Drills whose safety line was said this session (once each). */
  private safetySaid = new Set<string>();
  private sourceFile: File | null = null;
  private fileUrl: string | null = null;
  private liveModel: string | null = null;
  private t0 = 0;
  private logEntries: SessionLogEntry[] = [];
  private speedTrace: [number, number][] = [];
  private lastPrimary: string | null = null;
  /** History id for this session (re-saves overwrite the same entry). */
  private savedId = newId();

  constructor() {
    const prefs = loadPrefs();
    this.snap = {
      stage: "intro",
      day: null,
      set: "before",
      error: null,
      startStep: null,
      cameraLost: false,
      paused: null,
      control: { ...loadSessionPrefs(), speechSupported: this.listener.supported, micBlocked: false, heard: null },
      view: "side",
      viewSource: "auto",
      legs: { before: [...TEST_VIEWS], after: [] },
      leg: 0,
      orientation: "side",
      style: "backhand",
      handedness: "right",
      playerSource: "auto",
      guess: null,
      targetSide: "right",
      targetSideSource: "default",
      setup: null,
      before: [],
      after: [],
      plan: null,
      drillIndex: -1,
      drillHud: null,
      results: null,
      caption: "",
      edge: "unknown",
      liveFps: null,
      cameraFps: null,
      mirrored: prefs.facing === "user",
      videoAspect: 16 / 9,
      prefs,
      speechSupported: this.voice.supported,
      cameraCount: 0,
      startedAt: "",
      saved: "pending",
      sourceName: null,
      diag: null,
      choosingDrill: false,
    };
    this.applyPlayer("backhand", "right");
  }

  activate(): void {
    this.disposed = false;
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  // ---------- store ----------
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = (): SessionSnapshot => this.snap;

  /** The id this session is saved under in the history. */
  get sessionId(): string {
    return this.savedId;
  }
  private set(patch: Partial<SessionSnapshot>): void {
    if (patch.stage && patch.stage !== this.snap.stage) this.log("stage", patch.stage);
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  // ---------- session report ----------
  private log(kind: SessionLogKind, detail: string): void {
    if (this.logEntries.length >= 5000) return;
    this.logEntries.push({ t: Math.round(performance.now() - this.t0), kind, detail });
  }

  /** Everything needed to tune the session from what really happened (see report.ts). */
  report(): SessionReport {
    return buildReport(this.snap, {
      log: this.logEntries,
      wristSpeed: this.speedTrace,
      liveModel: this.live?.model ?? this.liveModel,
      source: this.sourceFile ? { kind: "file", name: this.sourceFile.name } : { kind: "camera" },
      createdAt: new Date().toISOString(),
    });
  }

  /** The page opened or closed the diagnostics strip. */
  setDiagnostics(on: boolean): void {
    this.diagnostics = on;
    if (!on) this.set({ diag: null });
  }

  // ---------- source ----------
  /** Testing aid: run the session on a recorded clip instead of the camera (null = camera). */
  setSourceFile(file: File | null): void {
    if (this.snap.stage !== "intro") return;
    this.sourceFile = file;
    this.set({ sourceName: file?.name ?? null });
  }

  // ---------- configuration ----------
  /** Run a 2-week plan's practice day instead of a full session (set before start). */
  setPlanDay(day: PlanDayInput | null): void {
    if (this.snap.stage === "intro") this.set({ day });
  }

  /**
   * The starting hand and style, before the session. `fromUser`: picked on the intro screen;
   * otherwise from Settings, which is ignored once the person has picked.
   */
  setDefaults(style: ThrowStyle, handedness: Handedness, fromUser = false): void {
    if (this.snap.stage !== "intro" || (!fromUser && this.playerPicked)) return;
    if (fromUser) this.playerPicked = true;
    this.applyPlayer(style, handedness);
  }

  /** The person picked hand / style themselves: stop guessing, and re-measure any throws. */
  setPlayer(style: ThrowStyle, handedness: Handedness): void {
    this.playerPicked = true;
    this.set({ playerSource: "user" });
    this.applyPlayer(style, handedness);
    this.remeasureAll();
  }

  /** Let the throws decide hand and style again. */
  setAutoPlayer(on: boolean): void {
    this.set({ playerSource: on ? "auto" : "user" });
    if (on) this.adoptGuess();
  }

  private applyPlayer(style: ThrowStyle, handedness: Handedness): void {
    this.set({ style, handedness });
    // Side-on, facing the phone, the plant-foot side leads toward the target.
    if (this.snap.targetSideSource === "default") this.set({ targetSide: getThrowSides(style, handedness).plantFoot });
  }

  /**
   * The person picked the view to start the test throws in (the other comes second): stop working
   * it out, and re-measure the first view's throws.
   */
  setView(view: SessionView): void {
    if (this.snap.stage !== "intro" && (this.snap.set !== "before" || this.snap.plan || this.snap.leg !== 0)) return;
    this.set({ viewSource: "user" });
    if (view === this.snap.view) return;
    this.applyView(view);
    this.adoptGuess();
  }

  /** Let the stance and the throws decide the view again. */
  setAutoView(on: boolean): void {
    this.set({ viewSource: on ? "auto" : "user" });
  }

  /**
   * A new view for the first leg of the test throws (the other view comes second). Only the first
   * leg's throws were filmed in the view being corrected: they take the new view, and their hand /
   * style guess (which depends on the view) is redone; the caller then runs adoptGuess, which
   * re-measures them.
   */
  private applyView(view: SessionView): void {
    this.log("setup", `view: ${view} (${this.snap.viewSource})`);
    const aspect = this.snap.videoAspect;
    const relabel = (ts: TestThrow[]) => ts.map((t) => ({ ...t, view, guess: guessThrower(t.posed.frames, view, aspect) }));
    this.set({ view, orientation: view, legs: { before: [view, otherView(view)], after: [] }, before: relabel(this.snap.before) });
    this.setupTracker?.setContext(this.setupContext());
  }

  setTargetSide(side: TargetSide): void {
    this.set({ targetSide: side, targetSideSource: "user" });
    this.setupTracker?.setContext(this.setupContext());
  }

  setVoicePrefs(p: Partial<VoicePrefs>): void {
    const prefs = { ...this.snap.prefs, voice: { ...this.snap.prefs.voice, ...p } };
    savePrefs(prefs);
    if (p.muted) this.voice.cancel();
    this.throttler.rate = prefs.voice.rate;
    if (this.engine) this.engine.throttler.rate = prefs.voice.rate;
    this.set({ prefs });
  }

  setModelPref(model: ModelPref): void {
    const prefs = { ...this.snap.prefs, model };
    savePrefs(prefs);
    this.set({ prefs });
  }

  setFacing(facing: CameraFacing): void {
    const prefs = { ...this.snap.prefs, facing };
    savePrefs(prefs);
    this.set({ prefs, mirrored: facing === "user" });
  }

  /** Hands-free settings. Spoken commands start or stop listening straight away during a session. */
  setControl(p: Partial<SessionPrefs>): void {
    const c = { ...this.snap.control, ...p };
    saveSessionPrefs({ voiceCommands: c.voiceCommands, gesture: c.gesture });
    this.set({ control: c });
    if (p.voiceCommands !== undefined) this.syncListener();
  }

  private syncListener(): void {
    // Listening while the session runs on the camera or on a video file (testing).
    const on = this.snap.control.voiceCommands && (this.stream !== null || this.fileUrl !== null) && this.snap.paused !== "hidden";
    if (on) this.listener.start();
    else this.listener.stop();
  }

  attach(video: HTMLVideoElement | null, canvas: HTMLCanvasElement | null): void {
    this.video = video;
    this.canvas = canvas;
    if (video && this.stream && video.srcObject !== this.stream) {
      video.srcObject = this.stream;
      void video.play().catch(() => undefined);
    }
  }

  /** The analysis setup for one test throw: its own view, and its own target direction when it was guessed. */
  throwSetup(t?: Pick<TestThrow, "guess" | "view"> | null): ThrowSetup {
    const s = this.snap;
    const view = t?.view ?? s.view;
    const side = s.targetSideSource !== "user" && t?.guess && t.guess.targetDirection !== "away-from-camera" ? t.guess.targetDirection : null;
    const dir = targetDirFromSide(s.targetSide);
    return {
      style: s.style,
      handedness: s.handedness,
      view,
      targetDirection: view === "rear" ? "away-from-camera" : (side ?? (dir === 1 ? "image-right" : "image-left")),
    };
  }

  // ---------- lifecycle ----------
  /** Must be called from a tap/click (unlocks speech). */
  async start(): Promise<void> {
    this.voice.unlock();
    // Reset the report first, so it keeps the "starting" stage and times it from here.
    this.t0 = performance.now();
    this.logEntries = [];
    this.speedTrace = [];
    this.set({
      stage: "starting",
      startStep: "camera",
      cameraLost: false,
      error: null,
      before: [],
      after: [],
      plan: null,
      results: null,
      set: "before",
      legs: { before: [this.snap.view, otherView(this.snap.view)], after: [] },
      leg: 0,
      startedAt: new Date().toISOString(),
      orientation: this.snap.view,
    });
    this.attempts = 0;
    this.setAttempts = 0;
    this.legStart = 0;
    this.viewAnnounced = false;
    this.viewFromStance = false;
    this.safetySaid.clear();
    try {
      if (this.sourceFile) await this.openFile(this.sourceFile);
      else await this.openStream(this.snap.prefs.facing);
    } catch (e) {
      const err = cameraErrorFrom(e);
      this.set({ stage: "error", startStep: null, error: { code: err.code, message: err.message } });
      return;
    }
    this.set({ startStep: "models" });
    const pref = this.snap.prefs.model;
    const liveModel =
      pref !== "auto" ? pref : initialLiveModel({ mobile: isMobile(), hardwareConcurrency: navigator.hardwareConcurrency, deviceMemoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory });
    this.liveModel = liveModel;
    try {
      const live = new LivePoseDetector(liveModel);
      // A plan day has no test throws to analyse: the live model is all it needs.
      const [, analyser] = await Promise.all([
        live.init(),
        this.snap.day
          ? null
          : initFirstAvailable([() => new WorkerPoseDetector({ model: "full" }), () => new MainThreadPoseDetector({ model: "full" })], undefined, (e) =>
              console.warn("[session] analysis worker unavailable, falling back to main thread:", e),
            ),
      ]);
      this.live = live;
      this.analyser = analyser?.detector ?? null;
    } catch (e) {
      this.releaseDevices();
      this.set({ stage: "error", startStep: null, error: { code: "model", message: e instanceof Error ? e.message : String(e) } });
      return;
    }
    if (this.disposed) return this.releaseDevices();
    this.set({ startStep: null });
    void this.requestWakeLock();
    this.set({ cameraCount: await countCameras() });
    this.gesture.setAspect(this.snap.videoAspect);
    this.syncListener();
    if (this.snap.day) this.beginDay();
    else this.beginThrowSetup();
    this.loop();
  }

  private async openStream(facing: CameraFacing): Promise<void> {
    stopStream(this.stream);
    this.stream = await openCamera(facing, { frameRate: 60 });
    // Our own stop() doesn't fire "ended": this is the camera going away by itself.
    this.stream.getVideoTracks()[0]?.addEventListener("ended", this.onCameraEnded, { once: true });
    const actual = streamFacing(this.stream, facing);
    const v = this.video;
    if (v) {
      v.srcObject = this.stream;
      v.muted = true;
      v.playsInline = true;
      await v.play().catch(() => undefined);
      await new Promise<void>((resolve) => {
        if (v.videoWidth > 0) return resolve();
        v.addEventListener("loadedmetadata", () => resolve(), { once: true });
        setTimeout(resolve, 3000);
      });
    }
    const cameraFps = this.stream.getVideoTracks()[0]?.getSettings?.().frameRate ?? null;
    this.set({ mirrored: actual === "user", videoAspect: v && v.videoWidth > 0 ? v.videoWidth / v.videoHeight : 16 / 9, cameraFps });
  }

  /** Plays a recorded clip (looped) in place of the camera. Normal-speed clips only. */
  private async openFile(file: File): Promise<void> {
    const v = this.video;
    if (!v) throw new Error("No video element to play the file in.");
    if (this.fileUrl) URL.revokeObjectURL(this.fileUrl);
    this.fileUrl = URL.createObjectURL(file);
    v.srcObject = null;
    v.src = this.fileUrl;
    v.loop = true;
    v.muted = true;
    v.playsInline = true;
    await new Promise<void>((resolve, reject) => {
      if (v.readyState >= 1) return resolve();
      v.addEventListener("loadedmetadata", () => resolve(), { once: true });
      v.addEventListener("error", () => reject(new Error("This video file can't be played in this browser.")), { once: true });
    });
    await v.play().catch(() => undefined);
    this.set({ mirrored: false, videoAspect: v.videoWidth > 0 ? v.videoWidth / v.videoHeight : 16 / 9, cameraFps: null });
  }

  /** Testing aid: score the last few seconds now (when the automatic trigger missed a throw). */
  scoreLastSeconds(): void {
    if (this.snap.stage !== "throwing") return;
    // Spoken requests arrive a second or two after the throw: score the fastest wrist moment
    // that still has its run-up in the buffer, else simply the latest seconds.
    const now = performance.now();
    const found = this.trigger?.fastestBetween(now - RING_KEEP_MS + THROW_CLIP_PARAMS.manualBeforeMs, now - THROW_CLIP_PARAMS.manualAfterMs) ?? null;
    const peakT = found ?? now - THROW_CLIP_PARAMS.manualAfterMs;
    const peak = found === null ? null : this.trigger?.peakSpeedBetween(found - 1, found + 1);
    this.log("command", `missed throw: scoring ${Math.round(now - peakT)} ms ago${peak != null ? ` (wrist peaked at ${peak.toFixed(1)} body heights/s)` : ""}`);
    void this.onThrow({ peakT, wrist: "right", peakBhPerS: 0 }, true);
  }

  /** "Next drill": end this drill now (also skips a drill still being set up). */
  nextDrill(): void {
    if (this.snap.plan?.drills[this.snap.drillIndex]?.status !== "now" || this.snap.set === "after") return;
    if (this.snap.stage === "drill" || this.snap.stage === "setup" || this.snap.stage === "talking") this.endDrill((this.engine?.count ?? 0) === 0);
  }

  /** Skip whatever is left before the retest (drills), or end the session from the test throws. */
  finishNow(): void {
    const s = this.snap;
    if (s.stage === "intro" || s.stage === "results" || s.stage === "error" || s.stage === "starting") return;
    // Leave any pause, or the next spoken step would wait for Resume.
    if (s.paused === "user") this.set({ paused: null });
    if (s.day) {
      this.closeCurrentDrill();
      return this.finishDay();
    }
    if (s.set === "before" && s.plan === null) return this.complete();
    if (s.set === "before") {
      this.cancelChoice();
      this.closeCurrentDrill();
      return this.beginRetest();
    }
    this.complete();
  }

  dispose(): void {
    this.disposed = true;
    this.cancelChoice();
    this.token++;
    this.chain = null;
    cancelAnimationFrame(this.raf);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.voice.dispose();
    this.releaseDevices();
    if (this.snap.stage !== "intro" && this.snap.stage !== "results") this.set({ stage: "intro", setup: null });
  }

  private releaseDevices(): void {
    this.listener.stop();
    this.ring.dispose();
    this.live?.close();
    this.live = null;
    this.analyser?.close();
    this.analyser = null;
    stopStream(this.stream);
    this.stream = null;
    if (this.fileUrl) {
      this.video?.pause();
      URL.revokeObjectURL(this.fileUrl);
      this.fileUrl = null;
    }
    void this.wakeLock?.release().catch(() => undefined);
    this.wakeLock = null;
  }

  private onVisibility = (): void => {
    if (document.hidden) {
      if (this.snap.paused === "hidden") return;
      this.hold("hidden");
      this.syncListener();
    } else if (this.snap.paused === "hidden") {
      void this.requestWakeLock();
      this.carryOn(BACK_TO_IT);
      this.syncListener();
    }
  };

  /** "Pause": everything waits, the camera stays on. */
  pause(): void {
    if (this.snap.paused || !this.isRunning()) return;
    this.hold("user");
    this.say(line("Paused.", "Paused. Say carry on, or tap Resume, when you're ready."));
  }

  resume(): void {
    if (this.snap.paused === "user") this.carryOn(BACK_TO_IT);
  }

  /** The camera stopped by itself mid-session: everything waits, quietly, until it's back. */
  private onCameraEnded = (): void => {
    if (this.disposed || !this.isRunning()) return;
    this.log("warn", "camera stopped");
    if (!this.snap.paused) this.hold("user");
    this.set({ cameraLost: true });
  };

  /** Must be called from a tap: opens the camera again after it stopped, and carries on where it was. */
  async restartCamera(): Promise<void> {
    if (!this.snap.cameraLost) return;
    try {
      await this.openStream(this.snap.prefs.facing);
    } catch (e) {
      this.log("warn", `camera didn't come back: ${cameraErrorFrom(e).message}`);
      return;
    }
    this.set({ cameraLost: false });
    if (this.snap.paused) this.carryOn(BACK_TO_IT);
  }

  private isRunning(): boolean {
    return ["setup", "throwing", "analysing", "talking", "drill"].includes(this.snap.stage);
  }

  private hold(reason: "hidden" | "user"): void {
    // Waiting for a drill pick: stop the countdown too, and offer the pick again on resume.
    if (this.choiceTimer) {
      this.cancelChoice();
      this.choiceOnResume = true;
    }
    this.set({ paused: reason });
    this.voice.cancel();
    this.throttler.clearQueue();
    this.engine?.throttler.clearQueue();
    this.trigger?.reset();
  }

  /** Leave a pause: restart the interrupted spoken step, or just say `back`. */
  private carryOn(back: string): void {
    // No camera: stay paused until restartCamera() (a tap) brings it back.
    if (this.snap.cameraLost) return;
    this.set({ paused: null });
    this.trigger?.reset();
    const c = this.chain;
    if (c) this.sayAll(c.lines.slice(c.k), c.then, c.caption, c.brief);
    else if (this.choiceOnResume) {
      this.choiceOnResume = false;
      this.sayAll([drillChoiceLine(this.snap.plan?.drills.length ?? 0)], () => this.awaitDrillChoice());
    } else this.say(back);
  }

  // ---------- hands-free commands ----------
  private onHeard(text: string): void {
    const norm = (x: string) => x.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
    const heard = norm(text);
    if (!heard) return;
    // Our own voice coming back through the microphone (no earbuds): text the coach just said
    // (recognition can join several lines into one result). Longer phrases are always ignored;
    // short ones only while the coach speaks or just after (recognition results arrive late).
    // A person answering a prompt ("say carry on") is heard after that: by the time they've
    // reacted, spoken and the result has arrived, it's usually about 2 s after the coach stopped.
    const said = norm(this.recentSpeech.join(" "));
    const words = heard.split(" ").length;
    const echo = words >= 3 || performance.now() < this.speechEndsAt + ECHO_GRACE_MS;
    // Whole words only: "pause" isn't an echo of the coach's "Paused".
    if (` ${said} `.includes(` ${heard} `) && echo) {
      this.log("heard", `(ignored as the coach's own voice) ${text}`);
      return;
    }
    const cmd = parseCommand(text);
    this.log("heard", cmd ? `${text} → ${cmd.kind}` : text);
    this.set({ control: { ...this.snap.control, heard: text } });
    if (cmd) this.command(cmd);
  }

  /** Runs one hands-free command (spoken, or the raise-hand gesture = "next"). */
  command(cmd: SessionCommand): void {
    if (!this.isRunning() && cmd.kind !== "player") return;
    if (this.snap.paused && cmd.kind !== "resume" && cmd.kind !== "finish") return;
    switch (cmd.kind) {
      case "next": {
        if (this.choiceTimer) return this.goToDrill(0);
        // A drill's how-to: skip the rest of it and start the reps (people who know the drill aren't stuck listening).
        if (this.chain?.brief) return this.skipSpeech();
        if (this.snap.plan?.drills[this.snap.drillIndex]?.status === "now") return this.nextDrill();
        if (this.snap.stage === "talking") this.skipSpeech();
        return;
      }
      case "repeat": {
        const c = this.chain;
        if (c) return this.sayAll(c.lines.slice(c.k), c.then, c.caption, c.brief);
        if (this.lastSaid) this.speak(this.lastSaid);
        return;
      }
      case "pause":
        return this.pause();
      case "resume":
        return this.resume();
      case "finish":
        return this.finishNow();
      case "missed":
        return this.scoreLastSeconds();
      case "drill":
        return this.goToDrill(cmd.index);
      case "again":
        return this.drillAgain();
      case "player": {
        const style = cmd.style ?? this.snap.style, hand = cmd.handedness ?? this.snap.handedness;
        this.setPlayer(style, hand);
        if (this.isRunning() && this.snap.stage !== "analysing") this.say(line("Got it.", `Got it: ${playerWords(style, hand)}.`));
        return;
      }
    }
  }

  private async requestWakeLock(): Promise<void> {
    try {
      // Web: Screen Wake Lock; phone app: the keep-awake plugin (see platform/native.ts).
      const release = await keepScreenOn();
      void this.wakeLock?.release();
      this.wakeLock = { release: async () => release() };
    } catch {
      /* not supported or denied: the screen may sleep */
    }
  }

  // ---------- speech ----------
  /** Shows a line (the full text) and says it (the short words). */
  private say(l: string | Spoken, then?: () => void): void {
    const { say, show } = typeof l === "string" ? line(l) : l;
    this.set({ caption: show });
    this.speak(say, then);
  }

  /** The voice only; nothing to say runs `then` straight away. `long`: a drill's how-to (logged as "brief"). */
  private speak(text: string, then?: () => void, long = false): void {
    if (!text) return then?.();
    this.log(long ? "brief" : "say", text);
    this.remember(text);
    this.lastSaid = text;
    this.voice.speak(text, this.snap.prefs.voice, () => {
      this.speechEndsAt = performance.now();
      then?.();
    });
  }

  private remember(text: string): void {
    this.recentSpeech.push(text);
    if (this.recentSpeech.length > 4) this.recentSpeech.shift();
    // Until it really ends (cancelled speech never reports it), assume the usual speaking time.
    this.speechEndsAt = performance.now() + estimateSpeechMs(text, undefined, this.snap.prefs.voice.rate);
  }

  /**
   * Shows the step's lines together (`caption`, by default all their `show` text) and says their
   * short words in order, then runs `then`. A newer flow step (token) or a pause stops it; resume
   * restarts it. `brief`: a drill's how-to, which "next" skips.
   */
  private sayAll(lines: Spoken[], then?: () => void, caption = lines.map((l) => l.show).filter(Boolean).join(" "), brief = false): void {
    const token = this.token;
    const chain = { lines, k: 0, then, caption, brief };
    this.chain = chain;
    this.set({ caption });
    const next = () => {
      if (token !== this.token || this.disposed || this.chain !== chain || this.snap.paused) return;
      if (chain.k >= lines.length) {
        this.chain = null;
        return then?.();
      }
      const l = lines[chain.k]!;
      this.speak(
        l.say,
        () => {
          chain.k++;
          next();
        },
        l.long,
      );
    };
    next();
  }

  /** Skip the rest of what the coach is saying and go straight on. */
  private skipSpeech(): void {
    const c = this.chain;
    if (!c) return;
    this.chain = null;
    this.token++;
    this.voice.cancel();
    c.then?.();
  }

  private sayCue(cue: CueRequest, throttler: CueThrottler): void {
    this.log("say", cue.text);
    this.remember(cue.text);
    this.lastSaid = cue.text;
    this.set({ caption: cue.show ?? cue.text });
    this.voice.speak(cue.text, this.snap.prefs.voice, () => {
      this.speechEndsAt = performance.now();
      throttler.done(performance.now());
    });
  }

  // ---------- contexts ----------
  private currentDrill(): { drill: Drill; planned: PlannedDrill } | null {
    const p = this.snap.plan?.drills[this.snap.drillIndex];
    const drill = p ? getDrill(p.id) : undefined;
    return p && drill?.live ? { drill, planned: p } : null;
  }

  private setupContext(calib?: SetupState | null): LiveContext {
    const v = this.video;
    const d = this.setupFor.kind === "drill" ? this.currentDrill() : null;
    const view: LiveView = d ? d.planned.view : this.snap.view;
    return {
      style: this.snap.style,
      handedness: this.snap.handedness,
      view,
      framing: d ? viewFraming(d.drill.live!.views[d.planned.viewIndex]!) : "full-body",
      aspect: v && v.videoWidth > 0 ? v.videoWidth / v.videoHeight : this.snap.videoAspect,
      targetDir: view === "side" ? targetDirFromSide(this.snap.targetSide) : null,
      bodyHeight: calib?.bodyHeight ?? null,
      maxShoulderWidth: calib?.maxShoulderWidth ?? null,
    };
  }

  // ---------- flow: test throws ----------
  private beginSetup(setupFor: SetupFor, lines: Spoken[]): void {
    this.token++;
    this.setupFor = setupFor;
    this.engine = null;
    const ctx = this.setupContext();
    const d = setupFor.kind === "drill" ? this.currentDrill() : null;
    const required = d ? d.drill.live!.views[d.planned.viewIndex]!.requiredLandmarks : undefined;
    this.setupTracker = new SetupTracker(ctx, { needsTarget: false, required });
    this.viewTracker.reset();
    this.viewTracker.setAspect(ctx.aspect);
    this.stance = null;
    this.instructedAt = null;
    this.turnAsked = false;
    this.holdUntil = 0;
    this.viewSettled = false;
    this.readyAt = null;
    this.viewLine = null;
    this.set({ stage: "setup", setup: { text: "Checking…", progress: 0, framing: FRAMING_TEXT[ctx.framing].show }, drillHud: null, orientation: ctx.view });
    // Spoken through sayAll so a pause can restart it; setup corrections wait until it's done.
    this.sayAll(lines);
  }

  private beginThrowSetup(): void {
    const auto = this.snap.viewSource === "auto";
    const placement = auto ? SESSION_PLACEMENT_AUTO : SESSION_PLACEMENT[this.snap.view];
    this.beginSetup({ kind: "throws" }, [line(SESSION_PLACEMENT_SAY[auto ? "auto" : this.snap.view], `Let's see your throw. ${placement} I'll tell you when you're set.`)]);
  }

  private beginThrows(st: SetupState): void {
    this.voice.cancel();
    this.throttler.clearQueue();
    this.token++;
    const ctx = this.setupContext(st);
    this.trigger = new ThrowTrigger(ctx.aspect);
    this.trigger.setBodyHeight(st.bodyHeight);
    this.attempts = 0;
    this.legStart = this.throwsOf(this.snap.set).length;
    // Buffer camera frames only while throws are being collected (it's the memory-heavy part).
    this.ring.clear();
    if (this.video) this.ring.start(this.video);
    this.set({ stage: "throwing", setup: null });
    // The whole set is explained at its first leg; the second only needs its first throw asked for.
    const legs = this.snap.legs[this.snap.set];
    const plan = legsPlan(legs, TEST_THROWS);
    const intro =
      this.snap.leg > 0
        ? ""
        : this.snap.set === "before"
          ? `Make ${TEST_THROWS * legs.length} throws at your normal speed: ${plan}. Standstill, one step or a run-up all work. I'll score each one. `
          : `Now ${plan}, just like the first ones. `;
    const seen = this.viewLine;
    this.viewLine = null;
    // "Side on. Throw one." The set's plan is on the screen.
    this.sayAll([shown("You're set."), ...(seen ? [seen] : []), line(throwCall(0), `${intro}${throwPrompt(this.snap.view, 0)}, whenever you're ready.`)]);
  }

  /** The next view's test throws: the person turns (the phone stays put), then setup checks the turn. */
  private beginLeg(i: number, lead: string): void {
    this.ring.stop();
    this.ring.clear();
    const view = this.snap.legs[this.snap.set][i]!;
    const turn = turnLine(this.snap.orientation, view);
    this.set({ leg: i, view });
    // Only the turn is said: "Turn your back to me."
    this.beginSetup({ kind: "throws" }, [shown(lead), ...(turn ? [turn] : []), shown("I'll tell you when you're set.")]);
  }

  /** This set's test throws are done: on to the plan, or the results after the retest. */
  private endSet(): void {
    if (this.snap.set === "before") this.beginPlan();
    else this.complete();
  }

  /**
   * Setup for a second leg is done but the person still clearly stands the first leg's way, after
   * two requests to turn: skip that view and carry on with what was scored.
   */
  private skipLeg(): void {
    this.voice.cancel();
    this.throttler.clearQueue();
    this.token++;
    const set = this.snap.set, legs = this.snap.legs[set];
    const skipped = legs[this.snap.leg]!, stance = this.stance as SessionView;
    this.log("setup", `skipped the ${skipped} throws: the stance still looks like the ${stance} view`);
    const kept = legs.filter((v) => v !== skipped);
    this.set({ stage: "talking", setup: null, legs: { ...this.snap.legs, [set]: kept }, leg: kept.length - 1, view: stance, orientation: stance });
    this.sayAll([skipViewLine(stance, skipped)], () => this.endSet());
  }

  /** The throws of the current leg (one view) of the current set. */
  private legThrows(): TestThrow[] {
    return this.throwsOf(this.snap.set).slice(this.legStart);
  }

  private throwsOf(set: ThrowSet): TestThrow[] {
    return set === "before" ? this.snap.before : this.snap.after;
  }

  private async onThrow(det: ThrowDetection, manual = false): Promise<void> {
    const token = ++this.token;
    this.chain = null;
    const set = this.snap.set;
    // Filmed from the current leg's view.
    const view = this.snap.view;
    this.attempts++;
    const attempt = this.setAttempts++;
    this.analyses++;
    this.set({ stage: "analysing" });
    this.voice.cancel();
    this.throttler.clearQueue();
    this.say(line("Got it.", manual ? "Scoring the last few seconds." : "Got it."));
    // From before the reach-back to after the follow-through.
    const clip = clipWindow(det);
    await wait(Math.max(0, clip.to + 100 - performance.now()));
    if (token !== this.token || this.disposed) return;
    const frames = this.ring.take(clip.from, clip.to);
    this.log("setup", `clip: ${Math.round(det.peakT - clip.from)} ms before the fastest moment, ${Math.round(clip.to - det.peakT)} ms after (${frames.length} frames)`);
    this.ring.clear();
    let result: TestThrow | null = null;
    if (this.analyser && frames.length >= 10) {
      try {
        const posed = await poseThrow(frames, this.analyser, this.analyses * 600_000);
        const guess = guessThrower(posed.frames, view, this.snap.videoAspect);
        const viewGuess = guessViewFromThrow(posed.frames, this.snap.videoAspect);
        if (viewGuess) this.log("setup", `throw view: ${viewGuess.view} (${viewGuess.confidence})`);
        const draft = { attempt, view, posed, guess, viewGuess, manual };
        result = { ...draft, measured: measureThrow(posed, this.throwSetup(draft), this.snap.videoAspect) };
        for (const e of result.measured.errors) {
          console.warn("[session]", e);
          this.log("warn", e);
        }
      } catch (e) {
        console.warn("[session] analysis failed", e);
        this.log("warn", `Analysis failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    } else {
      this.log("warn", `Only ${frames.length} buffered frames around the throw`);
      for (const f of frames) f.bitmap.close();
    }
    if (token !== this.token || this.disposed) return;
    // The score, what the coach saw and what it worked out are shown; the voice only asks for the next throw.
    const lines: Spoken[] = [];
    if (result) {
      this.set(set === "before" ? { before: [...this.snap.before, result] } : { after: [...this.snap.after, result] });
      const viewLine = set === "before" ? this.adoptViewFromThrows() : null;
      const announce = this.adoptGuess();
      // adoptGuess may have re-measured this throw: read its score back.
      result = this.throwsOf(set).at(-1)!;
      if (viewLine) lines.push(shown(viewLine));
      if (announce) lines.push(shown(announce));
    }
    // Counted per view: this leg's throws (they may just have been re-labelled with another view).
    const scoredThrows = this.legThrows().filter((t) => t.measured.score.score !== null);
    const scored = scoredThrows.length;
    if (result?.measured.score.score != null) {
      // Retest: compared with the first set's score from the same view.
      const before = set === "after" ? (this.part(this.snap.before).views[result.view]?.score ?? null) : null;
      lines.unshift(
        shown(throwFeedback({ index: scored - 1, score: result.measured.score.score, note: topNote(result), previousNote: scored >= 2 ? topNote(scoredThrows[scored - 2]!) : null, beforeScore: before })),
      );
    }
    else lines.unshift(line("Stay fully in the picture.", "I couldn't see that throw well enough to score it. Keep your whole body in the picture, head to feet, right through the follow-through."));
    if (scored >= TEST_THROWS || this.attempts >= MAX_ATTEMPTS) {
      this.set({ stage: "talking" });
      const legs = this.snap.legs[set], next = this.snap.leg + 1;
      if (next >= legs.length) return this.sayAll(lines, () => this.endSet());
      const lead = legDoneLine(this.snap.view, legs[next]!, scored, TEST_THROWS);
      return this.sayAll(lines, () => this.beginLeg(next, lead));
    }
    lines.push(line(throwCall(scored), `${throwPrompt(this.snap.view, scored)}, when you're ready.`));
    this.trigger?.reset();
    this.set({ stage: "throwing" });
    this.sayAll(lines);
  }

  /**
   * Auto mode: follow the combined guess from all test throws (both views; each was guessed from
   * its own view) when it's confident. Re-measures the throws when hand or style changed. Returns
   * a line to show when the answer is new.
   */
  private adoptGuess(): string | null {
    const guess = combineGuesses([...this.snap.before, ...this.snap.after].map((t) => t.guess));
    this.set({ guess });
    if (this.snap.targetSideSource !== "user") {
      // The target side comes from side-on throws only.
      const last = [...this.snap.before, ...this.snap.after].reverse().find((t) => t.view === "side" && t.guess)?.guess;
      const d = last?.targetDirection;
      if (d === "image-left" || d === "image-right") this.set({ targetSide: sideFromDir(d === "image-right" ? 1 : -1), targetSideSource: "auto" });
    }
    if (this.snap.playerSource !== "auto" || !guess || guess.confidence !== "high") {
      this.remeasureAll();
      return null;
    }
    this.applyPlayer(guess.style, guess.handedness);
    this.remeasureAll();
    const key = `${guess.handedness}-${guess.style}`;
    if (key === this.announced) return null;
    this.announced = key;
    const fix = this.snap.control.voiceCommands ? "just say forehand or backhand, or left hand or right hand" : "change it on the screen";
    return `Looks like a ${playerWords(guess.style, guess.handedness)}. If that's not right, ${fix}.`;
  }

  /**
   * Auto view, first leg of the test throws: follow them when they confidently show the other
   * test-throw view (side or rear); the other view then comes second. A view the stance showed in
   * setup needs two throws to overturn it. Returns a line to show.
   */
  private adoptViewFromThrows(): string | null {
    if (this.snap.viewSource !== "auto" || this.snap.leg !== 0) return null;
    const g = combineViewGuesses(this.legThrows().map((t) => t.viewGuess), this.viewFromStance ? 2 : 1);
    if (!g || g.confidence !== "high" || g.view === "front" || g.view === this.snap.view) return null;
    this.applyView(g.view);
    this.viewAnnounced = true;
    return viewFromThrowsLine(g.view);
  }

  /** Re-measure every test throw with its own view and the current hand, style and target side (cheap: pose is kept). */
  private remeasureAll(): void {
    const redo = (ts: TestThrow[]) => ts.map((t) => {
      const setup = this.throwSetup(t);
      const s = t.measured.setup;
      if (s.view === setup.view && s.style === setup.style && s.handedness === setup.handedness && s.targetDirection === setup.targetDirection) return t;
      return { ...t, measured: measureThrow(t.posed, setup, this.snap.videoAspect) };
    });
    this.set({ before: redo(this.snap.before), after: redo(this.snap.after) });
    if (this.snap.results) {
      this.set({ results: this.buildResults() });
      this.save();
    }
  }

  /** Saves (or re-saves, after a correction on the results screen) the session summary. */
  private save(): void {
    void saveSession(this.snap, this.savedId).then((saved) => this.set({ saved }));
  }

  // ---------- flow: plan and drills ----------
  /** A set's scores (combined and per view) and what to work on, from the throws of both views. */
  private part(throws: TestThrow[], score: SetScore = setScore(viewThrows(throws))): SetPart {
    const scoredThrows = throws.filter((t) => t.measured.score.score !== null);
    return {
      score: score.overall,
      views: score.views,
      focus: combineFindings(
        scoredThrows.map((t) => t.measured.coaching),
        2,
        scoredThrows.map((t) => t.view),
      ),
    };
  }

  /** The retest repeats the views the first set scored (like-for-like), starting with the one the person stands in. */
  private retestLegs(): SessionView[] {
    const scored = this.snap.legs.before.filter((v) => this.snap.before.some((t) => t.view === v && t.measured.score.score !== null));
    const views = scored.length ? scored : this.snap.legs.before;
    const now = this.snap.orientation;
    return [...views].sort((a, b) => Number(b === now) - Number(a === now));
  }

  private beginPlan(): void {
    this.ring.stop();
    this.ring.clear();
    const before = this.part(this.snap.before);
    const ids = planDrills(before.focus, this.snap.style, getDrill);
    const drills: PlannedDrill[] = ids.map((id) => {
      const d = getDrill(id)!;
      const viewIndex = pickDrillView(d.live!, this.snap.view);
      const v = d.live!.views[viewIndex]!;
      return { id, name: d.name.replace(/\s*\(Live\)$/, ""), viewIndex, view: v.view, repTarget: v.repTarget, reps: 0, status: "todo" };
    });
    this.set({ stage: "talking", plan: { focus: before.focus, drills } });
    // Said: "Test done." (and the drill pick). The score, the focus and the plan are on the screen.
    const lines: Spoken[] = [];
    if (before.score.score === null) lines.push(line("Test done.", "I couldn't score those throws, so let's go straight to some drills."));
    else lines.push(line("Test done.", `Your score is ${scoreWithViews(before.score.score, before.views)}.`));
    if (before.focus[0]) lines.push(shown(`The main thing to work on: ${before.focus[0].title}.`));
    lines.push(shown(`Here's the plan: ${drills.map((d, i) => `drill ${throwWord(i)}, ${d.name}`).join(". ")}. Then ${TEST_THROWS * this.retestLegs().length} more throws to see what changed.`));
    const ways = [this.snap.control.gesture && "raise a hand above your head and hold it", this.snap.control.voiceCommands && "say next"].filter(Boolean);
    if (ways.length) lines.push(shown(`To move on early, ${ways.join(", or ")}.`));
    if (!this.snap.control.voiceCommands || drills.length < 2) return this.sayAll(lines, () => this.beginDrill(0));
    lines.push(drillChoiceLine(drills.length));
    this.sayAll(lines, () => this.awaitDrillChoice());
  }

  /** Spoken commands on: a few seconds to say which drill to start with. */
  private awaitDrillChoice(): void {
    const token = this.token;
    this.cancelChoice();
    this.set({ choosingDrill: true });
    this.choiceTimer = setTimeout(() => {
      this.choiceTimer = null;
      this.set({ choosingDrill: false });
      if (token === this.token && !this.disposed) this.beginDrill(0);
    }, DRILL_CHOICE_MS);
  }

  private cancelChoice(): void {
    if (this.choiceTimer) clearTimeout(this.choiceTimer);
    this.choiceTimer = null;
    if (this.snap.choosingDrill) this.set({ choosingDrill: false });
  }

  /** "Drill two": go to that drill now (the current one counts as done if any reps were made). */
  goToDrill(i: number): void {
    const plan = this.snap.plan;
    if (!plan || this.snap.set === "after" || !this.isRunning() || this.snap.paused) return;
    if (!plan.drills[i]) {
      const n = plan.drills.length;
      return this.say(line(n === 1 ? "Only one drill." : `Only ${throwWord(n - 1)} drills.`, `There ${n === 1 ? "is only one drill" : `are only ${n} drills`}.`));
    }
    this.cancelChoice();
    this.closeCurrentDrill();
    this.token++;
    this.chain = null;
    this.voice.cancel();
    this.beginDrill(i);
  }

  /** "One more": run the current (or just-finished) drill again. */
  drillAgain(): void {
    const i = this.snap.plan?.drills[this.snap.drillIndex]?.status === "now" ? this.snap.drillIndex : this.lastDrillIndex;
    if (i < 0 || this.snap.set === "after" || !this.isRunning() || this.snap.paused) return;
    this.cancelChoice();
    this.closeCurrentDrill();
    this.token++;
    this.chain = null;
    this.voice.cancel();
    // Not "one more": that's the command itself, and the coach would hear its own voice.
    this.beginDrill(i, line("Once more.", "One more round."));
  }

  /** Marks the drill in progress done (reps made) or skipped (none), adding its reps. */
  private closeCurrentDrill(): number {
    const i = this.snap.drillIndex;
    const d = this.snap.plan?.drills[i];
    if (!d || d.status !== "now") return 0;
    const count = this.engine?.count ?? 0;
    this.markDrill(i, count > 0 || d.reps > 0 ? "done" : "skipped", d.reps + count);
    this.engine = null;
    return count;
  }

  private markDrill(i: number, status: PlannedDrill["status"], reps?: number): void {
    const plan = this.snap.plan;
    if (!plan || !plan.drills[i]) return;
    const drills = plan.drills.map((d, k) => (k === i ? { ...d, status, reps: reps ?? d.reps } : d));
    this.set({ plan: { ...plan, drills } });
  }

  /** `lead`: said first, as part of the same spoken step (so the setup lines don't cut it off). */
  private beginDrill(i: number, lead?: Spoken): void {
    const p = this.snap.plan?.drills[i];
    if (!p) return this.afterDrills();
    this.cancelChoice();
    this.lastDrillIndex = i;
    this.set({ drillIndex: i });
    this.markDrill(i, "now");
    const d = this.currentDrill()!;
    const v = d.drill.live!.views[d.planned.viewIndex]!;
    const turn = turnLine(this.snap.orientation, v.view);
    const framing = FRAMING_TEXT[viewFraming(v)].say;
    // A plan day: "First: Pocket-Pause Throws." / "Next: Hips Lead."; a full session: "Drill one: …".
    const name = this.snap.day ? dayDrillLine(i, this.snap.plan!.drills.length, d.planned.name) : line(`Drill ${throwWord(i)}: ${d.planned.name}.`);
    this.beginSetup({ kind: "drill", index: i }, [...(lead ? [lead] : []), name, ...(turn ? [turn] : []), shown(framing)]);
  }

  private beginDrillReps(st: SetupState): void {
    this.voice.cancel();
    this.throttler.clearQueue();
    this.token++;
    const d = this.currentDrill();
    if (!d) return this.afterDrills();
    const script = d.drill.live!;
    const v = script.views[d.planned.viewIndex]!;
    const target = d.planned.repTarget;
    const day = this.snap.day;
    // A plan day keeps the day's tempo (coached-sequence drills); a full session goes slow → game speed.
    this.ladder = day ? [{ tempo: script.repType === "sequence" ? day.tempo : null, untilRep: target, say: null }] : tempoLadder(script.repType, target);
    this.ladderIndex = 0;
    const first = this.ladder[0]!;
    // Said in full, every time the drill starts (the person stands away from the phone and can't
    // read the screen): the how-to, the safety line (once per drill), then "Slow. Go.". "Next" skips it.
    const safety = this.safetySaid.has(d.planned.id) ? null : script.safety;
    this.safetySaid.add(d.planned.id);
    const lines = [...briefLines(v.instructions, safety), goLine(first.tempo)];
    const ctx = this.setupContext(st);
    this.set({ stage: "talking", setup: null });
    this.sayAll(
      lines,
      () => {
        const th = new CueThrottler();
        th.rate = this.snap.prefs.voice.rate;
        this.engine = new LiveViewEngine(script, d.planned.viewIndex, ctx, th, {
          tempo: first.tempo ?? script.sequence?.defaultTempo,
          speechLatencyMs: this.voice.latency.latencyMs,
          repTarget: target,
        });
        this.completingSince = null;
        // The brief's text gives way to the cues (the instructions stay on the drill card).
        this.set({ stage: "drill", caption: goLine(first.tempo).show });
      },
      undefined,
      true,
    );
  }

  private endDrill(skipped: boolean): void {
    const count = this.closeCurrentDrill();
    this.engine = null;
    this.token++;
    this.voice.cancel();
    // Drills can be picked in any order: carry on with the first one not done yet.
    const next = this.snap.plan?.drills.findIndex((d) => d.status === "todo") ?? -1;
    this.set({ stage: "talking", drillHud: null });
    const day = this.snap.day;
    // A plan day says nothing here: the next drill's name ("Next: Hips Lead.") or "Day four done." follows.
    const lines = [skipped && count === 0 ? shown("Okay, moving on.") : day ? shown(`Drill done: ${count} reps.`) : line("Drill done.", "Nice work. That's the drill done.")];
    if (this.snap.control.voiceCommands && !day) lines.push(shown("Say one more to go again."));
    this.sayAll(lines, () => (next >= 0 ? this.beginDrill(next) : this.afterDrills()));
  }

  /** Every drill is done (or skipped): the retest, or on a plan day the end of the day. */
  private afterDrills(): void {
    if (this.snap.day) this.finishDay();
    else this.beginRetest();
  }

  // ---------- flow: a plan day (issue #57) ----------
  /**
   * The day's drills in order, with the plan's reps. The first runs in its first (most useful)
   * view; each later one in the view the person is already in when it can (no turn).
   */
  private beginDay(): void {
    const day = this.snap.day!;
    let view: LiveView | null = null;
    const drills: PlannedDrill[] = day.drills.flatMap((x) => {
      const d = getDrill(x.drillId);
      if (!d?.live) return [];
      const viewIndex = view === null ? 0 : pickDrillView(d.live, view);
      const v = d.live.views[viewIndex]!;
      view = v.view;
      return [{ id: d.id, name: d.name.replace(/\s*\(Live\)$/, ""), viewIndex, view: v.view, repTarget: x.reps, reps: 0, status: "todo" as const }];
    });
    // They've just propped the phone up and walked back, so they face it: the first drill's
    // setup says how to stand ("Turn side-on to me.").
    this.set({ plan: { focus: [], drills }, orientation: drills[0]?.view === "front" ? "side" : "front" });
    if (drills.length === 0) return this.finishDay();
    this.beginDrill(0, DAY_START);
  }

  /** The day is over: ticked off with its summary when any reps were made, and said ("Day four done."). */
  private finishDay(): void {
    const day = this.snap.day!;
    this.token++;
    this.chain = null;
    this.engine = null;
    cancelAnimationFrame(this.raf);
    const drills = this.snap.plan?.drills ?? [];
    const reps = drills.reduce((n, d) => n + d.reps, 0);
    this.set({ stage: "results", setup: null, drillHud: null, drillIndex: -1 });
    this.releaseDevices();
    this.sayAll([dayDoneLine(day.day, reps > 0, reps)]);
    if (reps === 0) return this.set({ saved: "empty" });
    const endedAt = new Date().toISOString();
    const summary: PlanDaySummary = {
      startedAt: this.snap.startedAt || endedAt,
      endedAt,
      drills: drills.map((d) => ({ drillId: d.id, reps: d.reps, target: d.repTarget, status: d.status === "now" ? (d.reps > 0 ? "done" : "skipped") : d.status })),
    };
    finishPlanDay(day.planId, day.day, summary).then(
      (plan) => this.set({ saved: plan ? "saved" : "failed" }),
      (e: unknown) => {
        console.warn("[session] couldn't tick the day off", e);
        this.set({ saved: "failed" });
      },
    );
  }

  private beginRetest(): void {
    this.engine = null;
    const legs = this.retestLegs();
    this.setAttempts = 0;
    this.legStart = 0;
    const turn = turnLine(this.snap.orientation, legs[0]!);
    this.set({ set: "after", legs: { ...this.snap.legs, after: legs }, leg: 0, view: legs[0]!, drillIndex: -1, drillHud: null });
    this.beginSetup({ kind: "throws" }, [line("Retest. Back to your spot.", "Time for your retest. Stand where you threw from before."), ...(turn ? [turn] : [])]);
  }

  // ---------- flow: results ----------
  /** Combined and per-view scores, before → after (like-for-like: see compareSets). */
  private buildResults(): SessionResults {
    const { before, after } = this.snap;
    if (!after.length) return { before: this.part(before), after: null, change: null, viewChanges: {}, items: [] };
    const cmp = compareSets(viewThrows(before), viewThrows(after));
    const scoredItems = (ts: TestThrow[]) => ts.filter((t) => t.measured.score.score !== null).map((t) => t.measured.score.items);
    return {
      before: this.part(before, cmp.before),
      after: this.part(after, cmp.after),
      change: cmp.overall,
      viewChanges: cmp.views,
      items: compareItems(scoredItems(before), scoredItems(after)),
    };
  }

  private complete(): void {
    this.token++;
    this.chain = null;
    this.engine = null;
    cancelAnimationFrame(this.raf);
    const results = this.buildResults();
    this.set({ stage: "results", results, setup: null, drillHud: null });
    this.releaseDevices();
    this.save();
    // Said: "Up 9. Check your phone." (a clear change) or "Done. Check your phone."; the scores and
    // the rest of this summary are shown.
    const lines: string[] = [];
    const after = results.after;
    const b = results.before.score.score, a = after?.score.score ?? null;
    const c = after && a !== null && b !== null ? results.change : null;
    const said = `${c?.clear ? `${c.delta > 0 ? "Up" : "Down"} ${Math.abs(c.delta)}.` : "Done."} Check your phone.`;
    if (after && a !== null && b !== null) {
      lines.push(`Complete. Before, ${b}. After, ${a}.`);
      if (!c) lines.push("Those were filmed from different sides, so I can't compare them.");
      else if (c.clear) lines.push(c.delta > 0 ? `That's up ${c.delta} points. Nice work.` : `That's down ${-c.delta} points. New movements often get worse before they get better.`);
      else lines.push("That's within the normal throw-to-throw wobble, so keep at it.");
      // Each view, when both were compared: "From the side, 55 to 60. From behind, 61 to 68."
      const per = (["side", "rear"] as const).flatMap((v) => {
        const vb = results.before.views[v]?.score, va = after.views[v]?.score;
        return results.viewChanges[v] && vb != null && va != null ? [`${VIEW_FROM[v].charAt(0).toUpperCase()}${VIEW_FROM[v].slice(1)}, ${vb} to ${va}.`] : [];
      });
      if (per.length > 1) lines.push(per.join(" "));
      const best = results.items.find((x) => x.delta >= 0.25);
      if (best) lines.push(`Biggest improvement: ${best.label}.`);
    } else if (b !== null) {
      lines.push(`Your score is ${scoreWithViews(b, results.before.views)}.`);
      if (results.before.focus[0]) lines.push(`The main thing to work on: ${results.before.focus[0].title}.`);
    } else {
      lines.push("I couldn't score any throws this time. Check the setup tips on the screen and try again.");
    }
    lines.push("The details are on the screen.");
    this.sayAll([line(said, lines.join(" "))]);
  }

  // ---------- frame loop ----------
  private loop = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const d = this.live, v = this.video;
    if (!d || !v || this.snap.paused || d.isBusy || this.snap.stage === "analysing") return;
    // Time the pose by when its picture was grabbed, so it lines up with the buffered frames.
    const t = performance.now();
    d.detect(v)
      .then((l) => {
        if (l === undefined || this.disposed) return;
        this.onPose(l, t);
      })
      .catch((e) => console.warn("[session] pose detection failed", e));
  };

  private onPose(l: Landmark[] | null, t: number): void {
    if (this.snap.paused) return;
    this.fps.tick(t);
    const stage = this.snap.stage;
    let edge: CheckStatus = "unknown";
    let arrow: 1 | -1 | null = null;
    let arc: Parameters<typeof drawOverlay>[2]["arc"] = null;

    if (this.listener.blocked !== this.snap.control.micBlocked) this.set({ control: { ...this.snap.control, micBlocked: this.listener.blocked } });
    // Raise-a-hand "next": only around drills and spoken plans, never during test throws.
    const inDrill = this.snap.plan?.drills[this.snap.drillIndex]?.status === "now";
    const gestureStage = inDrill ? `drill-${this.snap.drillIndex}-${stage}` : stage === "talking" ? "talking" : null;
    if (gestureStage !== this.gestureStage) {
      this.gestureStage = gestureStage;
      this.gesture.reset();
    }
    if (this.snap.control.gesture && gestureStage && this.gesture.step(l, t)) {
      this.log("gesture", "raised hand → next");
      this.command({ kind: "next" });
      return;
    }

    if ((stage === "setup" || stage === "throwing") && this.setupTracker) {
      const st = this.setupTracker.step(l, t);
      if (stage === "setup") this.maybeAdoptTarget(st);
      const primary = st.primary;
      if (primary !== this.lastPrimary) {
        this.lastPrimary = primary;
        this.log("setup", primary ?? "all good");
      }
      const words = primary ? sessionSetupText(primary, facingOf(l, this.snap.videoAspect)) : null;
      if (primary === "shift-image-left") arrow = -1;
      if (primary === "shift-image-right") arrow = 1;
      // While throwing, people walk off to fetch discs: only nag about the picture during setup,
      // and only once the step's own instructions have been said.
      if (stage === "setup" && !this.chain) {
        if (words) this.throttler.offer({ key: `setup:${primary}`, text: words.say, kind: "setup", priority: 50, maxDelayMs: 3000 }, t);
        const cue = this.throttler.next(t);
        if (cue) this.sayCue(cue, this.throttler);
      }
      edge = primary === "no-person" ? "fail" : primary ? "warn" : "pass";
      if (stage === "setup") {
        this.watchView(l, t);
        if (t - this.lastHud > 100) {
          this.lastHud = t;
          const setup = this.snap.setup;
          this.set({ setup: { text: words?.show ?? (st.progress > 0 ? "Looks good. Hold still…" : "Checking…"), progress: st.progress, framing: setup?.framing ?? "" }, liveFps: this.fps.fps() });
        }
        if (st.ready && !this.chain && this.setupMayEnd(t)) {
          if (this.setupFor.kind === "throws") {
            if (this.neverTurned()) this.skipLeg();
            else this.beginThrows(st);
          } else this.beginDrillReps(st);
        }
      } else {
        const tr = this.trigger;
        const det = tr?.step(l, t) ?? null;
        if (tr?.lastSpeed != null && this.speedTrace.length < 40000) this.speedTrace.push([Math.round(t - this.t0), Math.round(tr.lastSpeed * 100) / 100]);
        // Every snapshot change re-renders the page: only refresh fast while the strip is shown.
        if (t - this.lastHud > (this.diagnostics ? 100 : 500)) {
          this.lastHud = t;
          const diag = this.diagnostics && tr ? { speed: tr.lastSpeed, peak: tr.peakSpeedBetween(t - 3000, t), threshold: THROW_TRIGGER_PARAMS.minPeakBhPerS } : null;
          this.set({ liveFps: this.fps.fps(), diag });
        }
        if (det) {
          this.log("trigger", `throw: ${det.wrist} wrist peaked at ${det.peakBhPerS.toFixed(1)} body heights/s`);
          void this.onThrow(det);
        }
      }
    } else if (stage === "drill" && this.engine) {
      const e = this.engine;
      if (this.voice.latency.measured) e.setSpeechLatency(this.voice.latency.latencyMs);
      const out = e.step(l, t);
      // Tempo ladder: speed up once this stage's reps are done.
      const stageNow = this.ladder[this.ladderIndex];
      if (stageNow && out.count >= stageNow.untilRep && this.ladderIndex < this.ladder.length - 1) {
        this.ladderIndex++;
        const next = this.ladder[this.ladderIndex]!;
        if (next.tempo) e.setTempo(next.tempo);
        if (next.say) e.throttler.offer({ key: `ladder-${this.ladderIndex}`, text: next.say, kind: "info", priority: 95, maxDelayMs: 6000 }, t);
      }
      // A plan day: "Last two." when that rep got no cue of its own (one cue per rep).
      if (this.snap.day && out.rep && out.target - out.count === 2 && !out.cue && !e.throttler.hasWaiting) {
        e.throttler.offer({ key: "last-two", text: LAST_TWO, kind: "count", priority: 20, maxDelayMs: 2500 }, t);
      }
      // The ladder line goes through the engine's throttler, so it never talks over a step call.
      if (out.cue) this.sayCue(out.cue, e.throttler);
      const focus = out.focus;
      if (focus && !focus.afterRep) {
        const spec = e.checks.find((c) => c.id === focus.id);
        const pts = spec && isLiveCheck(spec) ? arcLandmarks(spec.measure, this.snap.style, this.snap.handedness, l) : null;
        if (pts) arc = { points: pts, status: focus.status, text: formatValue(focus.value, focus.unit) };
      }
      edge = out.personVisible ? (focus?.status ?? "unknown") : "fail";
      if (t - this.lastHud > 100 || out.rep) {
        this.lastHud = t;
        this.set({
          drillHud: { count: out.count, target: out.target, tempo: this.ladder[this.ladderIndex]?.tempo ?? null, checks: out.checks, personVisible: out.personVisible, stepCue: out.sequence?.cue ?? null },
          liveFps: this.fps.fps(),
        });
      }
      if (out.viewComplete && this.completingSince === null) this.completingSince = t;
      if (this.completingSince !== null && t - this.completingSince > 1200 && !e.throttler.isBusy(t)) {
        this.completingSince = null;
        this.endDrill(false);
      }
    }
    if (edge !== this.snap.edge) this.set({ edge });
    if (this.canvas) drawOverlay(this.canvas, l, { mirror: this.snap.mirrored, arrow, arc, skeleton: true });
  }

  /** Test-throw setup with the view left to the coach. */
  private autoViewNow(): boolean {
    return this.setupFor.kind === "throws" && this.snap.set === "before" && this.snap.leg === 0 && this.snap.viewSource === "auto";
  }

  /**
   * Setup for a second view's test throws is done waiting, and the person still clearly stands the
   * first view's way (they've been asked to turn twice by now).
   */
  private neverTurned(): boolean {
    const prev = this.snap.legs[this.snap.set][this.snap.leg - 1];
    return this.setupFor.kind === "throws" && prev !== undefined && this.turnAsked && this.stanceMismatch() && this.stance === prev;
  }

  /**
   * Setup: where is the phone, judged from how the person stands? Before the test throws (auto
   * view) a side or rear stance becomes the view, said once with the first throw ("Side on."). Otherwise (drills,
   * the retest, a picked view, or facing the phone before the throws) a stance that clearly
   * doesn't match gets one turn line (after the setup's own instructions, which may already have
   * asked for the turn, and a moment to do it), and setup waits a little for the turn.
   */
  private watchView(l: Landmark[] | null, t: number): void {
    const { steady } = this.viewTracker.step(l, t);
    this.stance = steady;
    if (this.chain) this.instructedAt = null;
    else this.instructedAt ??= t;
    if (!steady) return;
    if (!this.stanceMismatch()) {
      this.holdUntil = 0;
      if (!this.autoViewNow() || this.viewSettled) return;
      // Auto view, test throws: the stance decides (said once, with the first throw).
      this.viewSettled = true;
      this.viewFromStance = true;
      const view = steady as SessionView;
      if (view !== this.snap.view) {
        this.applyView(view);
        this.adoptGuess();
      }
      if (!this.viewAnnounced) {
        this.viewAnnounced = true;
        this.viewLine = viewSeenLine(view);
      }
      return;
    }
    if (this.turnAsked || this.instructedAt === null || t - this.instructedAt < TURN_GRACE_MS) return;
    this.turnAsked = true;
    this.holdUntil = t + TURN_WAIT_MS;
    const want = this.setupContext().view;
    this.log("setup", `stance looks like the ${steady} view, ${want} wanted`);
    const turn = turnLine(steady, want)!;
    const words = steady === "front" && this.setupFor.kind === "throws" ? facingPhoneLine(turn) : turn;
    this.throttler.offer({ key: "view-turn", text: words.say, show: words.show, kind: "setup", priority: 60, maxDelayMs: 3000 }, t);
  }

  /** The person clearly stands another way than this part needs (auto view: only facing the phone counts). */
  private stanceMismatch(): boolean {
    const s = this.stance;
    if (s === null || s === this.setupContext().view) return false;
    return !(this.autoViewNow() && s !== "front");
  }

  /**
   * Setup is otherwise done. Waits while the stance doesn't match until the coach has asked for
   * the turn, then for the turn (TURN_WAIT_MS at most); with the view left to the coach, also a
   * moment for the stance to show it.
   */
  private setupMayEnd(t: number): boolean {
    this.readyAt ??= t;
    if (t < this.holdUntil || this.throttler.isBusy(t)) return false;
    if (this.stanceMismatch() && !this.turnAsked) return false;
    return !this.autoViewNow() || this.viewSettled || t - this.readyAt >= VIEW_SETTLE_MS;
  }

  /** Side view, target side not chosen by hand: follow the stance once it is consistent (shown as "detected", not said). */
  private maybeAdoptTarget(st: SetupState): void {
    const view = this.setupContext().view;
    if (view !== "side" || this.snap.targetSideSource === "user" || st.detectedTargetDir === null) return;
    const side = sideFromDir(st.detectedTargetDir);
    if (side === this.snap.targetSide && this.snap.targetSideSource === "auto") return;
    this.set({ targetSide: side, targetSideSource: "auto" });
    this.setupTracker?.setContext(this.setupContext());
  }
}
