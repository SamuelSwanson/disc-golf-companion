/**
 * Reference-labelling flow (pure): "the app guesses, you correct, then press Confirm".
 * Only frames the user explicitly confirmed count as labels (ReferenceInfo.labels).
 */
import { KEY_LABEL_EVENTS, THROW_EVENT_LABELS, type DetectedEvent, type EventStatus, type KeyLabelEvent } from "../../../core/events/types";
import type { ReviewMoment } from "../../../core/review/types";
import type { ReferenceInfo } from "../../../data/types";

export interface LabelRow {
  type: KeyLabelEvent;
  label: string;
  /** Where the moment is now (the app's guess, or your mark), or null. */
  currentFrame: number | null;
  currentStatus: EventStatus | null;
  /** True when currentFrame is only an approximation (follow-through shortly after release). */
  approximate: boolean;
  /** The confirmed label frame, or null. */
  confirmedFrame: number | null;
}

function located(e: DetectedEvent | undefined): e is DetectedEvent & { frame: number } {
  return !!e && e.status !== "not-detected" && e.frame !== null;
}

/** One row per key moment, in throw order. Follow-through falls back to the review's approximate frame. */
export function labelRows(events: readonly DetectedEvent[], reference: ReferenceInfo | null, moments: readonly ReviewMoment[] = []): LabelRow[] {
  return KEY_LABEL_EVENTS.map((type) => {
    const e = events.find((x) => x.type === type);
    let currentFrame: number | null = located(e) ? e.frame : null;
    let currentStatus: EventStatus | null = located(e) ? e.status : null;
    let approximate = false;
    if (currentFrame === null && type === "follow-through") {
      const m = moments.find((x) => x.phase === "follow-through");
      if (m?.frame != null) { currentFrame = m.frame; currentStatus = "estimated"; approximate = true; }
    }
    return { type, label: THROW_EVENT_LABELS[type], currentFrame, currentStatus, approximate, confirmedFrame: reference?.labels[type]?.frame ?? null };
  });
}

/** Next row (after `from`, wrapping) that isn't confirmed yet, or null when all are. */
export function nextUnconfirmed(rows: readonly LabelRow[], from: KeyLabelEvent | null): KeyLabelEvent | null {
  const start = from ? KEY_LABEL_EVENTS.indexOf(from) + 1 : 0;
  for (let k = 0; k < rows.length; k++) {
    const r = rows[(start + k) % rows.length]!;
    if (r.confirmedFrame === null) return r.type;
  }
  return null;
}

export type LabelShortcut = { kind: "select"; index: number } | { kind: "confirm" } | { kind: "unconfirm" } | { kind: "jump" };

export const LABEL_SHORTCUTS: ReadonlyArray<{ keys: string; action: string }> = [
  { keys: "1 – 6", action: "Pick a moment and jump to the app's guess" },
  { keys: "← / →  (Shift = 10)", action: "Step frames to correct it" },
  { keys: "C or Enter", action: "Confirm the current frame for the picked moment, then go to the next one" },
  { keys: "G", action: "Go back to the picked moment's guess" },
  { keys: "U", action: "Un-confirm the picked moment" },
];

/** What a keydown means in labelling mode. Pure, so it can be tested without a DOM. */
export function labelShortcutFor(e: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; targetTag: string | null; targetEditable: boolean }): LabelShortcut | null {
  if (e.altKey || e.ctrlKey || e.metaKey) return null;
  const tag = e.targetTag?.toUpperCase() ?? "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.targetEditable) return null;
  const k = e.key.toLowerCase();
  const n = Number(k);
  if (/^[1-9]$/.test(k) && n <= KEY_LABEL_EVENTS.length) return { kind: "select", index: n - 1 };
  if (k === "c") return { kind: "confirm" };
  // Enter on a focused button must press that button instead.
  if (k === "enter" && tag !== "BUTTON" && tag !== "A" && tag !== "SUMMARY") return { kind: "confirm" };
  if (k === "u") return { kind: "unconfirm" };
  if (k === "g") return { kind: "jump" };
  return null;
}
