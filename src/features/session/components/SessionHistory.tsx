import { useEffect, useState } from "react";
import { listGuidedSessions } from "../../../data/repositories/guidedSessions";
import type { GuidedSessionRecord } from "../../../data/types";
import { Card } from "../../../ui/components";
import live from "../../live-coach/live.module.css";
import { playerWords, SESSION_VIEW_NAME } from "../lib/wording";

/** "Side 58 → 67 · Back 63 → 72" for sessions filmed from both views (older ones had one). */
function viewsLine(r: GuidedSessionRecord): string | null {
  const parts = (["side", "rear"] as const).flatMap((v) => {
    const b = r.before.views?.[v];
    if (!b) return [];
    const a = r.after?.views?.[v];
    return [`${SESSION_VIEW_NAME[v]} ${b.score ?? "–"}${r.after ? ` → ${a?.score ?? "–"}` : ""}`];
  });
  return parts.length > 1 ? parts.join(" · ") : null;
}

/** The last few saved Guided Sessions: date, before → after, and the main thing worked on. */
export function SessionHistory({ limit = 5 }: { limit?: number }) {
  const [rows, setRows] = useState<GuidedSessionRecord[] | null>(null);
  useEffect(() => {
    let alive = true;
    listGuidedSessions(limit)
      .then((r) => alive && setRows(r))
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, [limit]);
  if (!rows || rows.length === 0) return null;
  return (
    <Card>
      <h2>Your recent sessions</h2>
      <table className={live.summaryTable}>
        <thead>
          <tr>
            <th>When</th>
            <th>Score</th>
            <th>Worked on</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                {new Date(r.endedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                <br />
                <small className="muted">{playerWords(r.style, r.handedness)}</small>
              </td>
              <td>
                {r.before.score ?? "–"}
                {r.after && (
                  <>
                    {" → "}
                    <strong>{r.after.score ?? "–"}</strong>
                    {r.change && (
                      <small className="muted">
                        {" "}
                        ({r.change.delta > 0 ? "+" : ""}
                        {r.change.delta}
                        {r.change.clear ? "" : ", may be noise"})
                      </small>
                    )}
                  </>
                )}
                {viewsLine(r) && (
                  <>
                    <br />
                    <small className="muted">{viewsLine(r)}</small>
                  </>
                )}
              </td>
              <td>{r.focus[0]?.title ?? <span className="muted">Nothing stood out</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
