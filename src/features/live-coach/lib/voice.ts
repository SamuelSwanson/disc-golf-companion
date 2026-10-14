/**
 * Voice output with the browser's built-in speech synthesis (free, on-device on most systems),
 * plus an optional short beep via Web Audio. Everything fails soft: if speech isn't available
 * the caller still shows captions, and onEnd is still called (after an estimated time).
 */
import { estimateSpeechMs, SpeechLatencyMeter } from "../../../core/live";

export interface VoicePrefs {
  muted: boolean;
  /** 0–1 */
  volume: number;
  /** 0.7–1.4 */
  rate: number;
  beep: boolean;
  flash: boolean;
}

export const DEFAULT_VOICE: VoicePrefs = { muted: false, volume: 1, rate: 1, beep: false, flash: true };

export function speechAvailable(): boolean {
  try {
    return typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";
  } catch {
    return false;
  }
}

type AudioCtor = typeof AudioContext;

export class Voice {
  readonly supported = speechAvailable();
  private audio: AudioContext | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private current: SpeechSynthesisUtterance | null = null;
  /** Measured speech start delay (falls back to 250 ms until measured). */
  readonly latency = new SpeechLatencyMeter(250);

  /** Call from a tap/click: browsers only allow sound after a user gesture. */
  unlock(): void {
    if (this.supported) {
      try {
        const u = new SpeechSynthesisUtterance(" ");
        u.volume = 0;
        window.speechSynthesis.speak(u);
      } catch {
        /* ignore */
      }
    }
    try {
      const Ctor = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext) as AudioCtor | undefined;
      if (Ctor && !this.audio) this.audio = new Ctor();
      void this.audio?.resume();
    } catch {
      this.audio = null;
    }
  }

  /** Speaks `text` (replacing anything being said). `onEnd` always fires once. */
  speak(text: string, prefs: VoicePrefs, onEnd?: () => void): void {
    this.cancel();
    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      onEnd?.();
    };
    // Safety net: some engines never fire "end" (or speech is off).
    this.timer = setTimeout(finish, estimateSpeechMs(text, undefined, prefs.rate) + 1500);
    if (!this.supported || prefs.muted || !text) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(finish, estimateSpeechMs(text, undefined, prefs.rate));
      return;
    }
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.volume = Math.min(1, Math.max(0, prefs.volume));
      u.rate = Math.min(1.4, Math.max(0.7, prefs.rate));
      u.lang = navigator.language || "en-US";
      u.onend = finish;
      u.onerror = finish;
      // Measure the speech start delay (asked → audible), used to time sequence calls.
      const asked = performance.now();
      u.onstart = () => this.latency.add(performance.now() - asked);
      this.current = u;
      window.speechSynthesis.speak(u);
    } catch {
      /* the timer will call finish */
    }
  }

  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.current) {
      this.current.onend = null;
      this.current.onerror = null;
      this.current.onstart = null;
      this.current = null;
    }
    if (this.supported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
  }

  /** A short tone: high for "good", low for "fix". */
  beep(kind: "good" | "fix", prefs: VoicePrefs): void {
    const ctx = this.audio;
    if (!ctx || prefs.muted) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = kind === "good" ? 880 : 330;
      gain.gain.value = 0.25 * prefs.volume;
      osc.connect(gain).connect(ctx.destination);
      const t = ctx.currentTime;
      gain.gain.setValueAtTime(0.25 * prefs.volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.start(t);
      osc.stop(t + 0.2);
    } catch {
      /* ignore */
    }
  }

  dispose(): void {
    this.cancel();
    void this.audio?.close().catch(() => undefined);
    this.audio = null;
  }
}
