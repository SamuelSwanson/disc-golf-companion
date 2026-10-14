import { Link } from "react-router";
import { getDrill } from "../../../content/drills";
import type { LiveSessionSummary } from "../../../core/live";
import { Button, Card, Notice } from "../../../ui/components";
import type { SaveState } from "../lib/persistence";
import { VIEW_LABEL } from "../lib/wording";
import s from "../live.module.css";

const SAVE_TEXT: Record<SaveState, string> = {
  pending: "Saving this session…",
  saved: "Saved to your history. You'll find it on the home page and on the drill's page.",
  empty: "No reps were counted, so this session wasn't saved.",
  failed: "This session couldn't be saved on this device (the browser may be blocking storage). The summary disappears when you leave the page.",
};

export function SummaryView({ summary, saved, onAgain }: { summary: LiveSessionSummary; saved: SaveState; onAgain: () => void }) {
  const next = summary.suggestedDrillId ? getDrill(summary.suggestedDrillId) : undefined;
  return (
    <div className={s.page}>
      <h1>Session summary</h1>
      <Card>
        <p className={s.big}>{summary.totalReps} reps</p>
        <ul className={s.list}>
          {summary.views.map((v) => (
            <li key={v.view}>
              {VIEW_LABEL[v.view]}: {v.reps} of {v.target}
            </li>
          ))}
          {summary.views.length === 0 && <li>No reps were counted.</li>}
        </ul>
      </Card>

      {summary.checks.length > 0 && (
        <Card>
          <h2>Checks</h2>
          <table className={s.summaryTable}>
            <thead>
              <tr>
                <th scope="col">Check</th>
                <th scope="col">Passed</th>
                <th scope="col">Close / Fix</th>
                <th scope="col">Couldn't see</th>
              </tr>
            </thead>
            <tbody>
              {summary.checks.map((c) => (
                <tr key={c.id}>
                  <td>{c.label}</td>
                  <td>{c.passRate === null ? "–" : `${c.passed} of ${c.judged} (${Math.round(c.passRate * 100)}%)`}</td>
                  <td>
                    {c.close} / {c.failed}
                  </td>
                  <td>{c.unknown}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted" style={{ marginTop: "var(--space-2)", marginBottom: 0 }}>
            Rough 2D estimates with first-guess thresholds — a guide for practice, not a measurement.
          </p>
        </Card>
      )}

      <Card>
        <h2>Most common fault</h2>
        <p>{summary.mostCommonFault ? `${summary.mostCommonFault.label} (${summary.mostCommonFault.count} reps)` : "Nothing stood out. Nice work."}</p>
        {next && (
          <p>
            Suggested next drill: <Link to={`/drills/${next.id}`}>{next.name}</Link>
            {next.live && (
              <>
                {" "}
                · <Link to={`/live/${next.id}`}>coach me live</Link>
              </>
            )}
          </p>
        )}
      </Card>

      <Notice tone={saved === "failed" ? "warning" : "info"}>{SAVE_TEXT[saved]}</Notice>

      <div className={s.actions}>
        <Button variant="primary" className={s.bigButton} onClick={onAgain}>
          Go again
        </Button>
        <Link to="/live">All live drills</Link>
      </div>
    </div>
  );
}
