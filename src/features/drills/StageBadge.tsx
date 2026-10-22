import { DRILL_STAGE_HINTS, DRILL_STAGE_LABELS, type DrillStage } from "../../content/schema";
import { Badge } from "../../ui/components";

/** A drill's footwork stage (no throw → standstill → one step → run-up), with the stage's hint as tooltip. */
export function StageBadge({ stage }: { stage: DrillStage }) {
  return (
    <Badge color="var(--text)" title={DRILL_STAGE_HINTS[stage]}>
      Stage: {DRILL_STAGE_LABELS[stage]}
    </Badge>
  );
}
