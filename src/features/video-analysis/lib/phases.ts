/** Phase-strip model: the chips shown under the timeline, from review moments or (fallback) events. */
import { THROW_EVENT_LABELS, type DetectedEvent, type EventStatus, type ThrowEventType } from "../../../core/events/types";
import {
  MOMENT_EVENT,
  MOMENT_FLAG_LABELS,
  THROW_PHASES,
  THROW_PHASE_LABELS,
  type MomentFlag,
  type ReviewMoment,
} from "../../../core/review/types";

/** Icon shown next to the flag text so a flag is never colour-only. */
export const FLAG_GLYPH: Record<MomentFlag, string> = {
  "worth-a-look": "!",
  "nothing-flagged": "✓",
  unclear: "?",
  "not-marked": "○",
};

export const FLAG_COLOR: Record<MomentFlag, string> = {
  "worth-a-look": "var(--q-moderate)",
  "nothing-flagged": "var(--q-high)",
  unclear: "var(--q-insufficient)",
  "not-marked": "var(--text-muted)",
};

/** Where a moment's frame came from, in the words shown on chips and cards. */
export type EditStatus = "auto" | "estimated" | "manual" | "not-marked";

export const EDIT_STATUS_TEXT: Record<EditStatus, string> = {
  auto: "Auto",
  estimated: "Estimated",
  manual: "You marked",
  "not-marked": "Not marked",
};

/** Status of a located frame: "Not marked" without a frame; an unknown source counts as an estimate. */
export function editStatus(frame: number | null, status: EventStatus | null): EditStatus {
  if (frame == null) return "not-marked";
  if (status === "manual") return "manual";
  if (status === "auto") return "auto";
  return "estimated";
}

export interface PhaseChip {
  key: string;
  label: string;
  frame: number | null;
  /** null for event-derived fallback chips that have a frame (no rule evaluation behind them). */
  flag: MomentFlag | null;
  /** Text shown under the label: the flag label, or the event status for fallback chips. */
  note: string;
  /** The event the user edits from this chip (see MOMENT_EVENT). */
  eventType: ThrowEventType;
  status: EditStatus;
}

const FALLBACK_EVENTS: readonly ThrowEventType[] = ["plant-foot-contact", "release"];

/**
 * Re-order `items` so those with a known frame appear in frame order, while items without a frame
 * keep their original (throw-order) slot. Stable: ties keep the original order.
 */
export function sortByKnownFrame<T extends { frame: number | null }>(items: readonly T[]): T[] {
  const withFrame = items
    .map((it, i) => ({ it, i }))
    .filter((x) => x.it.frame != null)
    .sort((a, b) => (a.it.frame as number) - (b.it.frame as number) || a.i - b.i)
    .map((x) => x.it);
  let k = 0;
  return items.map((it) => (it.frame != null ? (withFrame[k++] as T) : it));
}

/**
 * Chips from the moments: throw order (THROW_PHASES), then re-sorted by actual frame where known so
 * the strip reflects what happened in this video. Plant + release chips from the events when
 * there are no moments.
 */
export function phaseChips(moments: readonly ReviewMoment[], events: readonly DetectedEvent[]): PhaseChip[] {
  if (moments.length > 0) {
    const order = (m: ReviewMoment) => THROW_PHASES.indexOf(m.phase);
    const chips = [...moments]
      .sort((a, b) => order(a) - order(b))
      .map((m) => ({
        key: m.id,
        label: THROW_PHASE_LABELS[m.phase] ?? m.title,
        frame: m.frame,
        flag: m.flag,
        note: MOMENT_FLAG_LABELS[m.flag],
        eventType: MOMENT_EVENT[m.phase],
        status: editStatus(m.frame, m.eventStatus),
      }));
    return sortByKnownFrame(chips);
  }
  return FALLBACK_EVENTS.map((type) => {
    const e = events.find((x) => x.type === type);
    const marked = !!e && e.status !== "not-detected" && e.frame != null;
    const status = editStatus(marked ? e!.frame : null, e?.status ?? null);
    return {
      key: `event-${type}`,
      label: type === "plant-foot-contact" ? THROW_PHASE_LABELS.plant : THROW_EVENT_LABELS[type],
      frame: marked ? e!.frame : null,
      flag: marked ? null : "not-marked",
      note: marked ? `${EDIT_STATUS_TEXT[status]} · frame ${e!.frame}` : MOMENT_FLAG_LABELS["not-marked"],
      eventType: type,
      status,
    };
  });
}

/** Index of the chip whose frame is nearest `frame` (ties → the earlier chip); -1 when none has a frame. */
export function nearestChipIndex(chips: readonly { frame: number | null }[], frame: number): number {
  let best = -1;
  let bestDist = Infinity;
  chips.forEach((c, i) => {
    if (c.frame == null) return;
    const d = Math.abs(c.frame - frame);
    if (d < bestDist) {
      best = i;
      bestDist = d;
    }
  });
  return best;
}
