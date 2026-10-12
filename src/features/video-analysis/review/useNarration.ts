import { useCallback, useEffect, useState } from "react";

export const READ_ALOUD_KEY = "dgc.review.readAloud";

/** True when the browser can speak (Web Speech API). */
export function speechSupported(): boolean {
  try {
    return typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";
  } catch {
    return false;
  }
}

function readPref(): boolean {
  try {
    return window.localStorage.getItem(READ_ALOUD_KEY) === "1";
  } catch {
    return false;
  }
}

function writePref(on: boolean): void {
  try {
    window.localStorage.setItem(READ_ALOUD_KEY, on ? "1" : "0");
  } catch {
    /* private mode / blocked storage: the choice just isn't remembered */
  }
}

function cancelSpeech(): void {
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* ignore */
  }
}

/** Optional "Read aloud" for the review cards. Off by default; the choice is remembered. */
export function useNarration() {
  const [supported] = useState(speechSupported);
  const [enabled, setEnabledState] = useState(() => supported && readPref());

  const cancel = useCallback(() => {
    if (supported) cancelSpeech();
  }, [supported]);

  /** Speak `text` (replacing anything being said). `force` speaks even if just toggled on. */
  const speak = useCallback(
    (text: string, force = false) => {
      if (!supported || (!enabled && !force) || !text) return;
      try {
        cancelSpeech();
        const u = new window.SpeechSynthesisUtterance(text);
        u.rate = 0.95;
        window.speechSynthesis.speak(u);
      } catch {
        /* speech can fail silently on some platforms */
      }
    },
    [enabled, supported],
  );

  const setEnabled = useCallback(
    (on: boolean) => {
      setEnabledState(on);
      writePref(on);
      if (!on && supported) cancelSpeech();
    },
    [supported],
  );

  useEffect(() => () => cancel(), [cancel]);

  return { supported, enabled, setEnabled, speak, cancel };
}
