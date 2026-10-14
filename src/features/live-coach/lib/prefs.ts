/** Per-device Live Coach preferences in localStorage (a convenience; never required). */
import type { Tempo } from "../../../core/live";
import type { CameraFacing } from "../../../video/liveCamera";
import { DEFAULT_VOICE, type VoicePrefs } from "./voice";

export type ModelPref = "auto" | "lite" | "full";
/** standard = edge glow + slim bar + skeleton + angle arc; minimal = edge glow + angle arc only. */
export type OverlayPref = "standard" | "minimal";

export interface LivePrefs {
  voice: VoicePrefs;
  facing: CameraFacing;
  model: ModelPref;
  overlay: OverlayPref;
  /** Coached-sequence drills: last chosen tempo (null = the drill's default). */
  tempo: Tempo | null;
  /** Coached-sequence drills: "Free reps" on, remembered per drill id (absent = off). */
  freeReps: Record<string, boolean>;
}

const KEY = "dgc.liveCoach.prefs";

export const DEFAULT_PREFS: LivePrefs = { voice: DEFAULT_VOICE, facing: "environment", model: "auto", overlay: "standard", tempo: null, freeReps: {} };

function readFreeReps(v: unknown): Record<string, boolean> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
  const out: Record<string, boolean> = {};
  for (const [k, on] of Object.entries(v as Record<string, unknown>)) if (on === true) out[k] = true;
  return out;
}

export function loadPrefs(): LivePrefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw) as Partial<LivePrefs>;
    return {
      voice: { ...DEFAULT_VOICE, ...(p.voice ?? {}) },
      facing: p.facing === "user" ? "user" : "environment",
      model: p.model === "lite" || p.model === "full" ? p.model : "auto",
      overlay: p.overlay === "minimal" ? "minimal" : "standard",
      tempo: p.tempo === "slow" || p.tempo === "medium" || p.tempo === "game" ? p.tempo : null,
      freeReps: readFreeReps(p.freeReps),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(p: LivePrefs): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode / blocked storage: just not remembered */
  }
}
