import { useSyncExternalStore } from "react";

/**
 * Light / dark theme choice. "system" follows the phone or computer setting.
 *
 * The choice is kept in localStorage (it is a display preference for this browser, not user data, so
 * it is not in the database or the backup). Every storage access is wrapped: in a private window or
 * with storage blocked the app simply follows the system.
 *
 * index.html has a tiny copy of applyTheme() that runs before the page draws, so there is no flash
 * of the wrong theme. Keep the storage key and the colours below in sync with it.
 */
export type ThemePref = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "dgc-theme";

/** Browser bar colour (<meta name="theme-color">) for each theme: the page background. */
const THEME_COLOR = { light: "#f5f6fb", dark: "#0b0d1a" } as const;

const listeners = new Set<() => void>();

function isPref(v: unknown): v is ThemePref {
  return v === "system" || v === "light" || v === "dark";
}

export function getThemePref(): ThemePref {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isPref(v) ? v : "system";
  } catch {
    return "system";
  }
}

function systemPrefersDark(): boolean {
  try {
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  } catch {
    return false;
  }
}

/** The theme actually showing: the user's choice, or the system's when they chose "system". */
export function resolveTheme(pref: ThemePref): "light" | "dark" {
  if (pref === "system") return systemPrefersDark() ? "dark" : "light";
  return pref;
}

/** Sets <html data-theme> (removed for "system") and the browser bar colour. */
export function applyTheme(pref: ThemePref): void {
  const root = document.documentElement;
  if (pref === "system") delete root.dataset.theme;
  else root.dataset.theme = pref;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = THEME_COLOR[resolveTheme(pref)];
}

export function setThemePref(pref: ThemePref): void {
  try {
    if (pref === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Storage blocked: the choice still applies until the page is reloaded.
  }
  current = pref;
  applyTheme(pref);
  listeners.forEach((l) => l());
}

let current: ThemePref | null = null;

function snapshot(): ThemePref {
  if (current === null) current = getThemePref();
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The saved choice and a setter; every component using it updates together. */
export function useThemePref(): [ThemePref, (pref: ThemePref) => void] {
  const pref = useSyncExternalStore(subscribe, snapshot, () => "system" as const);
  return [pref, setThemePref];
}

/** Call once at start-up: applies the saved choice and keeps the bar colour in step with the system. */
export function initTheme(): void {
  applyTheme(snapshot());
  try {
    window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => applyTheme(snapshot()));
  } catch {
    // Old browsers without matchMedia listeners: the colour updates on the next change of choice.
  }
}

export const THEME_LABEL: Record<ThemePref, string> = { system: "System", light: "Light", dark: "Dark" };
