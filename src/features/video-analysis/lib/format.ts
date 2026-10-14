import { percentOfText } from "../../../core/measurements/idealWords";
import type { Measurement, MeasurementKind, MeasurementUnit } from "../../../core/measurements/types";
import type { CameraView, TargetDirection, ThrowSetup } from "../../../core/pose/types";

/**
 * A value with its unit. Share measurements read as a percentage of their window ("82% of the late
 * pull"); with `bare` (e.g. for a difference) just "82%".
 */
export function formatValue(value: number | null, unit: MeasurementUnit, id?: string, bare = false): string {
  if (value == null || !Number.isFinite(value)) return "—";
  switch (unit) {
    case "deg":
      return `${Math.round(value)}°`;
    case "ms":
      return `${Math.round(value)} ms`;
    case "ratio":
      if (id === "pose-detection-rate") return `${Math.round(value * 100)} %`;
      if (id) {
        const share = percentOfText(id, value);
        if (share) return bare ? `${Math.round(value * 100)}%` : share;
      }
      return value.toFixed(2);
    case "bodyHeights":
      return `${value.toFixed(2)} × body height`;
    case "px":
      return `${Math.round(value)} px`;
    case "normalized":
      return value.toFixed(3);
  }
}

export const KIND_TEXT: Record<MeasurementKind, string> = {
  "measured-2d": "Measured (2D)",
  estimate: "Estimate",
  manual: "Manual",
  imported: "Imported",
};

export type MeasurementGroup = "posture" | "timing" | "quality";

export const GROUP_TEXT: Record<MeasurementGroup, string> = {
  posture: "Posture & position",
  timing: "Timing",
  quality: "Data quality",
};

export function groupOf(m: Measurement): MeasurementGroup {
  if (m.id === "pose-detection-rate" || m.id.startsWith("quality-") || m.methodId.startsWith("quality")) return "quality";
  if (m.unit === "ms" || m.id.startsWith("interval-")) return "timing";
  return "posture";
}

export function groupMeasurements(ms: readonly Measurement[]): Record<MeasurementGroup, Measurement[]> {
  const out: Record<MeasurementGroup, Measurement[]> = { posture: [], timing: [], quality: [] };
  for (const m of ms) out[groupOf(m)].push(m);
  return out;
}

export const VIEW_TEXT: Record<CameraView, string> = {
  side: "Side view",
  rear: "Rear view",
  "front-oblique": "Front-oblique view",
  other: "Other view",
};

export const TARGET_TEXT: Record<TargetDirection, string> = {
  "image-left": "Target to the left of the picture",
  "image-right": "Target to the right of the picture",
  "away-from-camera": "Target away from the camera",
  "toward-camera": "Target toward the camera",
};

export function setupSummary(s: ThrowSetup): string {
  const hand = s.handedness === "right" ? "Right-hand" : "Left-hand";
  const style = s.style === "backhand" ? "backhand" : "forehand";
  return `${hand} ${style} · ${VIEW_TEXT[s.view]}`;
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "—";
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Short setup pieces for a one-line summary bar, e.g. ["Backhand", "Right hand", "Side view"]. */
export function setupParts(s: ThrowSetup): string[] {
  return [s.style === "backhand" ? "Backhand" : "Forehand", s.handedness === "right" ? "Right hand" : "Left hand", VIEW_TEXT[s.view]];
}

/** The first sentence of a paragraph (for one-line card summaries). Falls back to the whole text. */
export function firstSentence(text: string): string {
  const t = text.trim();
  // A sentence ends at . ! ? followed by a capitalised word (so "e.g. a" doesn't split) or the end.
  const m = /^.+?[.!?](?=\s+[A-Z("“]|$)/s.exec(t);
  return m ? m[0] : t;
}
