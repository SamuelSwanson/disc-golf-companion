import { useEffect } from "react";

export const SHORTCUTS: ReadonlyArray<{ keys: string; action: string }> = [
  { keys: "← / →", action: "Step 1 frame back / forward" },
  { keys: "Shift + ← / →", action: "Step 10 frames" },
  { keys: "Space", action: "Play / pause" },
];

/** Decide what a keydown means. Pure, so it can be tested without a DOM. */
export function shortcutFor(e: {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  targetTag: string | null;
  targetEditable: boolean;
}): { kind: "step"; delta: number } | { kind: "toggle" } | null {
  if (e.altKey || e.ctrlKey || e.metaKey) return null;
  const tag = e.targetTag?.toUpperCase() ?? "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.targetEditable) return null;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    return { kind: "step", delta: (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 10 : 1) };
  }
  if (e.key === " " || e.key === "Spacebar") {
    // Space on a focused button/link should activate it, not toggle playback.
    if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return null;
    return { kind: "toggle" };
  }
  return null;
}

/** Global keyboard shortcuts for the player while `enabled`. Handlers must be stable. */
export function usePlayerShortcuts(enabled: boolean, step: (delta: number) => void, toggle: () => void): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      const action = shortcutFor({
        key: e.key,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        targetTag: t?.tagName ?? null,
        targetEditable: !!t?.isContentEditable,
      });
      if (!action) return;
      e.preventDefault();
      if (action.kind === "step") step(action.delta);
      else toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, step, toggle]);
}
