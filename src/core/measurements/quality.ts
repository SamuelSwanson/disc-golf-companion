/** Quality bookkeeping: start at "high" and apply caps, each with a plain-language reason. */
import type { DetectedEvent } from "../events/types";
import { THROW_EVENT_LABELS } from "../events/types";
import type { Quality } from "./types";

const RANK: Record<Quality, number> = { insufficient: 0, low: 1, moderate: 2, high: 3 };

export function minQuality(a: Quality, b: Quality): Quality {
  return RANK[a] <= RANK[b] ? a : b;
}

export class QualityTracker {
  level: Quality = "high";
  readonly reasons: string[] = [];

  /** Lower the quality to at most `level`, recording why. Reasons are kept even if no change. */
  cap(level: Quality, reason: string): this {
    this.level = minQuality(this.level, level);
    if (!this.reasons.includes(reason)) this.reasons.push(reason);
    return this;
  }

  note(reason: string): this {
    if (!this.reasons.includes(reason)) this.reasons.push(reason);
    return this;
  }

  get insufficient(): boolean {
    return this.level === "insufficient";
  }
}

/** fps cap for timing (ARCHITECTURE Q4 policy). */
export function fpsTimingCap(fps: number): { level: Quality; reason: string | null } {
  if (fps >= 120) return { level: "high", reason: null };
  if (fps >= 60) return { level: "moderate", reason: `${fps} fps limits timing precision (moderate); 120 fps or more is recommended.` };
  return { level: "low", reason: `${fps} fps gives low timing precision; 120 fps or more is recommended.` };
}

/** Cap from how an event was obtained. */
export function applyEventCap(q: QualityTracker, e: DetectedEvent): void {
  const label = THROW_EVENT_LABELS[e.type];
  if (e.status === "manual") {
    q.note(`${label} was marked manually.`);
  } else if (e.status === "auto") {
    if (e.confidence !== "high") q.cap(e.confidence === "moderate" ? "moderate" : "low", `${label} was detected automatically with ${e.confidence} confidence.`);
    else q.note(`${label} was detected automatically (high confidence) — check it.`);
  } else if (e.status === "estimated") {
    q.cap("low", `${label} is only an estimate.`);
  }
}

/** Cap from mean raw visibility of the landmarks used. */
export function applyVisibilityCap(q: QualityTracker, meanVis: number, what: string): void {
  if (meanVis >= 0.8) return;
  if (meanVis >= 0.6) q.cap("moderate", `${what} visibility averaged ${(meanVis * 100).toFixed(0)}% (partly hidden or blurred).`);
  else q.cap("low", `${what} visibility averaged only ${(meanVis * 100).toFixed(0)}%.`);
}
