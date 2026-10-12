/**
 * RecommendationList — renders a coaching result (observations + evidence + drill links).
 * Embed it anywhere inside the router (it uses <Link>).
 *
 * Props:
 *   result          CoachingResult from runCoaching(). If it also carries
 *                   `additionalObservationCount` (runCoaching's CoachingReport does), a
 *                   "N more not shown" line is displayed.
 *   onJumpToFrame?  (frame: number) => void. When given, each evidence item with a frame gets a
 *                   "Go to frame N" button that calls it (e.g. to seek the video player).
 *                   Without it, the frame number is shown as plain text.
 *   showLimitations? boolean, default true. Show the "What this analysis can't tell you" list.
 *
 * Example:
 *   <RecommendationList result={runCoaching(input)} onJumpToFrame={(f) => player.seekToFrame(f)} />
 */
import { Link } from "react-router";
import type { CoachingResult } from "../../core/coaching/types";
import { getDrill } from "../../content/drills";
import { hiddenObservationsLimitation } from "../../core/coaching/engine";
import { Button, Card, InterpretationBadge, Notice } from "../../ui/components";
import s from "./drills.module.css";

export interface RecommendationListProps {
  result: CoachingResult & { additionalObservationCount?: number };
  onJumpToFrame?: (frame: number) => void;
  showLimitations?: boolean;
}

export function RecommendationList({ result, onJumpToFrame, showLimitations = true }: RecommendationListProps) {
  const { observations, recommendations, limitations } = result;
  const hidden = result.additionalObservationCount ?? 0;
  // The engine also states the hidden count as a limitation; show it once, as its own line.
  const shownLimitations = hidden > 0 ? limitations.filter((l) => l !== hiddenObservationsLimitation(hidden)) : limitations;

  return (
    <div className={s.recList}>
      {observations.length === 0 ? (
        <Notice>No observations for this clip. See the notes below for what the app could not assess.</Notice>
      ) : (
        observations.map((o) => {
          const recs = recommendations.filter((r) => r.observationId === o.id);
          return (
            <Card key={o.id} className={s.obs}>
              <div className={s.obsHead}>
                <h3>{o.title}</h3>
                <InterpretationBadge confidence={o.confidence} />
              </div>
              <p style={{ margin: 0 }}>{o.explanation}</p>

              {o.evidence.length > 0 && (
                <div>
                  <p className={s.small} style={{ margin: 0 }}>
                    Evidence used:
                  </p>
                  <ul className={s.evidence}>
                    {o.evidence.map((e) => (
                      <li key={`${e.kind}:${e.id}`}>
                        <span>{e.summary}</span>
                        {e.frame !== null &&
                          (onJumpToFrame ? (
                            <Button size="small" onClick={() => onJumpToFrame(e.frame!)} aria-label={`Go to frame ${e.frame} (${e.summary})`}>
                              Go to frame {e.frame}
                            </Button>
                          ) : (
                            <span className={s.small}>(frame {e.frame})</span>
                          ))}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {recs.length > 0 && (
                <div>
                  <p className={s.small} style={{ margin: 0 }}>
                    Suggested drill{recs.length > 1 ? "s" : ""}:
                  </p>
                  <ul className={s.drillRecs}>
                    {recs.map((r) => (
                      <li key={r.drillId}>
                        <Link to={`/drills/${r.drillId}`}>{getDrill(r.drillId)?.name ?? r.drillId}</Link> — {r.why}
                        <br />
                        <span className={s.small}>Check later: {r.followUpCheck}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          );
        })
      )}

      {hidden > 0 && (
        <p className={s.small} style={{ margin: 0 }}>
          {hidden} more observation{hidden === 1 ? "" : "s"} not shown — work on the top ones first.
        </p>
      )}

      {showLimitations && shownLimitations.length > 0 && (
        <Notice>
          <strong>What this analysis can’t tell you</strong>
          <ul className={s.limitations}>
            {shownLimitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  );
}

export default RecommendationList;
