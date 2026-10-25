/**
 * The app runs in two places: a normal browser (the web version, for laptop testing) and the
 * Capacitor phone app, where the page runs in the system WebView. A few browser features are
 * missing in the Android WebView (speech output and recognition), so those use the phone's own
 * engines through Capacitor plugins. Everything here fails soft and is never needed on the web.
 */
import { Capacitor } from "@capacitor/core";

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Keeps the screen on (native: the keep-awake plugin; web: the Screen Wake Lock API). Returns a release function. */
export async function keepScreenOn(): Promise<() => void> {
  if (isNativeApp()) {
    try {
      const { KeepAwake } = await import("@capacitor-community/keep-awake");
      await KeepAwake.keepAwake();
      return () => void KeepAwake.allowSleep().catch(() => undefined);
    } catch {
      return () => undefined;
    }
  }
  try {
    const wl = (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (!wl) return () => undefined;
    const lock = await wl.request("screen");
    return () => void lock.release().catch(() => undefined);
  } catch {
    // Not supported or denied: the screen may sleep.
    return () => undefined;
  }
}
