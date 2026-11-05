/**
 * Runs one Live Coach session in the browser: camera → pose model → setup wizard / rep engine →
 * voice + overlay. Holds all the mutable, per-frame state outside React; the page subscribes to
 * a snapshot (useSyncExternalStore) that is refreshed at most ~10 times a second.
 *
 * Flow per view: setup (live checks + spoken corrections) → brief (spoken instructions) → reps →
 * "move the phone" → next view's setup … → summary.
 */
import {
  adviseModel,
  buildSummary,
  CueThrottler,
  FpsMeter,
  FRAMING_TEXT,
  initialLiveModel,
  isLiveCheck,
  LiveViewEngine,
  viewFraming,
  SetupTracker,
  type CheckStatus,
  type CueRequest,
  type LiveCheckState,
  type LiveContext,
  type LiveModel,
  type LiveScript,
  type LiveSessionSummary,
  type RepResult,
  type SetupIssue,
  type SetupState,
  type SequenceStatus,
  type Tempo,
} from "../../../core/live";
import { facing as facingOf } from "../../../core/live/setup";
import { getThrowSides } from "../../../core/pose/sides";
import type { Handedness, Landmark, ThrowStyle } from "../../../core/pose/types";
import type { Drill } from "../../../content/schema";
import {
  cameraErrorFrom,
  countCameras,
  LivePoseDetector,
  openCamera,
  stopStream,
  streamFacing,
  type CameraErrorCode,
  type CameraFacing,
} from "../../../video/liveCamera";
import { drawOverlay } from "./drawOverlay";
import { arcLandmarks, overlayLayout, poseBounds, sameLayout, type OverlayLayout } from "./overlayMath";
import { saveLiveSessionSummary, type SaveState } from "./persistence";
import { loadPrefs, savePrefs, type LivePrefs, type ModelPref, type OverlayPref } from "./prefs";
import { Voice, type VoicePrefs } from "./voice";
import { keepScreenOn } from "../../../platform/native";
import { formatValue, FREE_REPS_TEXT, MOVE_PHONE, MOVE_PHONE_SAY, setupText, VIEW_LABEL } from "./wording";

export type Stage = "intro" | "starting" | "setup" | "brief" | "reps" | "moving" | "summary" | "error";
export type TargetSide = "left" | "right";

export interface Snapshot {
  stage: Stage;
  viewIndex: number;
  paused: "hidden" | "user" | null;
  error: { code: CameraErrorCode | "model"; message: string } | null;
  setup: { primary: SetupIssue | null; issues: SetupIssue[]; text: string; progress: number } | null;
  hud: { count: number; target: number; focus: LiveCheckState | null; checks: LiveCheckState[]; personVisible: boolean; sequence: SequenceStatus | null } | null;
  /** Colour of the screen-edge glow. */
  edge: CheckStatus;
  /** Where the slim HUD bar goes and how big things are (from the stage size and the body box). */
  layout: OverlayLayout | null;
  /** Coached-sequence tempo in use. */
  tempo: Tempo;
  /** Coached-sequence drills: free reps (no step calls, one cue after each rep). */
  freeReps: boolean;
  /** Measured speech start delay (ms), null until measured. */
  speechDelayMs: number | null;
  caption: string;
  flashAt: number;
  flashKind: "good" | "fix" | null;
  fps: number | null;
  model: LiveModel | null;
  backend: string | null;
  notices: string[];
  mirrored: boolean;
  videoAspect: number;
  summary: LiveSessionSummary | null;
  /** Which side the target is on, as you stand facing the phone (side view). */
  targetSide: TargetSide;
  targetSideSource: "default" | "auto" | "user";
  prefs: LivePrefs;
  speechSupported: boolean;
  cameraCount: number;
  /** Whether the finished session was saved to the history. */
  saved: SaveState;
}

function isMobile(): boolean {
  const uad = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uad?.mobile !== undefined) return uad.mobile;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

/** As you face the phone, your right is the raw camera image's LEFT. */
export function targetDirFromSide(side: TargetSide): 1 | -1 {
  return side === "right" ? -1 : 1;
}
/** The inverse of targetDirFromSide: raw-image x direction of the target → your side as you face the phone. */
export function sideFromDir(dir: 1 | -1): TargetSide {
  return dir === -1 ? "right" : "left";
}

export class LiveSessionController {
  readonly script: LiveScript;
  private snap: Snapshot;
  private listeners = new Set<() => void>();
  private voice = new Voice();
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private stream: MediaStream | null = null;
  private detector: LivePoseDetector | null = null;
  private switching = false;
  private raf = 0;
  private fps = new FpsMeter();
  private modelSince = 0;
  private lastAdvice = 0;
  private setupTracker: SetupTracker | null = null;
  private setupThrottler = new CueThrottler({ minGapMs: 1500, keyCooldownMs: 6000 });
  private engine: LiveViewEngine | null = null;
  private engines: LiveViewEngine[] = [];
  private completingSince: number | null = null;
  private lastHud = 0;
  private lastSetup: SetupState | null = null;
  private lastLandmarks: Landmark[] | null = null;
  private startedAt = "";
  private wakeLock: { release(): Promise<void> } | null = null;
  private disposed = false;
  private style: ThrowStyle = "backhand";
  private handedness: Handedness = "right";
  private briefToken = 0;

  constructor(readonly drill: Drill) {
    if (!drill.live) throw new Error(`Drill ${drill.id} has no live script`);
    this.script = drill.live;
    const prefs = loadPrefs();
    this.snap = {
      stage: "intro",
      viewIndex: 0,
      paused: null,
      error: null,
      setup: null,
      hud: null,
      caption: "",
      flashAt: 0,
      flashKind: null,
      fps: null,
      model: null,
      backend: null,
      notices: [],
      mirrored: prefs.facing === "user",
      videoAspect: 16 / 9,
      summary: null,
      edge: "unknown",
      layout: null,
      tempo: prefs.tempo ?? drill.live.sequence?.defaultTempo ?? "slow",
      freeReps: drill.live.sequence ? prefs.freeReps[drill.id] === true : false,
      speechDelayMs: null,
      targetSide: "right",
      targetSideSource: "default",
      prefs,
      speechSupported: this.voice.supported,
      cameraCount: 0,
      saved: "pending",
    };
    this.setPlayer("backhand", "right");
  }

  /** Call when the page mounts (pairs with dispose). Safe to call again after dispose. */
  activate(): void {
    this.disposed = false;
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  // ---------- store ----------
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = (): Snapshot => this.snap;
  private set(patch: Partial<Snapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  // ---------- configuration ----------
  /** Style/hand from Settings. The default target side is your plant-foot side as you face the phone. */
  setPlayer(style: ThrowStyle, handedness: Handedness): void {
    this.style = style;
    this.handedness = handedness;
    if (this.snap.targetSideSource === "default") {
      // Side-on, facing the phone, the plant-foot side leads toward the target.
      this.set({ targetSide: getThrowSides(style, handedness).plantFoot });
    }
  }

  setTargetSide(side: TargetSide): void {
    this.set({ targetSide: side, targetSideSource: "user" });
    this.setupTracker?.reset();
    this.setupTracker = this.makeSetupTracker();
  }

  setVoicePrefs(p: Partial<VoicePrefs>): void {
    const prefs = { ...this.snap.prefs, voice: { ...this.snap.prefs.voice, ...p } };
    savePrefs(prefs);
    if (p.muted) this.voice.cancel();
    this.setupThrottler.rate = prefs.voice.rate;
    if (this.engine) this.engine.throttler.rate = prefs.voice.rate;
    this.set({ prefs });
  }

  setOverlayPref(overlay: OverlayPref): void {
    const prefs = { ...this.snap.prefs, overlay };
    savePrefs(prefs);
    this.set({ prefs });
  }

  setTempo(tempo: Tempo): void {
    const prefs = { ...this.snap.prefs, tempo };
    savePrefs(prefs);
    this.engine?.setTempo(tempo);
    this.set({ prefs, tempo });
  }

  /** Coached-sequence drills: switch free reps on/off (remembered for this drill). */
  setFreeReps(on: boolean): void {
    if (!this.script.sequence || on === this.snap.freeReps) return;
    const freeReps = { ...this.snap.prefs.freeReps };
    if (on) freeReps[this.drill.id] = true;
    else delete freeReps[this.drill.id];
    const prefs = { ...this.snap.prefs, freeReps };
    savePrefs(prefs);
    this.set({ prefs, freeReps: on });
    if (this.engine) {
      this.engine.setFreeReps(on);
      if (this.snap.stage === "reps" && !this.snap.paused) {
        this.voice.cancel();
        this.say(on ? "Free reps." : "Calling the steps.", undefined, on ? FREE_REPS_TEXT.on : FREE_REPS_TEXT.off);
      }
    }
  }

  async setModelPref(model: ModelPref): Promise<void> {
    const prefs = { ...this.snap.prefs, model };
    savePrefs(prefs);
    this.set({ prefs });
    if (this.detector && model !== "auto" && model !== this.detector.model) await this.switchModel(model);
  }

  attach(video: HTMLVideoElement | null, canvas: HTMLCanvasElement | null): void {
    this.video = video;
    this.canvas = canvas;
    if (video && this.stream && video.srcObject !== this.stream) {
      video.srcObject = this.stream;
      void video.play().catch(() => undefined);
    }
  }

  // ---------- lifecycle ----------
  /** Must be called from a tap/click (unlocks speech and sound). */
  async start(): Promise<void> {
    this.voice.unlock();
    this.set({ stage: "starting", error: null, notices: [] });
    this.startedAt = new Date().toISOString();
    try {
      await this.openStream(this.snap.prefs.facing);
    } catch (e) {
      const err = cameraErrorFrom(e);
      this.set({ stage: "error", error: { code: err.code, message: err.message } });
      return;
    }
    const pref = this.snap.prefs.model;
    const model: LiveModel = pref === "auto" ? initialLiveModel({ mobile: isMobile(), hardwareConcurrency: navigator.hardwareConcurrency, deviceMemoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory }) : pref;
    try {
      await this.loadModel(model);
    } catch (e) {
      stopStream(this.stream);
      this.stream = null;
      this.set({ stage: "error", error: { code: "model", message: e instanceof Error ? e.message : String(e) } });
      return;
    }
    void this.requestWakeLock();
    this.set({ cameraCount: await countCameras() });
    this.beginSetup(0, true);
    this.loop();
  }

  private async openStream(facing: CameraFacing): Promise<void> {
    stopStream(this.stream);
    this.stream = await openCamera(facing);
    const actual = streamFacing(this.stream, facing);
    const v = this.video;
    if (v) {
      v.srcObject = this.stream;
      v.muted = true;
      v.playsInline = true;
      await v.play().catch(() => undefined);
      await new Promise<void>((resolve) => {
        if (v.videoWidth > 0) return resolve();
        const done = () => resolve();
        v.addEventListener("loadedmetadata", done, { once: true });
        setTimeout(done, 3000);
      });
    }
    this.set({ mirrored: actual === "user", videoAspect: v && v.videoWidth > 0 ? v.videoWidth / v.videoHeight : 16 / 9 });
  }

  private async loadModel(model: LiveModel): Promise<void> {
    this.detector?.close();
    const d = new LivePoseDetector(model);
    const info = await d.init();
    this.detector = d;
    this.fps.reset();
    this.modelSince = performance.now();
    this.set({ model, backend: `${info.backend === "worker" ? "worker" : "main thread"}, ${info.delegate}` });
  }

  private async switchModel(model: LiveModel): Promise<void> {
    this.switching = true;
    try {
      await this.loadModel(model);
    } catch (e) {
      this.set({ notices: [...this.snap.notices, `Couldn't switch pose model: ${e instanceof Error ? e.message : String(e)}`] });
    } finally {
      this.switching = false;
    }
  }

  async switchCamera(): Promise<void> {
    const facing: CameraFacing = this.snap.prefs.facing === "user" ? "environment" : "user";
    const prefs = { ...this.snap.prefs, facing };
    savePrefs(prefs);
    this.set({ prefs });
    if (this.snap.stage === "intro" || this.snap.stage === "error" || this.snap.stage === "summary") return;
    this.switching = true;
    try {
      await this.openStream(facing);
      // The camera moved/changed: check the setup again for the current view.
      this.beginSetup(this.snap.viewIndex, false);
    } catch (e) {
      const err = cameraErrorFrom(e);
      this.set({ stage: "error", error: { code: err.code, message: err.message } });
    } finally {
      this.switching = false;
    }
  }

  pause(): void {
    this.set({ paused: "user" });
    this.voice.cancel();
    this.setupThrottler.clearQueue();
    this.engine?.throttler.clearQueue();
  }

  resume(): void {
    this.set({ paused: null });
    if (!this.continueSpokenStep()) this.say("Back to it.");
  }

  /**
   * Pausing cancels speech, and the briefing / "move the phone" steps move on when their speech
   * ends, so restart those steps on resume. Returns true if it did.
   */
  private continueSpokenStep(): boolean {
    if (this.snap.stage === "brief" && this.lastSetup) {
      this.beginBrief();
      return true;
    }
    if (this.snap.stage === "moving") {
      this.beginSetup(this.snap.viewIndex, false);
      return true;
    }
    return false;
  }

  /** Skip the rest of this view (go to the next view or the summary). During the brief: skip the brief and start the reps. */
  skipView(): void {
    if (this.snap.stage === "brief") return this.startReps();
    if (this.snap.stage === "setup" || this.snap.stage === "reps" || this.snap.stage === "moving") this.advance();
  }

  finishNow(): void {
    if (this.engine && !this.engines.includes(this.engine)) this.engines.push(this.engine);
    this.engine = null;
    this.finish();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.voice.dispose();
    this.detector?.close();
    this.detector = null;
    stopStream(this.stream);
    this.stream = null;
    void this.wakeLock?.release().catch(() => undefined);
    this.wakeLock = null;
    if (this.snap.stage !== "intro" && this.snap.stage !== "summary") this.set({ stage: "intro", hud: null, setup: null });
  }

  private onVisibility = (): void => {
    if (document.hidden) {
      if (this.snap.paused !== "hidden") {
        this.set({ paused: "hidden" });
        this.voice.cancel();
        this.setupThrottler.clearQueue();
        this.engine?.throttler.clearQueue();
      }
    } else if (this.snap.paused === "hidden") {
      this.set({ paused: null });
      void this.requestWakeLock();
      if (!this.continueSpokenStep() && (this.snap.stage === "setup" || this.snap.stage === "reps")) this.say("Back to it.");
    }
  };

  private async requestWakeLock(): Promise<void> {
    try {
      // Web: Screen Wake Lock; phone app: the keep-awake plugin (see platform/native.ts).
      const release = await keepScreenOn();
      void this.wakeLock?.release();
      this.wakeLock = { release: async () => release() };
    } catch {
      /* not supported or denied: the screen may sleep; the UI suggests keeping it awake */
    }
  }

  // ---------- speech ----------
  /** Says `text` (a few words) and shows `show` (the detail, when there is more). */
  private say(text: string, then?: () => void, show = text): void {
    this.set({ caption: show });
    this.voice.speak(text, this.snap.prefs.voice, then);
  }

  private sayCue(cue: CueRequest, throttler: CueThrottler): void {
    // Sequence calls ("Reach back") get no beep or flash: they are timing, not judgement.
    const kind = cue.kind === "fault" ? "fix" : cue.kind === "fixed" || cue.kind === "praise" ? "good" : null;
    const v = this.snap.prefs.voice;
    if (kind && v.beep) this.voice.beep(kind, v);
    this.set({ caption: cue.show ?? cue.text, ...(kind && v.flash ? { flashAt: Date.now(), flashKind: kind } : {}) });
    if (kind && v.flash) setTimeout(() => this.set({ flashKind: null }), 400);
    this.voice.speak(cue.text, v, () => throttler.done(performance.now()));
  }

  // ---------- flow ----------
  private context(viewIndex: number, calib?: SetupState | null): LiveContext {
    const v = this.script.views[viewIndex]!;
    const vid = this.video;
    return {
      style: this.style,
      handedness: this.handedness,
      view: v.view,
      framing: viewFraming(v),
      aspect: vid && vid.videoWidth > 0 ? vid.videoWidth / vid.videoHeight : this.snap.videoAspect,
      targetDir: v.view === "side" ? targetDirFromSide(this.snap.targetSide) : null,
      bodyHeight: calib?.bodyHeight ?? null,
      maxShoulderWidth: calib?.maxShoulderWidth ?? null,
    };
  }

  private makeSetupTracker(): SetupTracker {
    const i = this.snap.viewIndex;
    const v = this.script.views[i]!;
    return new SetupTracker(this.context(i), { needsTarget: v.needsTarget && this.snap.targetSideSource === "user", required: v.requiredLandmarks });
  }

  private beginSetup(viewIndex: number, first: boolean): void {
    this.briefToken++;
    this.engine = null;
    this.completingSince = null;
    this.set({ stage: "setup", viewIndex, hud: null, setup: { primary: "no-person", issues: ["no-person"], text: "Getting the camera ready…", progress: 0 } });
    this.setupTracker = this.makeSetupTracker();
    const v = this.script.views[viewIndex]!;
    const intro = first ? `${this.drill.name.replace(/\s*\(Live\)$/, "")}. ` : "";
    // Said: the drill and the view. The framing and placement are on the setup card.
    const text = `${intro}${VIEW_LABEL[v.view]}.`;
    const show = `${text} ${FRAMING_TEXT[viewFraming(v)].say} ${v.placement}`;
    this.set({ caption: show });
    // Through the setup throttler, so setup corrections wait until this has been said.
    this.setupThrottler.offer({ key: `placement-${viewIndex}-${Date.now()}`, text, show, kind: "info", priority: 90, maxDelayMs: 10000 }, performance.now());
  }

  /**
   * Reads the view's how-to out in full (the person stands away from the phone and can't read the
   * screen), the safety line at the drill's first view, then "Go." (or "Free reps. Go."). "Next
   * view" during the brief skips the rest of it and starts the reps.
   */
  private beginBrief(): void {
    const token = ++this.briefToken;
    const v = this.script.views[this.snap.viewIndex]!;
    this.set({ stage: "brief", setup: null });
    const free = !!this.script.sequence && this.snap.freeReps;
    const first = this.engines.length === 0;
    const said = [v.instructions, ...(first ? [this.script.safety] : []), free ? "Free reps. Go." : "Go."];
    // The intro is only shown (no filler is said).
    const shown = [...(first ? [this.script.intro] : []), ...said.slice(0, -1), ...(free ? ["Free reps: I won't call the steps. Do whole reps at your own pace, and I'll give you one tip after each."] : []), "Go when you're ready."];
    this.set({ caption: shown.join(" ") });
    const next = (k: number) => {
      if (token !== this.briefToken || this.disposed || this.snap.paused) return;
      if (k >= said.length) return this.startReps();
      this.voice.speak(said[k]!, this.snap.prefs.voice, () => next(k + 1));
    };
    next(0);
  }

  /** The brief is over (or skipped): coach the reps. */
  private startReps(): void {
    const calib = this.lastSetup;
    if (this.snap.stage !== "brief" || !calib) return;
    this.briefToken++;
    this.voice.cancel();
    const i = this.snap.viewIndex;
    const th = new CueThrottler();
    th.rate = this.snap.prefs.voice.rate;
    this.engine = new LiveViewEngine(this.script, i, this.context(i, calib), th, { tempo: this.snap.tempo, freeReps: this.snap.freeReps, speechLatencyMs: this.voice.latency.latencyMs });
    this.set({ stage: "reps" });
  }

  private advance(): void {
    if (this.engine && !this.engines.includes(this.engine)) this.engines.push(this.engine);
    this.engine = null;
    const next = this.snap.viewIndex + 1;
    if (next >= this.script.views.length) return this.finish();
    const token = ++this.briefToken;
    const nv = this.script.views[next]!;
    this.set({ stage: "moving", viewIndex: next, hud: null });
    this.say(
      MOVE_PHONE_SAY[nv.view],
      () => {
        if (token === this.briefToken) this.beginSetup(next, false);
      },
      `Nice work. ${MOVE_PHONE[nv.view]} Keep it out of the disc's line.`,
    );
  }

  private finish(): void {
    this.briefToken++;
    cancelAnimationFrame(this.raf);
    const reps: RepResult[] = this.engines.flatMap((e) => e.reps);
    const summary = buildSummary(this.drill.id, this.script, reps, { startedAt: this.startedAt || new Date().toISOString(), endedAt: new Date().toISOString() });
    this.set({ stage: "summary", summary, hud: null, setup: null });
    const fault = summary.mostCommonFault ? ` The one to work on: ${summary.mostCommonFault.label}.` : "";
    this.say("Done. Check your phone.", undefined, `Done. ${summary.totalReps} reps.${fault}`);
    stopStream(this.stream);
    this.stream = null;
    this.detector?.close();
    this.detector = null;
    void this.wakeLock?.release().catch(() => undefined);
    this.wakeLock = null;
    const seq = this.script.sequence !== undefined;
    const freeReps = seq && this.snap.freeReps;
    void saveLiveSessionSummary(summary, { freeReps, tempo: seq && !freeReps ? this.snap.tempo : null }).then((saved) => this.set({ saved }));
  }

  // ---------- frame loop ----------
  private loop = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const d = this.detector, v = this.video;
    if (!d || !v || this.switching || this.snap.paused || d.isBusy) return;
    d.detect(v)
      .then((l) => {
        if (l === undefined || this.disposed) return;
        this.onPose(l, performance.now());
      })
      .catch((e) => {
        console.warn("[live] pose detection failed", e);
      });
  };

  private onPose(l: Landmark[] | null, t: number): void {
    if (this.snap.paused) return;
    this.lastLandmarks = l;
    this.fps.tick(t);
    if (t - this.lastAdvice > 1000) {
      this.lastAdvice = t;
      this.checkSpeed(t);
    }
    const stage = this.snap.stage;
    let arc: Parameters<typeof drawOverlay>[2]["arc"] = null;
    let arrow: 1 | -1 | null = null;
    let edge: CheckStatus = "unknown";

    if (stage === "setup" && this.setupTracker) {
      const st = this.setupTracker.step(l, t);
      this.lastSetup = st;
      this.maybeAdoptTarget(st);
      const f = facingOf(l, this.snap.videoAspect);
      const primary = st.primary;
      const framing = viewFraming(this.script.views[this.snap.viewIndex]!);
      const text = primary ? setupText(primary, f, framing, st.hiddenRole) : st.progress > 0 ? "Looks good. Hold still…" : "Checking…";
      edge = primary === "no-person" ? "fail" : primary ? "warn" : st.progress > 0 ? "pass" : "unknown";
      if (primary === "shift-image-left") arrow = -1;
      if (primary === "shift-image-right") arrow = 1;
      if (primary) {
        const say = setupText(primary, f, framing, st.hiddenRole).say;
        this.setupThrottler.offer({ key: `setup:${primary}`, text: say, kind: "setup", priority: 50, maxDelayMs: 3000 }, t);
      }
      const cue = this.setupThrottler.next(t);
      if (cue) this.sayCue(cue, this.setupThrottler);
      if (t - this.lastHud > 100) {
        this.lastHud = t;
        this.set({ setup: { primary, issues: st.issues, text: typeof text === "string" ? text : text.show, progress: st.progress }, fps: this.fps.fps() });
      }
      if (st.ready) {
        this.voice.cancel();
        this.beginBrief();
      }
    } else if (stage === "reps" && this.engine) {
      if (this.voice.latency.measured) this.engine.setSpeechLatency(this.voice.latency.latencyMs);
      const out = this.engine.step(l, t);
      if (out.cue) this.sayCue(out.cue, this.engine.throttler);
      const focus = out.focus;
      if (focus && !focus.afterRep) {
        const spec = this.engine.checks.find((c) => c.id === focus.id);
        const pts = spec && isLiveCheck(spec) ? arcLandmarks(spec.measure, this.style, this.handedness, l) : null;
        if (pts) arc = { points: pts, status: focus.status, text: formatValue(focus.value, focus.unit) };
      }
      edge = out.personVisible ? (focus?.status ?? "unknown") : "fail";
      if (t - this.lastHud > 100 || out.rep) {
        this.lastHud = t;
        this.set({
          hud: { count: out.count, target: out.target, focus, checks: out.checks, personVisible: out.personVisible, sequence: out.sequence },
          fps: this.fps.fps(),
          speechDelayMs: this.voice.latency.measured ? Math.round(this.voice.latency.latencyMs) : null,
        });
      }
      if (out.viewComplete && this.completingSince === null) this.completingSince = t;
      if (this.completingSince !== null && t - this.completingSince > 1200 && !this.engine.throttler.isBusy(t)) {
        this.completingSince = null;
        this.advance();
      }
    }
    if (edge !== this.snap.edge) this.set({ edge });
    if (this.canvas) {
      const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
      if (w > 0 && h > 0) {
        const layout = overlayLayout(w, h, poseBounds(l), this.snap.layout?.side ?? null);
        if (!sameLayout(layout, this.snap.layout)) this.set({ layout });
        const minimal = this.snap.prefs.overlay === "minimal";
        drawOverlay(this.canvas, l, { mirror: this.snap.mirrored, arc, arrow, arcPx: layout.arcPx, arcRadiusPx: layout.arcRadiusPx, skeleton: !minimal });
      }
    }
  }

  /** Side view, target side not chosen by hand: follow the stance once it is consistent (shown as "detected", not said). */
  private maybeAdoptTarget(st: SetupState): void {
    const v = this.script.views[this.snap.viewIndex]!;
    if (!v.needsTarget || this.snap.targetSideSource === "user" || st.detectedTargetDir === null) return;
    const side = sideFromDir(st.detectedTargetDir);
    if (side === this.snap.targetSide && this.snap.targetSideSource === "auto") return;
    this.set({ targetSide: side, targetSideSource: "auto" });
    this.setupTracker?.setContext(this.context(this.snap.viewIndex));
  }

  private checkSpeed(t: number): void {
    const d = this.detector;
    if (!d) return;
    const fps = this.fps.fps();
    const advice = adviseModel(d.model, fps, t - this.modelSince, this.snap.prefs.model === "auto");
    if (advice.action === "step-down") {
      this.set({ notices: [...this.snap.notices, `This device managed about ${Math.round(fps ?? 0)} frames a second, so the coach switched to the faster pose model.`] });
      void this.switchModel(advice.to);
    } else if (advice.action === "warn-slow") {
      const msg = "Tracking is slow on this device. Cues may lag, and timing checks will be skipped.";
      if (!this.snap.notices.includes(msg)) this.set({ notices: [...this.snap.notices, msg] });
    }
  }

  /** For tests/diagnostics. */
  get landmarks(): Landmark[] | null {
    return this.lastLandmarks;
  }
  get setupState(): SetupState | null {
    return this.lastSetup;
  }
}
