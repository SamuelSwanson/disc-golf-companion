import { Link } from "react-router";
import type { CoachingResult } from "../../../core/coaching/types";
import { getDrill } from "../../../content/drills";
import { Button, Card, InterpretationBadge } from "../../../ui/components";
import s from "./va.module.css";

/**
 * Local coaching view (observations → drills → limitations). Shows exactly what the engine
 * returned; each observation cites its evidence with jump-to-frame buttons.
 */
export function CoachingPanel({ coaching, onJumpToFrame }: { coaching: CoachingResult | null; onJumpToFrame: (frame: number) => void }) {
  const observations = coaching?.observations ?? [];
  const recommendations = coaching?.recommendations ?? [];
  const limitations = coaching?.limitations ?? [];
  return (
    <Card>
      <div className={s.panelTitle}>
        <h2>Coaching observations</h2>
      </div>
      {observations.length === 0 ? (
        <p className={s.small}>
          No observations yet. Mark <strong>plant-foot contact</strong> and <strong>release</strong> (and run the movement analysis for posture
          measurements) to unlock observations. The app only comments on what your data supports.
        </p>
      ) : (
        <ul className={s.list}>
          {observations.map((o) => {
            const recs = recommendations.filter((r) => r.observationId === o.id);
            return (
              <li key={o.id} className={s.item}>
                <div className={s.itemHead}>
                  <span className={s.itemTitle}>{o.title}</span>
                  <InterpretationBadge confidence={o.confidence} />
                </div>
                <p className={s.small} style={{ marginTop: "var(--space-1)" }}>
                  {o.explanation}
                </p>
                {o.evidence.length > 0 && (
                  <>
                    <p className={s.hint}>Evidence:</p>
                    <ul className={s.list}>
                      {o.evidence.map((ev) => (
                        <li key={`${ev.kind}-${ev.id}`} className={s.row}>
                          <span className={s.small}>{ev.summary}</span>
                          {ev.frame != null && (
                            <Button size="small" onClick={() => onJumpToFrame(ev.frame!)} aria-label={`Jump to frame ${ev.frame}: ${ev.summary}`}>
                              Frame {ev.frame}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {recs.length > 0 && (
                  <>
                    <p className={s.hint} style={{ marginTop: "var(--space-2)" }}>
                      Suggested drills:
                    </p>
                    <ul className={s.list}>
                      {recs.map((r) => (
                        <li key={r.drillId}>
                          <Link to={`/drills/${encodeURIComponent(r.drillId)}`}>{getDrill(r.drillId)?.name ?? r.drillId}</Link>
                          <span className={s.small}> — {r.why}</span>
                          {r.followUpCheck && <p className={s.hint}>Check next time: {r.followUpCheck}</p>}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {limitations.length > 0 && (
        <>
          <h3 className={s.groupTitle}>What couldn't be assessed</h3>
          <ul className={s.small} style={{ margin: 0, paddingLeft: "1.2em" }}>
            {limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </>
      )}
      <p className={s.hint} style={{ marginTop: "var(--space-3)" }}>
        Not medical advice. Stop any drill that causes pain.
      </p>
    </Card>
  );
}
