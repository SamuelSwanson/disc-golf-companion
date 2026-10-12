import type { DetectedEvent } from "../events/types";
import type { Measurement } from "../measurements/types";
import type { ThrowSetup } from "../pose/types";

/** Confidence in an INTERPRETATION (separate from measurement quality). */
export type InterpretationConfidence = "supported" | "possible" | "insufficient-evidence";

export interface CoachingInput {
  setup: ThrowSetup;
  fps: number;
  events: DetectedEvent[];
  measurements: Measurement[];
}

export interface EvidenceRef {
  /** Measurement id or event type the observation relies on. */
  kind: "measurement" | "event";
  id: string;
  /** Short human summary, e.g. "Elbow angle at release: 142° (moderate quality)". */
  summary: string;
  frame: number | null;
}

export interface Observation {
  id: string;
  ruleId: string;
  title: string;
  /** Wording already adjusted to the evidence quality. */
  explanation: string;
  confidence: InterpretationConfidence;
  evidence: EvidenceRef[];
}

export interface Recommendation {
  observationId: string;
  drillId: string;
  why: string;
  /** What to compare on follow-up throws. */
  followUpCheck: string;
}

export interface CoachingResult {
  observations: Observation[];
  recommendations: Recommendation[];
  /** Things the app could not assess and why (e.g. "Release not marked"). */
  limitations: string[];
}
