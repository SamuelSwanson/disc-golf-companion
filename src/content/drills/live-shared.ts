/**
 * Live Coach pieces shared by several script files (live-scripts-*.ts). Thresholds are
 * PLACEHOLDERS unless stated otherwise. See docs/LIVE-COACH-AUTHORING.md.
 */
import type { Drill } from "../schema";

type LiveScript = NonNullable<Drill["live"]>;
export type SequenceStep = NonNullable<LiveScript["sequence"]>["steps"][number];

/**
 * "Reach back" sequence step (side view, needs the target side). Owner: full reach-back is a split
 * second, so it is a pass-through step with no hold: the next call follows straight away.
 */
export function reachBackStep(timeoutMs = 4000): SequenceStep {
  return {
    id: "reach-back",
    cue: "Reach back",
    passThrough: true, // full reach-back is a split second: never pause on it
    reCue: "Reach back a bit further",
    detect: { source: "hand-forward", max: -0.3, hysteresis: 0.06, holdMs: 0 },
    timeoutMs,
  };
}
