/** Per-device Guided Session preferences in localStorage (a convenience; never required). */
export interface SessionPrefs {
  /** Spoken commands ("next", "pause", …). Off by default: the browser may send audio to its maker. */
  voiceCommands: boolean;
  /** Raise a hand above your head and hold it = "next". On-device, so on by default. */
  gesture: boolean;
}

const KEY = "dgc.session.prefs";

export const DEFAULT_SESSION_PREFS: SessionPrefs = { voiceCommands: false, gesture: true };

export function loadSessionPrefs(): SessionPrefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SESSION_PREFS;
    const p = JSON.parse(raw) as Partial<SessionPrefs>;
    return { voiceCommands: p.voiceCommands === true, gesture: p.gesture !== false };
  } catch {
    return DEFAULT_SESSION_PREFS;
  }
}

export function saveSessionPrefs(p: SessionPrefs): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode / blocked storage: just not remembered */
  }
}
