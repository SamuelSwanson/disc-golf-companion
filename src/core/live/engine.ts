/**
 * The live coach for ONE camera view of a drill: frames in → rep count, live check status,
 * per-rep results and (throttled) cues out. Pure TypeScript; time is passed in.
 *
 * Cue policy (see LiveScript.repType). The quiet coach (issue #53): at most one fault cue per rep,
 * only when something is off; a good rep gets silence, or a short praise now and then.
 * - hold / slow-rep: a cue during the rep for a live fault that lasts ~0.6 s (one per rep), and
 *   a short "better" when a cued fault is fixed. A hold says the rep number when it counts (that's
 *   the signal to let go).
 * - full-speed-rep / workout-rep: nothing during the rep; at most one short cue right after it.
 * - sequence: the coach calls the steps (sequence.ts); at most one short cue after the rep.
 *   With free reps on, nothing is called: the steps are tracked silently.
 * - The same fault on two reps in a row is said once, then the coach stays quiet for a rep.
 * - A clean rep is praised every PRAISE_EVERY-th time; otherwise nothing is said.
 * - Window checks (held, steps, sway, gap, rate, or any check with a window) are judged and cued
 *   after the rep.
 */
import { StatusSmoother, type Direction } from "./classify";
import { resolveLiveCheck, type ResolvedCheck } from "./ideal";
import { evaluateCheck, type RepCheckResult } from "./checks";
import { SourceReader } from "./condition";
import { computeSource } from "./metrics";
import { CueThrottler, estimateSpeechMs, type CueRequest } from "./cueThrottler";
import type { EventTimes, TimedFrame } from "./events";
import { RepCounter, type RepPhase } from "./repCounter";
import { SequenceRunner, sequenceForView, type SequencePhase, type SequenceStepResult } from "./sequence";
import {
  checkUnit,
  isLiveCheck,
  type BlockReason,
  type CheckStatus,
  type EventRef,
  type LiveCheckSpec,
  type LiveContext,
  type LiveScript,
  type LiveUnit,
  type LiveView,
  type LiveViewSpec,
  type Tempo,
} from "./types";
import type { Landmark } from "../pose/types";

export type { RepCheckResult } from "./checks";

export interface LiveCheckState {
  id: string;
  label: string;
  status: CheckStatus;
  direction: Direction;
  value: number | null;
  unit: LiveUnit;
  reason?: BlockReason;
  /** True for checks that are only judged after the rep (window checks). */
  afterRep: boolean;
}

export interface RepResult {
  view: LiveView;
  index: number;
  startMs: number;
  endMs: number;
  checks: RepCheckResult[];
  /** Sequence drills: when each step was reached. */
  steps?: SequenceStepResult[];
}

export interface SequenceStatus {
  phase: SequencePhase;
  /** Step being waited for (−1 when not running). */
  stepIndex: number;
  total: number;
  /** The current step's call, for the screen (null with free reps). */
  cue: string | null;
  tempo: Tempo;
  /** Free reps: no calls, one cue after each rep. */
  freeReps: boolean;
}

export interface StepOutput {
  phase: RepPhase | SequencePhase;
  count: number;
  target: number;
  signal: number | null;
  personVisible: boolean;
  checks: LiveCheckState[];
  /** The check to show on screen (worst current status, priority order). */
  focus: LiveCheckState | null;
  rep: RepResult | null;
  cue: CueRequest | null;
  viewComplete: boolean;
  sequence: SequenceStatus | null;
}

export interface EngineOptions {
  tempo?: Tempo;
  /** Sequence drills: free reps (no step calls, one cue after each rep). */
  freeReps?: boolean;
  /** Measured speech start delay (ms). */
  speechLatencyMs?: number;
  /** Reps to do, in place of the view's own repTarget (a 2-week plan day sets its own). */
  repTarget?: number;
}

export const ENGINE_PARAMS = {
  faultAfterMs: 600,
  fixedAfterMs: 400,
  cantSeeAfterMs: 2000,
  cantSeeCooldownMs: 20000,
  lostAfterMs: 1500,
  /** Frame history kept for window checks (a rep plus its lead-in must fit). */
  historyMs: 12000,
  /** Extra history before the rep start used to find events (e.g. the plant). */
  timingLeadMs: 900,
  /** The same fault is cued on at most this many reps in a row, then skipped for a rep. */
  maxSameFaultReps: 1,
  /** Clean reps: praise the 1st, then every this-many-th (the others get silence). */
  praiseEvery: 3,
} as const;

const PRIORITY = { lost: 100, fixed: 80, count: 70, fault: 50, praise: 30, cantSee: 10 } as const;

export class LiveViewEngine {
  readonly view: LiveViewSpec;
  /** This view's checks, with their thresholds for this session (ideal ranges filled in). */
  readonly checks: ResolvedCheck[];
  readonly throttler: CueThrottler;
  private counter: RepCounter | null = null;
  private runner: SequenceRunner | null = null;
  private reader = new SourceReader();
  private smoothers = new Map<string, StatusSmoother>();
  private history: TimedFrame[] = [];
  private faultSpoken = new Set<string>();
  private unknownSince = new Map<string, number>();
  private lastPerson = -Infinity;
  private repCueHistory: (string | null)[] = [];
  private variant = new Map<string, number>();
  private lastWindow = new Map<string, RepCheckResult>();
  private praiseCount = 0;
  private seqCount = 0;
  /** Live (during-rep) fault cues: the check cued in this rep and in the one before (one per rep, not twice in a row). */
  private inRepBefore = false;
  private repLiveFault: string | null = null;
  private prevRepLiveFault: string | null = null;
  private latencyMs: number;
  /** Reps that complete the view. */
  readonly target: number;
  readonly reps: RepResult[] = [];

  constructor(
    readonly script: LiveScript,
    viewIndex: number,
    private ctx: LiveContext,
    throttler?: CueThrottler,
    opts: EngineOptions = {},
  ) {
    const v = script.views[viewIndex];
    if (!v) throw new RangeError(`No view ${viewIndex}`);
    this.view = v;
    this.checks = script.checks.filter((c) => c.views.includes(v.view)).map((c) => resolveLiveCheck(c, ctx.style, v.view));
    this.throttler = throttler ?? new CueThrottler();
    this.latencyMs = opts.speechLatencyMs ?? 250;
    this.target = opts.repTarget ?? v.repTarget;
    if (script.repType === "sequence") {
      if (!script.sequence) throw new Error("A sequence drill needs `sequence`");
      // Per-view step detectors and ready position (detectByView / readyByView).
      this.runner = new SequenceRunner(sequenceForView(script.sequence, v.view), {
        tempo: opts.tempo ?? script.sequence.defaultTempo,
        speechLatencyMs: this.latencyMs,
        speechMs: (text) => estimateSpeechMs(text, undefined, this.throttler.rate),
        freeReps: opts.freeReps === true,
      });
    } else {
      if (!v.rep) throw new Error(`View ${v.view} needs \`rep\``);
      this.counter = new RepCounter(v.rep);
    }
    for (const c of this.checks) if (isLiveCheck(c)) this.smoothers.set(c.id, new StatusSmoother(c));
  }

  get context(): LiveContext {
    return this.ctx;
  }

  setContext(ctx: LiveContext): void {
    this.ctx = ctx;
  }

  setSpeechLatency(ms: number): void {
    this.latencyMs = ms;
    this.runner?.setSpeechLatency(ms);
  }

  setTempo(t: Tempo): void {
    this.runner?.setTempo(t);
  }

  /** Sequence drills: switch free reps on/off (a rep in progress is dropped). */
  setFreeReps(on: boolean): void {
    if (!this.runner || this.runner.freeReps === on) return;
    this.runner.setFreeReps(on);
    this.throttler.clearQueue();
  }

  get freeReps(): boolean {
    return this.runner?.freeReps ?? false;
  }

  get count(): number {
    return this.counter ? this.counter.count : this.seqCount;
  }

  private pick(key: string, options: readonly string[]): string {
    const i = this.variant.get(key) ?? 0;
    this.variant.set(key, i + 1);
    return options[i % options.length] ?? "";
  }

  private faultText(c: LiveCheckSpec, dir: Direction): string | null {
    const opts = dir === "above" ? c.cues.aboveMax : c.cues.belowMin;
    return opts && opts.length ? this.pick(`${c.id}:${dir}`, opts) : null;
  }

  /** Feed one frame. `landmarks` null = nobody detected. */
  step(landmarks: Landmark[] | null, t: number): StepOutput {
    const P = ENGINE_PARAMS;
    const type = this.script.repType;
    const liveCues = type === "hold" || type === "slow-rep";
    if (landmarks) this.lastPerson = t;
    const personVisible = t - this.lastPerson <= P.lostAfterMs;

    this.history.push({ t, landmarks });
    while (this.history.length && this.history[0]!.t < t - P.historyMs) this.history.shift();

    let rep: RepResult | null = null;
    let signal: number | null = null;
    let inRep = false;
    let phase: RepPhase | SequencePhase;
    let seqStatus: SequenceStatus | null = null;
    let directCue: CueRequest | null = null;

    if (this.counter) {
      const spec = this.view.rep!;
      signal = this.reader.read(spec.signal, spec.transform, landmarks, this.ctx, t);
      const events = this.counter.update(signal, t);
      inRep = this.counter.phase === "active" || this.counter.phase === "held";
      phase = this.counter.phase;
      for (const e of events) if (e.type === "complete") rep = this.finishRep(e.count, e.startMs, e.endMs, t);
    } else {
      const runner = this.runner!;
      const u = runner.update((c) => this.reader.read(c.source, c.transform, landmarks, this.ctx, t), personVisible, this.throttler.isBusy(t) || this.throttler.hasWaiting, t);
      if (u.cue) directCue = this.throttler.sayNow({ key: u.cue.key, text: u.cue.text, kind: u.cue.kind === "reset" ? "info" : "step", priority: 90 }, t);
      if (u.rep?.completed) {
        this.seqCount++;
        const known: EventTimes = {};
        for (const s of u.rep.steps) {
          known[`step:${s.id}`] = s.onsetMs === null ? { t: null, reason: "no-event" } : { t: s.onsetMs };
          known[`step:${s.id}:end`] = s.reachedMs === null ? { t: null, reason: "no-event" } : { t: s.reachedMs };
        }
        rep = this.finishRep(this.seqCount, u.rep.startMs, u.rep.endMs, t, known, u.rep.steps);
      }
      inRep = u.phase === "running";
      phase = u.phase;
      const steps = this.script.sequence!.steps;
      const free = runner.freeReps;
      seqStatus = { phase: u.phase, stepIndex: u.stepIndex, total: steps.length, cue: !free && u.stepIndex >= 0 ? steps[u.stepIndex]!.cue : null, tempo: runner.tempo, freeReps: free };
    }
    if (inRep && !this.inRepBefore) {
      this.prevRepLiveFault = this.repLiveFault;
      this.repLiveFault = null;
    }
    this.inRepBefore = inRep;

    // Live per-frame checks (value checks without a window); window checks show the last rep.
    const states: LiveCheckState[] = [];
    for (const c of this.checks) {
      if (!isLiveCheck(c)) {
        const last = this.lastWindow.get(c.id);
        states.push({ id: c.id, label: c.label, status: last?.status ?? "unknown", direction: last?.direction ?? null, value: last?.value ?? null, unit: checkUnit(c.measure), reason: last?.reason, afterRep: true });
        continue;
      }
      const m = c.measure as Extract<LiveCheckSpec["measure"], { kind: "value" }>;
      const mv = computeSource(m.source, landmarks, this.ctx);
      const raw = mv.value;
      const reason = mv.reason;
      const sm = this.smoothers.get(c.id)!;
      const s = sm.update(raw, t);
      states.push({ id: c.id, label: c.label, status: s.status, direction: s.direction, value: s.value, unit: checkUnit(c.measure), reason, afterRep: false });

      if (s.status === "unknown" && personVisible) {
        if (!this.unknownSince.has(c.id)) this.unknownSince.set(c.id, t);
      } else this.unknownSince.delete(c.id);

      if (!liveCues || !personVisible) continue;
      // One live fault cue per rep, and not the same one as in the rep before.
      if (inRep && s.status === "fail" && s.sinceMs >= P.faultAfterMs && this.repLiveFault === null && this.prevRepLiveFault !== c.id) {
        const text = this.faultText(c, s.direction);
        if (text && !this.throttler.coolingDown(`${c.id}:fault`, t)) {
          this.throttler.offer({ key: `${c.id}:fault`, text, kind: "fault", priority: PRIORITY.fault - this.checks.indexOf(c) }, t);
        }
      } else if (s.status === "pass" && this.faultSpoken.has(c.id) && s.sinceMs >= P.fixedAfterMs) {
        this.throttler.offer({ key: `${c.id}:fixed`, text: c.cues.fixed, kind: "fixed", priority: PRIORITY.fixed, cooldownMs: 4000 }, t);
        this.faultSpoken.delete(c.id);
      }
      const us = this.unknownSince.get(c.id);
      if (inRep && us !== undefined && t - us >= P.cantSeeAfterMs) {
        this.throttler.offer({ key: `${c.id}:cant-see`, text: c.cues.cantSee, kind: "info", priority: PRIORITY.cantSee, cooldownMs: P.cantSeeCooldownMs }, t);
      }
    }

    if (!personVisible) {
      this.throttler.offer({ key: "lost", text: "Step back into the picture.", show: "I can't see you. Step back into the picture.", kind: "lost", priority: PRIORITY.lost, cooldownMs: 8000 }, t);
    }

    const cue = directCue ?? this.throttler.next(t);
    if (cue?.kind === "fault") {
      // Only count a fault as "spoken" once it was actually said; then no other live fault this rep.
      for (const c of this.checks)
        if (cue.key === `${c.id}:fault`) {
          this.faultSpoken.add(c.id);
          this.repLiveFault = c.id;
          this.throttler.drop((q) => q.kind === "fault" && q.key.endsWith(":fault"));
        }
    }
    const order: CheckStatus[] = ["fail", "warn", "pass", "unknown"];
    const liveStates = states.filter((s) => !s.afterRep);
    const focus = [...(liveStates.length ? liveStates : states)].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))[0] ?? null;
    return {
      phase,
      count: this.count,
      target: this.target,
      signal,
      personVisible,
      checks: states,
      focus,
      rep,
      cue,
      viewComplete: this.count >= this.target,
      sequence: seqStatus,
    };
  }

  /** Default window for a check: the whole rep, or (sequence) the step it is attached to. */
  private defaultWindow(c: LiveCheckSpec): { from: EventRef; to: EventRef } {
    const steps = this.script.sequence?.steps;
    if (this.runner && steps) {
      const i = steps.findIndex((s) => s.checks?.includes(c.id));
      if (i >= 0) return { from: i === 0 ? "rep-start" : `step:${steps[i - 1]!.id}`, to: `step:${steps[i]!.id}:end` };
    }
    return { from: "rep-start", to: "rep-end" };
  }

  /**
   * A check as judged at the current tempo, or null when it isn't judged at this tempo:
   * - `tempos` limits the tempos it's judged at; `tempoPass` replaces its limits at a tempo.
   * - Otherwise, at slow tempo a timing check spanning several step calls keeps only its LOWER
   *   limit: the coach's pause between calls can only make the gap longer, but the order (e.g.
   *   hips not before the plant) still means something. With no lower limit it isn't judged.
   * Free reps and non-sequence drills judge everything as written.
   */
  checkAtTempo(c: ResolvedCheck): ResolvedCheck | null {
    const runner = this.runner;
    if (!runner || runner.freeReps) return c;
    const tempo = runner.tempo;
    if (c.tempos && !c.tempos.includes(tempo)) return null;
    const own = c.tempoPass?.[tempo];
    if (own) {
      // Keep the view's "rough" leniency (red shown as amber): it needs a watch band, so the
      // tempo's amber margin becomes one.
      const w = own.warnMargin;
      const watch = c.rough ? { min: own.pass.min === undefined ? undefined : own.pass.min - w, max: own.pass.max === undefined ? undefined : own.pass.max + w } : undefined;
      return { ...c, pass: { ...own.pass }, warnMargin: w, watch, rough: c.rough };
    }
    if (tempo === "slow" && this.spansCalls(c)) {
      if (c.pass.min === undefined) return null;
      return { ...c, pass: { min: c.pass.min }, ...(c.watch ? { watch: { min: c.watch.min } } : {}) };
    }
    return c;
  }

  /**
   * A timing check whose gap can contain the coach's pause between two step calls. Body events
   * (plant, hip turn…) can fall in any step, so only a gap between two moments of the SAME step
   * is known not to.
   */
  private spansCalls(c: LiveCheckSpec): boolean {
    if (c.measure.kind !== "gap") return false;
    const stepOf = (e: EventRef) => (e.startsWith("step:") ? e.split(":")[1]! : null);
    const a = stepOf(c.measure.from), b = stepOf(c.measure.to);
    return a === null || a !== b;
  }

  private finishRep(count: number, startMs: number, endMs: number, t: number, known: EventTimes = {}, steps?: SequenceStepResult[]): RepResult {
    const frames = this.history.filter((f) => f.t >= startMs - ENGINE_PARAMS.timingLeadMs && f.t <= endMs);
    const events: EventTimes = { "rep-start": { t: startMs }, "rep-end": { t: endMs }, ...known };
    const results: RepCheckResult[] = this.checks.map((c) => {
      const judged = this.checkAtTempo(c);
      if (!judged) return { id: c.id, status: "unknown", direction: null, value: null, reason: "tempo" };
      return evaluateCheck(judged, frames, events, this.ctx, this.defaultWindow(c));
    });
    for (const r of results) if (!isLiveCheck(this.checks.find((c) => c.id === r.id)!)) this.lastWindow.set(r.id, r);
    const rep: RepResult = { view: this.view.view, index: count, startMs, endMs, checks: results, ...(steps ? { steps } : {}) };
    this.reps.push(rep);
    this.repCues(rep, t);
    return rep;
  }

  /** Builds the one cue said right after a rep (often none: a good rep mostly gets silence). */
  private repCues(rep: RepResult, t: number): void {
    const type = this.script.repType;
    const liveCues = type === "hold" || type === "slow-rep";
    // A hold says its number when it counts: that's when to let go.
    const numbered = type === "hold";
    // Faults to consider after the rep: all checks, except live ones (cued during the rep). None
    // when a live fault was already cued in this rep: one cue per rep.
    let fault: { c: LiveCheckSpec; dir: Direction } | null = null;
    for (const c of this.checks) {
      if (this.repLiveFault !== null) break;
      if (liveCues && isLiveCheck(c)) continue;
      const r = rep.checks.find((x) => x.id === c.id)!;
      if (r.status === "fail") {
        fault = { c, dir: r.direction };
        break;
      }
    }
    // The same fault on consecutive reps: said once, then a quiet rep (maxSameFaultReps).
    if (fault) {
      const key = `${fault.c.id}:${fault.dir}`;
      const recent = this.repCueHistory.slice(-ENGINE_PARAMS.maxSameFaultReps);
      if (recent.length === ENGINE_PARAMS.maxSameFaultReps && recent.every((k) => k === key)) fault = null;
    }
    const faultText = fault ? this.faultText(fault.c, fault.dir) : null;
    this.repCueHistory.push(fault && faultText ? `${fault.c.id}:${fault.dir}` : null);

    const allPass = rep.checks.length > 0 && rep.checks.every((r) => r.status === "pass" || r.status === "unknown") && rep.checks.some((r) => r.status === "pass");
    // A fault cued after the previous rep that now passes → say so.
    const prevKey = this.repCueHistory.length >= 2 ? this.repCueHistory[this.repCueHistory.length - 2] : null;
    const fixedCheck = prevKey && !fault ? this.checks.find((c) => prevKey.startsWith(`${c.id}:`) && rep.checks.find((r) => r.id === c.id)?.status === "pass") : undefined;

    const withNumber = (s: string) => (numbered ? `${rep.index}. ${s}` : s);
    let text: string;
    if (faultText) text = withNumber(faultText);
    else if (fixedCheck) text = withNumber(fixedCheck.cues.fixed);
    // A clean rep: praise now and then, otherwise silence.
    else if (allPass && this.praiseCount++ % ENGINE_PARAMS.praiseEvery === 0) {
      const c = this.checks.find((x) => rep.checks.find((r) => r.id === x.id)?.status === "pass")!;
      text = withNumber(this.pick(`${c.id}:pass`, c.cues.pass));
    } else text = numbered ? `${rep.index}.` : "";
    if (!text) return;
    this.throttler.offer(
      {
        key: `rep-${rep.index}`,
        text,
        kind: faultText ? "fault" : fixedCheck ? "fixed" : "count",
        priority: PRIORITY.count,
        // Sequence feedback waits for the last call to finish, so it may wait longer.
        maxDelayMs: type === "sequence" ? 5000 : 2500,
      },
      t,
    );
  }
}

