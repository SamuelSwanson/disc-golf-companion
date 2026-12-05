/**
 * "Whip" (issue #65): how well the throw moves like a whip, from the test throws. One number, one
 * line on the weakest part, and a plain note that it is an estimate. The maths is in src/core/whip.
 */
import { useMemo } from "react";
import { summariseWhip } from "../../../core/whip";
import { Card } from "../../../ui/components";
import type { TestThrow } from "../lib/controller";

const PART_NAME = { order: "Order", speedUp: "Hand speed-up", brake: "Plant brake" } as const;

export function WhipCard({ throws }: { throws: readonly TestThrow[] }) {
  const sum = useMemo(() => summariseWhip(throws.filter((t) => t.measured.score.score !== null).map((t) => t.measured.whip)), [throws]);
  if (!sum) return null;
  const parts = (["order", "speedUp", "brake"] as const).filter((k) => sum[k] !== null);
  return (
    <Card>
      <h2 style={{ marginTop: 0 }}>Whip</h2>
      <p style={{ margin: 0, fontSize: "1.6rem", fontWeight: 800 }}>
        {sum.score}
        <span className="muted" style={{ fontSize: "1rem", fontWeight: 500 }}> / 100</span>
      </p>
      <p style={{ margin: "0.4rem 0" }}>{sum.cue ?? "Smooth: the hips lead and the hand finishes fastest."}</p>
      {parts.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: "1.1rem" }}>
          {parts.map((k) => (
            <li key={k}>
              {PART_NAME[k]}: {Math.round(sum[k] as number)}
            </li>
          ))}
        </ul>
      )}
      <p className="muted" style={{ marginBottom: 0 }}>
        The plant leg and hip are the handle: when they stop, the hand whips through. An estimate from one camera, from {sum.throws} throw{sum.throws === 1 ? "" : "s"}.
      </p>
    </Card>
  );
}
