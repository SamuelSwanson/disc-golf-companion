/**
 * Spoken commands through the browser's speech recognition (Web Speech API).
 *
 * PRIVACY: in Chrome (and Edge) the browser sends the microphone audio to the browser maker's
 * servers to turn it into text; Safari may do the same. So this is opt-in, says so where it is
 * switched on, and only runs during a session. Nothing is sent by this app itself.
 *
 * It keeps listening by restarting whenever the browser ends recognition (they stop after a
 * pause in speech). Everything fails soft: no support → `supported` is false and nothing happens.
 */
interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechRecognitionAvailable(): boolean {
  return recognitionCtor() !== null;
}

export class CommandListener implements CommandListenerLike {
  readonly supported = speechRecognitionAvailable();
  private rec: Recognition | null = null;
  private running = false;
  /** Set when the user (or browser) blocked the microphone: don't keep retrying. */
  blocked = false;

  constructor(private readonly onHeard: (text: string) => void) {}

  start(): void {
    const Ctor = recognitionCtor();
    if (!Ctor || this.running || this.blocked) return;
    this.running = true;
    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = navigator.language || "en-US";
      rec.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i]!;
          if (r.isFinal) this.onHeard(r[0].transcript);
        }
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          this.blocked = true;
          this.running = false;
        }
      };
      // Browsers end recognition after silence: start again while we're meant to be listening.
      rec.onend = () => {
        if (this.running && !this.blocked) setTimeout(() => this.restart(), 250);
      };
      this.rec = rec;
      rec.start();
    } catch {
      this.running = false;
    }
  }

  private restart(): void {
    if (!this.running || !this.rec) return;
    try {
      this.rec.start();
    } catch {
      /* already started */
    }
  }

  stop(): void {
    this.running = false;
    try {
      this.rec?.abort();
    } catch {
      /* ignore */
    }
    this.rec = null;
  }
}

/** What the session needs from a listener (browser or phone app). */
export interface CommandListenerLike {
  readonly supported: boolean;
  blocked: boolean;
  start(): void;
  stop(): void;
}

type NativeRecognition = typeof import("@capacitor-community/speech-recognition").SpeechRecognition;

/**
 * Phone app: the Android WebView has no speech recognition, so the phone's own recognizer is used
 * (Capacitor plugin). It listens for one phrase at a time, so it is started again after each.
 * Android may play its short "listening" tone each time; on-device recognition depends on the phone.
 */
export class NativeCommandListener implements CommandListenerLike {
  readonly supported = true;
  blocked = false;
  private running = false;
  private plugin: NativeRecognition | null = null;

  constructor(private readonly onHeard: (text: string) => void) {}

  start(): void {
    if (this.running || this.blocked) return;
    this.running = true;
    void this.loop();
  }

  stop(): void {
    this.running = false;
    void this.plugin?.stop().catch(() => undefined);
  }

  private async loop(): Promise<void> {
    try {
      const { SpeechRecognition } = await import("@capacitor-community/speech-recognition");
      this.plugin = SpeechRecognition;
      if (!(await SpeechRecognition.available()).available) return this.block();
      const perm = await SpeechRecognition.requestPermissions();
      if (perm.speechRecognition !== "granted") return this.block();
      while (this.running) {
        try {
          const r = await SpeechRecognition.start({ language: navigator.language || "en-US", maxResults: 1, partialResults: false, popup: false });
          const said = r?.matches?.[0];
          if (said && this.running) this.onHeard(said);
        } catch {
          // Nothing heard, or the recognizer was busy: pause briefly before listening again.
          await new Promise((res) => setTimeout(res, 400));
        }
      }
    } catch {
      this.block();
    }
  }

  private block(): void {
    this.blocked = true;
    this.running = false;
  }
}

/** The right listener for where the app is running. */
export function createCommandListener(onHeard: (text: string) => void, native: boolean): CommandListenerLike {
  return native ? new NativeCommandListener(onHeard) : new CommandListener(onHeard);
}
