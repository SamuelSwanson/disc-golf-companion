import type { DetectedEvent, ThrowEventType } from "../../../core/events/types";
import type { Measurement } from "../../../core/measurements/types";
import type { ThrowSetup } from "../../../core/pose/types";
import { groupOf, VIEW_TEXT } from "./format";

/** Frame of an event if it has a usable value. */
export function eventFrame(events: readonly DetectedEvent[], type: ThrowEventType): number | null {
  const e = events.find((x) => x.type === type);
  return e && e.status !== "not-detected" && e.frame != null ? e.frame : null;
}

/** Frame to show for a shared time offset (ms) from an anchor frame. */
export function frameAtOffset(anchor: number, offsetMs: number, fps: number): number {
  return anchor + Math.round((offsetMs * fps) / 1000);
}

export interface CompareWarning {
  tone: "warning" | "info";
  text: string;
}

export function compareWarnings(a: ThrowSetup, b: ThrowSetup, fpsA: number, fpsB: number): CompareWarning[] {
  const out: CompareWarning[] = [];
  if (a.view !== b.view) {
    out.push({
      tone: "warning",
      text: `Different camera views (${VIEW_TEXT[a.view]} vs ${VIEW_TEXT[b.view]}). Posture measurements from different views are not equivalent, so no differences are calculated for them. Timing intervals are shown, but compare with care.`,
    });
  }
  if (a.style !== b.style) out.push({ tone: "warning", text: "Different throwing styles (backhand vs forehand). The mechanics differ, so differences aren't meaningful." });
  if (a.handedness !== b.handedness) out.push({ tone: "info", text: "Different throwing hands. Measurements are throw-relative (throwing arm, plant leg), so they can still be compared." });
  if (fpsA !== fpsB) out.push({ tone: "info", text: `Different frame rates (${fpsA} vs ${fpsB} fps). Timing precision is limited by the lower one.` });
  return out;
}

export interface CompareRow {
  id: string;
  label: string;
  a: Measurement | null;
  b: Measurement | null;
  /** b − a when meaningful, else null with a reason. */
  diff: number | null;
  diffNote: string | null;
}

function usable(m: Measurement | null): m is Measurement & { value: number } {
  return !!m && m.value != null && Number.isFinite(m.value) && m.quality !== "insufficient";
}

/** Rows for the measurement comparison table: union of ids, posture/timing/quality order. */
export function compareRows(a: readonly Measurement[], b: readonly Measurement[], setupA: ThrowSetup, setupB: ThrowSetup): CompareRow[] {
  const ids: string[] = [];
  for (const m of [...a, ...b]) if (!ids.includes(m.id)) ids.push(m.id);
  const order = { posture: 0, timing: 1, quality: 2 } as const;
  const rows = ids.map((id): CompareRow => {
    const ma = a.find((m) => m.id === id) ?? null;
    const mb = b.find((m) => m.id === id) ?? null;
    const ref = (ma ?? mb)!;
    let diff: number | null = null;
    let diffNote: string | null = null;
    const group = groupOf(ref);
    if (!usable(ma) || !usable(mb)) diffNote = "Needs a usable value in both";
    else if (ma.unit !== mb.unit) diffNote = "Different units";
    else if (setupA.style !== setupB.style) diffNote = "Different styles";
    else if (group === "posture" && (setupA.view !== setupB.view || ma.view !== mb.view)) diffNote = "Different camera views";
    else diff = mb.value - ma.value;
    return { id, label: ref.label, a: ma, b: mb, diff, diffNote };
  });
  return rows.sort((x, y) => order[groupOf((x.a ?? x.b)!)] - order[groupOf((y.a ?? y.b)!)]);
}
