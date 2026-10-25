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

export class CommandListener {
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
