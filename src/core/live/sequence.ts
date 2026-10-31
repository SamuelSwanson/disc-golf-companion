/**
 * Coached sequence: the coach calls each step of a movement ("Reach back… Plant… Fire the hips…")
 * and WAITS until the body has done it before calling the next one. Pure; time is passed in.
 *
 * - Each step has a pose detector with hysteresis (PoseCondition), a timeout after which it gives
 *   a gentle re-cue, and (in the engine) optional checks judged over that step.
 * - Tempo: slow = a clear pause after each step before the next call; medium = the next call is
 *   started early, predicted from how fast the body approaches the step, so that it is HEARD as
 *   the step completes; game = only the first step is called, the rest is tracked silently and
 *   the feedback comes after.
 * - Speech has latency (the time from asking the browser to speak until sound starts, measured
 *   live by the page). Calls are started that much earlier, so they land on time.
 * - Free reps (`freeReps`): no calls at all. The steps become silent detectors: a rep starts when
 *   step 1 is seen, each later step must follow within its timeout, and the rep counts when the
 *   last step is done. Hold times are ignored except on the last step, which counts when it has
 *   been held OR when the body moves out of it (a full-speed rep passes straight through). A rep
 *   that stalls is dropped silently. Tempo doesn't apply. The engine gives one cue after each rep.
 */
import { ConditionTracker } from "./condition";
import type { LiveView, PoseCondition, SequenceSpec, Tempo } from "./types";

export interface TempoParams {
  /** Pause between the body completing one step and HEARING the next call. */
  gapMs: number;
  /** Step hold times are multiplied by this (a game-speed move doesn't pause). */
  holdScale: number;
  /** Start the next call early, predicted from the approach speed. */
  predictive: boolean;
  /** Call every step (false = only the first). */
  callAll: boolean;
  /** Be still / in the start position this long before step 1 is called. */
  readyMs: number;
}

/** Free reps: nothing is called, holds are ignored (except the last step's; see update). */
export const FREE_REP_PARAMS: TempoParams = { gapMs: 0, holdScale: 0, predictive: false, callAll: false, readyMs: 500 };

/** Placeholder tuning (untested on real sessions). */
export const TEMPO_PARAMS: Record<Tempo, TempoParams> = {
  slow: { gapMs: 900, holdScale: 1, predictive: false, callAll: true, readyMs: 1000 },
  medium: { gapMs: 250, holdScale: 0.6, predictive: true, callAll: true, readyMs: 700 },
  game: { gapMs: 0, holdScale: 0, predictive: false, callAll: false, readyMs: 700 },
};

export const SEQUENCE_PARAMS = {
  /** Re-cues per step before the rep is abandoned. */
  maxReCues: 2,
  /** Medium tempo: start the next call when the predicted arrival is within latency + this. */
  preCueMarginMs: 150,
  /** Medium tempo: let the current call be heard this long before starting the next one early. */
  minHeardMs: 350,
  /** Abandon the rep if the person is out of sight this long. */
  lostMs: 1500,
  /** Free reps: the rep's window starts this long before step 1 was first seen (ms). */
  freeLeadMs: 1000,
  /** Say the ready cue at most this often while waiting. */
  readyCueEveryMs: 15000,
  /** Wait this long in the start position before reminding. */
  readyCueAfterMs: 5000,
} as const;

export type SequencePhase = "waiting-ready" | "running" | "rest";

export interface SequenceCue {
  key: string;
  text: string;
  kind: "step" | "re-cue" | "ready" | "reset";
  stepIndex: number;
}

export interface SequenceStepResult {
  id: string;
  /** When the body got into the step (the detector turned on), ms. */
  onsetMs: number | null;
  /** When the step counted as done (after its hold), ms. */
  reachedMs: number | null;
  reCues: number;
  /** When its call was started (ms), or null if never called (game speed). */
  calledMs: number | null;
}

export interface SequenceRepRaw {
  startMs: number;
  endMs: number;
  completed: boolean;
  steps: SequenceStepResult[];
}

export interface SequenceUpdate {
  phase: SequencePhase;
  /** Step being waited for (−1 when not running). */
  stepIndex: number;
  cue: SequenceCue | null;
  /** Set on the frame a rep finishes (completed or abandoned). */
  rep: SequenceRepRaw | null;
}

export interface SequenceOptions {
  tempo: Tempo;
  /** Measured speech start delay (ms). */
  speechLatencyMs: number;
  /** How long a text takes to say (ms), without the start delay. */
  speechMs: (text: string) => number;
  /** Free reps: no step calls; the steps are tracked silently (see the file comment). */
  freeReps?: boolean;
}

/** Reads a pose condition's source value for the current frame. */
export type ConditionReader = (c: PoseCondition) => number | null;

export class SequenceRunner {
  phase: SequencePhase = "waiting-ready";
  private k = -1;
  private trackers: ConditionTracker[];
  private readyTracker: ConditionTracker | null;
  private results: SequenceStepResult[] = [];
  private cueEnd: (number | null)[] = [];
  private deadline: (number | null)[] = [];
  private preCued: boolean[] = [];
  private nextCueAt: number | null = null;
  private repStart = 0;
  private restUntil = -Infinity;
  private visibleSince: number | null = null;
  private lastVisible = -Infinity;
  private waitingSince: number | null = null;
  private lastReadyCue = -Infinity;
  private seq = 0;
  /** Free reps: step 1 must be seen OFF once before it can start a rep (no double counting). */
  private freeArmed = false;
  /** Free reps: when the runner started watching for step 1. */
  private freeSince = 0;
  /** Free reps: onset of the last step while the body is in it. */
  private freeLastOnset: number | null = null;

  constructor(
    readonly spec: SequenceSpec,
    private opts: SequenceOptions,
  ) {
    this.trackers = spec.steps.map((s) => new ConditionTracker(s.detect));
    this.readyTracker = spec.ready ? new ConditionTracker(spec.ready) : null;
  }

  get tempo(): Tempo {
    return this.opts.tempo;
  }
  setTempo(tempo: Tempo): void {
    this.opts = { ...this.opts, tempo };
  }
  setSpeechLatency(ms: number): void {
    this.opts = { ...this.opts, speechLatencyMs: ms };
  }
  get freeReps(): boolean {
    return this.opts.freeReps === true;
  }
  /** Switches free reps on/off. A rep in progress is dropped (silently) and the runner restarts. */
  setFreeReps(on: boolean): void {
    if (on === this.freeReps) return;
    this.opts = { ...this.opts, freeReps: on };
    this.reset();
  }

  /** The step being waited for, if any. */
  get currentStep(): number {
    return this.k;
  }

  private get tp(): TempoParams {
    return this.freeReps ? FREE_REP_PARAMS : TEMPO_PARAMS[this.opts.tempo];
  }

  /** The current call has been audible long enough that the next one may start (medium tempo). */
  private heardLongEnough(k: number, t: number): boolean {
    const called = this.results[k]?.calledMs;
    return called !== null && called !== undefined && t - called >= this.opts.speechLatencyMs + SEQUENCE_PARAMS.minHeardMs;
  }

  /** Time the call ends being HEARD if it is started at t. */
  private heardEnd(text: string, t: number): number {
    return t + this.opts.speechLatencyMs + this.opts.speechMs(text);
  }

  private call(k: number, t: number, kind: SequenceCue["kind"], text?: string): SequenceCue {
    const step = this.spec.steps[k]!;
    const say = text ?? step.cue;
    this.cueEnd[k] = this.heardEnd(say, t);
    if (this.results[k]!.calledMs === null) this.results[k]!.calledMs = t;
    return { key: `seq:${k}:${kind}:${++this.seq}`, text: say, kind, stepIndex: k };
  }

  private beginRep(t: number): void {
    this.phase = "running";
    this.k = 0;
    this.repStart = t;
    this.results = this.spec.steps.map((s) => ({ id: s.id, onsetMs: null, reachedMs: null, reCues: 0, calledMs: null }));
    this.cueEnd = this.spec.steps.map(() => null);
    this.deadline = this.spec.steps.map(() => null);
    this.preCued = this.spec.steps.map(() => false);
    this.nextCueAt = null;
    for (const tr of this.trackers) tr.reset();
    this.freeArmed = false;
    this.freeSince = t;
    this.freeLastOnset = null;
  }

  private startRep(t: number): SequenceCue {
    this.beginRep(t);
    const cue = this.call(0, t, "step");
    this.deadline[0] = this.cueEnd[0]! + this.spec.steps[0]!.timeoutMs;
    return cue;
  }

  private end(t: number, completed: boolean): SequenceRepRaw {
    const rep: SequenceRepRaw = { startMs: this.repStart, endMs: t, completed, steps: this.results.map((r) => ({ ...r })) };
    this.phase = "rest";
    this.k = -1;
    this.nextCueAt = null;
    this.restUntil = t + this.spec.restMs;
    this.readyTracker?.reset();
    this.visibleSince = null;
    this.waitingSince = null;
    return rep;
  }

  /**
   * One frame. `speaking` = something is still being said (the next rep waits for it).
   */
  update(read: ConditionReader, personVisible: boolean, speaking: boolean, t: number): SequenceUpdate {
    if (personVisible) {
      this.lastVisible = t;
      this.visibleSince ??= t;
    } else this.visibleSince = null;

    if (this.phase === "rest") {
      if (t >= this.restUntil && !speaking) {
        this.phase = "waiting-ready";
        this.waitingSince = t;
      }
      return this.out(null, null);
    }

    if (this.phase === "waiting-ready") {
      this.waitingSince ??= t;
      let ready: boolean;
      if (this.readyTracker) {
        const st = this.readyTracker.update(read(this.readyTracker.cond), t);
        ready = st.on && st.since !== null && t - st.since >= this.tp.readyMs;
      } else ready = this.visibleSince !== null && t - this.visibleSince >= this.tp.readyMs;
      if (ready && personVisible && !speaking) {
        if (this.freeReps) {
          this.beginRep(t);
          return this.out(null, null);
        }
        return this.out(this.startRep(t), null);
      }
      if (
        !this.freeReps &&
        this.spec.readyCue &&
        personVisible &&
        !speaking &&
        t - this.waitingSince >= SEQUENCE_PARAMS.readyCueAfterMs &&
        t - this.lastReadyCue >= SEQUENCE_PARAMS.readyCueEveryMs
      ) {
        this.lastReadyCue = t;
        return this.out({ key: `seq:ready:${++this.seq}`, text: this.spec.readyCue, kind: "ready", stepIndex: -1 }, null);
      }
      return this.out(null, null);
    }

    // running
    if (t - this.lastVisible > SEQUENCE_PARAMS.lostMs) return this.out(null, this.end(t, false));
    if (this.freeReps) return this.updateFree(read, t);
    const tp = this.tp;
    const steps = this.spec.steps;
    const k = this.k;
    const step = steps[k]!;
    // The last step's hold (holding the finish, balanced) is kept at every tempo; faster tempos
    // only shorten the holds in between.
    const st = this.trackers[k]!.update(read(step.detect), t, k === steps.length - 1 ? Math.max(1, tp.holdScale) : tp.holdScale);
    let cue: SequenceCue | null = null;

    if (st.reached) {
      this.results[k]!.onsetMs = st.since;
      this.results[k]!.reachedMs = t;
      if (k === steps.length - 1) return this.out(null, this.end(t, true));
      const n = k + 1;
      this.k = n;
      if (tp.callAll) {
        if (this.preCued[n]) this.nextCueAt = null;
        // A pass-through step (e.g. full reach-back) gets no pause: the next call follows at once.
        else this.nextCueAt = t + Math.max(0, (step.passThrough ? 0 : tp.gapMs) - this.opts.speechLatencyMs);
      } else {
        this.deadline[n] = t + steps[n]!.timeoutMs;
      }
    } else if (tp.callAll && tp.predictive && k + 1 < steps.length && !this.preCued[k + 1] && st.etaMs !== null) {
      // Medium tempo: start the next call early so it is heard as this step completes.
      const hold = (step.detect.holdMs ?? 0) * tp.holdScale;
      if (st.etaMs + hold <= this.opts.speechLatencyMs + SEQUENCE_PARAMS.preCueMarginMs && this.heardLongEnough(k, t)) {
        this.preCued[k + 1] = true;
        cue = this.call(k + 1, t, "step");
      }
    }

    const cur = this.k;
    if (cue === null && this.nextCueAt !== null && t >= this.nextCueAt) {
      this.nextCueAt = null;
      cue = this.call(cur, t, "step");
    }

    if (cue === null && cur === k && !st.reached) {
      if (tp.callAll) {
        const endHeard = this.cueEnd[k];
        if (endHeard !== null && endHeard !== undefined && t > endHeard + step.timeoutMs) {
          const r = this.results[k]!;
          if (r.reCues >= SEQUENCE_PARAMS.maxReCues) {
            const rep = this.end(t, false);
            return this.out({ key: `seq:reset:${++this.seq}`, text: "Let's reset and go again.", kind: "reset", stepIndex: k }, rep);
          }
          r.reCues++;
          cue = this.call(k, t, "re-cue", step.reCue ?? step.cue);
        }
      } else {
        const dl = this.deadline[k];
        if (dl !== null && dl !== undefined && t > dl) return this.out(null, this.end(t, false));
      }
    }
    return this.out(cue, null);
  }

  /** Free reps, running: silent step tracking (see the file comment). Never returns a cue. */
  private updateFree(read: ConditionReader, t: number): SequenceUpdate {
    const steps = this.spec.steps;
    const k = this.k;
    const step = steps[k]!;
    const last = k === steps.length - 1;
    // Holds are ignored, except on the last step (held, or left — whichever comes first).
    const st = this.trackers[k]!.update(read(step.detect), t, last ? 1 : 0);
    if (k === 0 && !this.freeArmed) {
      // Already in the step-1 position when watching started: wait until the body leaves it.
      if (!st.on) this.freeArmed = true;
      return this.out(null, null);
    }
    let done = st.reached;
    let onset = st.since;
    if (last && !done) {
      if (st.on) this.freeLastOnset = st.since;
      else if (this.freeLastOnset !== null) {
        done = true;
        onset = this.freeLastOnset;
      }
    }
    if (done) {
      const r = this.results[k]!;
      r.onsetMs = onset ?? t;
      r.reachedMs = t;
      if (k === 0) this.repStart = Math.max(this.freeSince, r.onsetMs - SEQUENCE_PARAMS.freeLeadMs);
      if (last) return this.out(null, this.end(t, true));
      this.k = k + 1;
      this.deadline[k + 1] = t + steps[k + 1]!.timeoutMs;
      return this.out(null, null);
    }
    const dl = this.deadline[k];
    if (k > 0 && dl !== null && dl !== undefined && t > dl) {
      // Stalled: drop this attempt silently and watch for the next rep.
      return this.out(null, this.end(t, false));
    }
    return this.out(null, null);
  }

  private out(cue: SequenceCue | null, rep: SequenceRepRaw | null): SequenceUpdate {
    return { phase: this.phase, stepIndex: this.k, cue, rep };
  }

  reset(): void {
    this.phase = "waiting-ready";
    this.k = -1;
    this.restUntil = -Infinity;
    this.nextCueAt = null;
    this.visibleSince = null;
    this.waitingSince = null;
    for (const tr of this.trackers) tr.reset();
    this.readyTracker?.reset();
  }
}

/**
 * The sequence as one camera view runs it: each step's `detectByView[view]` (else `detect`), and the
 * view's ready position and ready cue (else the shared ones). Steps keep their ids, calls and
 * checks, so a drill can coach the same movement from the side and from behind.
 */
export function sequenceForView(seq: SequenceSpec, view: LiveView): SequenceSpec {
  const { readyByView, readyCueByView, ...rest } = seq;
  const ready = readyByView?.[view] ?? seq.ready;
  const readyCue = readyCueByView?.[view] ?? seq.readyCue;
  return {
    ...rest,
    ...(ready ? { ready } : {}),
    ...(readyCue ? { readyCue } : {}),
    steps: seq.steps.map(({ detectByView, ...st }) => ({ ...st, detect: detectByView?.[view] ?? st.detect })),
  };
}
