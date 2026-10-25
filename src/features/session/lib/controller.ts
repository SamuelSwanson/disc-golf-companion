/**
 * Runs the Guided Session's test throws in the browser (issue #48):
 * camera → live pose (setup + throw trigger) → buffered frames → full analysis → score → voice.
 *
 * Flow: setup (spoken corrections, the person moves, never the phone) → "throwing": the person
 * throws whenever they like; the live trigger spots each throw, the buffered frames around it are
 * measured and scored, and the score is spoken → after 3 scored throws, the results: session
 * score, what to work on, and drills. Holds per-frame state outside React like the Live Coach
 * controller; the page subscribes to a snapshot.
 */
import { CueThrottler, FpsMeter, initialLiveModel, SetupTracker, type CheckStatus, type LiveContext, type SetupState } from "../../../core/live";
import { facing as facingOf } from "../../../core/live/setup";
import { getThrowSides } from "../../../core/pose/sides";
import type { Handedness, Landmark, ThrowSetup, ThrowStyle } from "../../../core/pose/types";
import { combineFindings, focusDrills, sessionScore, ThrowTrigger, type ScoreItem, type SessionFocus, type SessionScore, type ThrowDetection } from "../../../core/session";
import type { CoachingResult } from "../../../core/coaching/types";
import { getDrill } from "../../../content/drills";
import { initFirstAvailable, type PoseDetector } from "../../../video/detector";
import { FrameRing } from "../../../video/frameRing";
import { cameraErrorFrom, countCameras, LivePoseDetector, openCamera, stopStream, streamFacing, type CameraErrorCode, type CameraFacing } from "../../../video/liveCamera";
import { MainThreadPoseDetector } from "../../../video/mainThreadDetector";
import { WorkerPoseDetector } from "../../../video/workerDetector";
import { targetDirFromSide, type TargetSide } from "../../live-coach/lib/controller";
import { drawOverlay } from "../../live-coach/lib/drawOverlay";
import { loadPrefs, savePrefs, type LivePrefs, type ModelPref } from "../../live-coach/lib/prefs";
import { Voice, type VoicePrefs } from "../../live-coach/lib/voice";
import { analyseThrow } from "./analyseThrow";
import { SESSION_PLACEMENT, sessionSetupText, throwWord, type SessionView } from "./wording";

export const TEST_THROWS = 3;
/** Give up on scoring after this many tries (unscorable throws don't count toward the 3). */
export const MAX_ATTEMPTS = 6;
/** Buffered frames kept around each throw's fastest moment (the run-up and plant come before it). */
export const CLIP_BEFORE_MS = 2000;
export const CLIP_AFTER_MS = 700;

export type SessionStage = "intro" | "starting" | "setup" | "throwing" | "analysing" | "results" | "error";

export interface TestThrow {
  /** 0-based attempt number. */
  attempt: number;
  score: number | null;
  items: ScoreItem[];
  fps: number;
  detectionRate: number;
  /** Fastest wrist at the trigger (null when scored by hand). */
  wrist: "left" | "right" | null;
  coaching: CoachingResult | null;
}

export interface SessionResults {
  score: SessionScore;
  focus: SessionFocus[];
  drillIds: string[];
}

export interface SessionSnapshot {
  stage: SessionStage;
  error: { code: CameraErrorCode | "model"; message: string } | null;
  paused: boolean;
  view: SessionView;
  style: ThrowStyle;
  handedness: Handedness;
  targetSide: TargetSide;
  targetSideSource: "default" | "auto" | "user";
  setup: { text: string; progress: number } | null;
  throws: TestThrow[];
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
  notices: string[];
}

function isMobile(): boolean {
  const uad = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uad?.mobile !== undefined) return uad.mobile;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class GuidedSessionController {
  private snap: SessionSnapshot;
  private listeners = new Set<() => void>();
  private voice = new Voice();
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private stream: MediaStream | null = null;
  private live: LivePoseDetector | null = null;
  private analyser: PoseDetector | null = null;
  private ring = new FrameRing({ keepMs: CLIP_BEFORE_MS + CLIP_AFTER_MS + 800, maxWidth: 640 });
  private trigger: ThrowTrigger | null = null;
  private setupTracker: SetupTracker | null = null;
  private throttler = new CueThrottler({ minGapMs: 1500, keyCooldownMs: 8000 });
  private fps = new FpsMeter();
  private raf = 0;
  private lastHud = 0;
  private attempts = 0;
  private wakeLock: { release(): Promise<void> } | null = null;
  private disposed = false;
  private token = 0;

  constructor() {
    const prefs = loadPrefs();
    this.snap = {
      stage: "intro",
      error: null,
      paused: false,
      view: "side",
      style: "backhand",
      handedness: "right",
      targetSide: "right",
      targetSideSource: "default",
      setup: null,
      throws: [],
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
      notices: [],
    };
    this.setPlayer("backhand", "right");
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
  private set(patch: Partial<SessionSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  // ---------- configuration ----------
  setPlayer(style: ThrowStyle, handedness: Handedness): void {
    this.set({ style, handedness });
    // Side-on, facing the phone, the plant-foot side leads toward the target.
    if (this.snap.targetSideSource === "default") this.set({ targetSide: getThrowSides(style, handedness).plantFoot });
  }

  setView(view: SessionView): void {
    if (this.snap.stage === "intro") this.set({ view });
  }

  setTargetSide(side: TargetSide): void {
    this.set({ targetSide: side, targetSideSource: "user" });
  }

  setVoicePrefs(p: Partial<VoicePrefs>): void {
    const prefs = { ...this.snap.prefs, voice: { ...this.snap.prefs.voice, ...p } };
    savePrefs(prefs);
    if (p.muted) this.voice.cancel();
    this.throttler.rate = prefs.voice.rate;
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

  attach(video: HTMLVideoElement | null, canvas: HTMLCanvasElement | null): void {
    this.video = video;
    this.canvas = canvas;
    if (video && this.stream && video.srcObject !== this.stream) {
      video.srcObject = this.stream;
      void video.play().catch(() => undefined);
    }
  }

  /** The analysis setup for the current view and target side. */
  throwSetup(): ThrowSetup {
    const s = this.snap;
    const dir = targetDirFromSide(s.targetSide);
    return {
      style: s.style,
      handedness: s.handedness,
      view: s.view,
      targetDirection: s.view === "rear" ? "away-from-camera" : dir === 1 ? "image-right" : "image-left",
    };
  }

  // ---------- lifecycle ----------
  /** Must be called from a tap/click (unlocks speech). */
  async start(): Promise<void> {
    this.voice.unlock();
    this.set({ stage: "starting", error: null, notices: [], throws: [], results: null });
    this.attempts = 0;
    try {
      await this.openStream(this.snap.prefs.facing);
    } catch (e) {
      const err = cameraErrorFrom(e);
      this.set({ stage: "error", error: { code: err.code, message: err.message } });
      return;
    }
    const pref = this.snap.prefs.model;
    const liveModel =
      pref !== "auto" ? pref : initialLiveModel({ mobile: isMobile(), hardwareConcurrency: navigator.hardwareConcurrency, deviceMemoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory });
    try {
      const live = new LivePoseDetector(liveModel);
      const [, analyser] = await Promise.all([
        live.init(),
        initFirstAvailable([() => new WorkerPoseDetector({ model: "full" }), () => new MainThreadPoseDetector({ model: "full" })], undefined, (e) =>
          console.warn("[session] analysis worker unavailable, falling back to main thread:", e),
        ),
      ]);
      this.live = live;
      this.analyser = analyser.detector;
    } catch (e) {
      this.releaseDevices();
      this.set({ stage: "error", error: { code: "model", message: e instanceof Error ? e.message : String(e) } });
      return;
    }
    if (this.disposed) return this.releaseDevices();
    void this.requestWakeLock();
    this.set({ cameraCount: await countCameras() });
    if (this.video) this.ring.start(this.video);
    this.beginSetup();
    this.loop();
  }

  private async openStream(facing: CameraFacing): Promise<void> {
    stopStream(this.stream);
    this.stream = await openCamera(facing, { frameRate: 60 });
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

  /** Testing aid: score the last few seconds now (when the automatic trigger missed a throw). */
  scoreLastSeconds(): void {
    if (this.snap.stage !== "throwing") return;
    const now = performance.now();
    void this.onThrow({ peakT: now - CLIP_AFTER_MS, wrist: "right", peakBhPerS: 0 }, true);
  }

  finishNow(): void {
    if (this.snap.stage === "setup" || this.snap.stage === "throwing") this.finish();
  }

  dispose(): void {
    this.disposed = true;
    this.token++;
    cancelAnimationFrame(this.raf);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.voice.dispose();
    this.releaseDevices();
    if (this.snap.stage !== "intro" && this.snap.stage !== "results") this.set({ stage: "intro", setup: null });
  }

  private releaseDevices(): void {
    this.ring.dispose();
    this.live?.close();
    this.live = null;
    this.analyser?.close();
    this.analyser = null;
    stopStream(this.stream);
    this.stream = null;
    void this.wakeLock?.release().catch(() => undefined);
    this.wakeLock = null;
  }

  private onVisibility = (): void => {
    if (document.hidden) {
      this.set({ paused: true });
      this.voice.cancel();
      this.throttler.clearQueue();
      this.trigger?.reset();
    } else if (this.snap.paused) {
      this.set({ paused: false });
      void this.requestWakeLock();
    }
  };

  private async requestWakeLock(): Promise<void> {
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock;
      if (wl) this.wakeLock = await wl.request("screen");
    } catch {
      /* not supported or denied: the screen may sleep */
    }
  }

  // ---------- speech ----------
  private say(text: string, then?: () => void): void {
    this.set({ caption: text });
    this.voice.speak(text, this.snap.prefs.voice, then);
  }

  private sayAll(lines: string[], then?: () => void): void {
    const token = this.token;
    const next = (k: number) => {
      if (token !== this.token || this.disposed) return;
      if (k >= lines.length) return then?.();
      this.say(lines[k]!, () => next(k + 1));
    };
    next(0);
  }

  // ---------- flow ----------
  private context(calib?: SetupState | null): LiveContext {
    const v = this.video;
    return {
      style: this.snap.style,
      handedness: this.snap.handedness,
      view: this.snap.view,
      framing: "full-body",
      aspect: v && v.videoWidth > 0 ? v.videoWidth / v.videoHeight : this.snap.videoAspect,
      targetDir: this.snap.view === "side" ? targetDirFromSide(this.snap.targetSide) : null,
      bodyHeight: calib?.bodyHeight ?? null,
      maxShoulderWidth: calib?.maxShoulderWidth ?? null,
    };
  }

  private beginSetup(): void {
    this.token++;
    this.set({ stage: "setup", setup: { text: "Getting the camera ready…", progress: 0 } });
    this.setupTracker = new SetupTracker(this.context(), { needsTarget: false });
    const text = `Let's see your throw. ${SESSION_PLACEMENT[this.snap.view]} I'll tell you when you're set.`;
    this.set({ caption: text });
    this.throttler.offer({ key: `placement-${Date.now()}`, text, kind: "info", priority: 90, maxDelayMs: 10000 }, performance.now());
  }

  private beginThrows(st: SetupState): void {
    this.voice.cancel();
    this.throttler.clearQueue();
    const ctx = this.context(st);
    this.trigger = new ThrowTrigger(ctx.aspect);
    this.trigger.setBodyHeight(st.bodyHeight);
    this.set({ stage: "throwing", setup: null });
    this.sayAll([
      "You're set.",
      `Make ${TEST_THROWS} throws, at your normal speed. I'll score each one. Throw ${throwWord(0)}, whenever you're ready.`,
    ]);
  }

  private async onThrow(det: ThrowDetection, manual = false): Promise<void> {
    const token = ++this.token;
    this.attempts++;
    this.set({ stage: "analysing" });
    this.voice.cancel();
    this.throttler.clearQueue();
    this.say(manual ? "Scoring the last few seconds." : "Got it.");
    // Let the follow-through reach the buffer.
    await wait(Math.max(0, det.peakT + CLIP_AFTER_MS + 100 - performance.now()));
    if (token !== this.token || this.disposed) return;
    const frames = this.ring.take(det.peakT - CLIP_BEFORE_MS, det.peakT + CLIP_AFTER_MS);
    this.ring.clear();
    const analyser = this.analyser;
    let result: TestThrow | null = null;
    if (analyser && frames.length >= 10) {
      try {
        const a = await analyseThrow(frames, analyser, { setup: this.throwSetup(), aspect: this.snap.videoAspect, timestampOffsetMs: this.attempts * 600_000 });
        result = { attempt: this.attempts - 1, score: a.score.score, items: a.score.items, fps: a.fps, detectionRate: a.detectionRate, wrist: manual ? null : det.wrist, coaching: a.coaching };
        for (const e of a.errors) console.warn("[session]", e);
      } catch (e) {
        console.warn("[session] analysis failed", e);
      }
    } else {
      for (const f of frames) f.bitmap.close();
    }
    if (token !== this.token || this.disposed) return;
    const throws = result ? [...this.snap.throws, result] : this.snap.throws;
    this.set({ throws });
    const scored = throws.filter((t) => t.score !== null).length;
    const lines: string[] = [];
    if (result?.score != null) lines.push(`Throw ${throwWord(scored - 1)}: ${result.score}.`);
    else lines.push("I couldn't see that throw well enough to score it. Keep your whole body in the picture, from the run-up to the follow-through.");
    if (scored >= TEST_THROWS || this.attempts >= MAX_ATTEMPTS) return this.sayAll(lines, () => this.finish());
    lines.push(`Throw ${throwWord(scored)}, when you're ready.`);
    this.trigger?.reset();
    this.set({ stage: "throwing" });
    this.sayAll(lines);
  }

  private finish(): void {
    this.token++;
    cancelAnimationFrame(this.raf);
    const throws = this.snap.throws;
    const score = sessionScore(throws.map((t) => t.score));
    const focus = combineFindings(throws.filter((t) => t.score !== null).map((t) => t.coaching));
    const drillIds = focusDrills(focus);
    this.set({ stage: "results", results: { score, focus, drillIds }, setup: null });
    this.releaseDevices();
    const lines: string[] = [];
    if (score.score === null) lines.push("I couldn't score any throws this time. Check the setup tips on the screen and try again.");
    else lines.push(`That's it. Your score is ${score.score} out of 100.`);
    if (focus[0]) lines.push(`The main thing to work on: ${focus[0].title}.`);
    const names = drillIds.map((id) => getDrill(id)?.name).filter((n): n is string => !!n);
    if (names.length) lines.push(`Drills that help: ${names.map((n, i) => `${throwWord(i)}, ${n}`).join(". ")}.`);
    lines.push("The details are on the screen.");
    this.sayAll(lines);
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

    if ((stage === "setup" || stage === "throwing") && this.setupTracker) {
      const st = this.setupTracker.step(l, t);
      if (stage === "setup") this.maybeAdoptTarget(st, t);
      const primary = st.primary;
      const words = primary ? sessionSetupText(primary, facingOf(l, this.snap.videoAspect)) : null;
      if (primary === "shift-image-left") arrow = -1;
      if (primary === "shift-image-right") arrow = 1;
      // While throwing, people walk off to fetch discs: only nag about the picture during setup.
      if (words && stage === "setup") this.throttler.offer({ key: `setup:${primary}`, text: words.say, kind: "setup", priority: 50, maxDelayMs: 3000 }, t);
      const cue = this.throttler.next(t);
      if (cue) {
        this.set({ caption: cue.text });
        this.voice.speak(cue.text, this.snap.prefs.voice, () => this.throttler.done(performance.now()));
      }
      edge = primary === "no-person" ? "fail" : primary ? "warn" : "pass";
      if (stage === "setup") {
        if (t - this.lastHud > 100) {
          this.lastHud = t;
          this.set({ setup: { text: words?.show ?? (st.progress > 0 ? "Looks good. Hold still…" : "Checking…"), progress: st.progress }, liveFps: this.fps.fps() });
        }
        if (st.ready) this.beginThrows(st);
      } else {
        if (t - this.lastHud > 500) {
          this.lastHud = t;
          this.set({ liveFps: this.fps.fps() });
        }
        const det = this.trigger?.step(l, t);
        if (det) void this.onThrow(det);
      }
    }
    if (edge !== this.snap.edge) this.set({ edge });
    if (this.canvas) drawOverlay(this.canvas, l, { mirror: this.snap.mirrored, arrow, skeleton: true });
  }

  /** Side view, target side not chosen by hand: follow the stance once it is consistent. */
  private maybeAdoptTarget(st: SetupState, t: number): void {
    if (this.snap.view !== "side" || this.snap.targetSideSource === "user" || st.detectedTargetDir === null) return;
    const side: TargetSide = st.detectedTargetDir === -1 ? "right" : "left";
    if (side === this.snap.targetSide && this.snap.targetSideSource === "auto") return;
    this.set({ targetSide: side, targetSideSource: "auto" });
    this.setupTracker?.setContext(this.context());
    this.throttler.offer({ key: "target-auto", text: `Got it. The target is on your ${side}.`, kind: "info", priority: 40, maxDelayMs: 4000, cooldownMs: 20000 }, t);
  }
}
