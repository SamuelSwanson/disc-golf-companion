/**
 * Saved Live Coach sessions: the recent ones (home page) and one drill's history with a simple
 * trend (drill page). Summaries only; nothing here plays or stores video.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { getDrill } from "../../../content/drills";
import { checkTrends, type TrendWord } from "../../../core/live";
import { listLiveSessions, listLiveSessionsForDrill } from "../../../data/repositories/liveSessions";
import type { LiveSessionRecord } from "../../../data/types";
import { Card } from "../../../ui/components";
import { modeText, VIEW_LABEL } from "../lib/wording";
import s from "../live.module.css";

/** Sessions used for the trend. */
const TREND_SESSIONS = 5;

const TREND_TEXT: Record<TrendWord, string> = { improving: "Improving", slipping: "Slipping", steady: "Steady" };

const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

function dateText(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { dateStyle: "medium" });
}

function useSessions(load: () => Promise<LiveSessionRecord[]>, key: string): LiveSessionRecord[] | null {
  const [sessions, setSessions] = useState<{ key: string; list: LiveSessionRecord[] } | null>(null);
  useEffect(() => {
    let alive = true;
    load()
      .then((list) => alive && setSessions({ key, list }))
      .catch(() => alive && setSessions({ key, list: [] }));
    return () => {
      alive = false;
    };
    // `load` changes every render; `key` says when to reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return sessions && sessions.key === key ? sessions.list : null;
}

function SessionLine({ session: x, showDrill }: { session: LiveSessionRecord; showDrill: boolean }) {
  const drill = getDrill(x.drillId);
  const views = x.views.map((v) => `${VIEW_LABEL[v.view]} ${v.reps}`).join(", ");
  return (
    <li className={s.historyItem}>
      <span>
        {showDrill && (
          <>
            <Link to={`/drills/${x.drillId}#live-history`}>{drill?.name ?? x.drillId}</Link>
            <br />
          </>
        )}
        <span className={s.historyMeta}>
          {dateText(x.endedAt)} · {x.totalReps} reps{views ? ` (${views})` : ""} · {modeText(x)}
        </span>
      </span>
      <span className={s.historyMeta}>
        {x.checks
          .filter((c) => c.passRate !== null)
          .map((c) => `${c.label}: ${pct(c.passRate)}`)
          .join(" · ") || "Nothing could be judged"}
        <br />
        {x.mostCommonFault ? `Most common fault: ${x.mostCommonFault.label}` : "No fault stood out"}
      </span>
    </li>
  );
}

/** Home page: the most recent Live Coach sessions. Shows nothing until one has been saved. */
export function RecentLiveSessions({ limit = 5 }: { limit?: number }) {
  const sessions = useSessions(() => listLiveSessions(limit), `recent-${limit}`);
  if (!sessions || sessions.length === 0) return null;
  return (
    <section aria-labelledby="live-recent-title" className={s.history}>
      <h2 id="live-recent-title">Recent Live Coach sessions</h2>
      <Card>
        <ul className={s.historyList}>
          {sessions.map((x) => (
            <SessionLine key={x.id} session={x} showDrill />
          ))}
        </ul>
        <p className="muted" style={{ marginBottom: 0 }}>
          Pass rate = the share of reps where the check was green. Open a drill to see how it is trending.
        </p>
      </Card>
    </section>
  );
}

/** Drill page: this drill's saved sessions and the pass-rate trend per check. */
export function DrillLiveHistory({ drillId }: { drillId: string }) {
  const sessions = useSessions(() => listLiveSessionsForDrill(drillId, 20), drillId);
  if (!sessions) return null;
  const trends = checkTrends(sessions, TREND_SESSIONS);
  const shown = Math.min(sessions.length, TREND_SESSIONS);
  return (
    <Card>
      <h2 id="live-history">Your Live Coach history</h2>
      {sessions.length === 0 ? (
        <p className="muted" style={{ marginBottom: 0 }}>
          No saved sessions yet. Finish a Live Coach session for this drill and it will show up here.
        </p>
      ) : (
        <div className={s.history}>
          {trends.length > 0 && (
            <table className={s.trendTable}>
              <caption className="muted" style={{ textAlign: "left" }}>
                Pass rate per check over your last {shown === 1 ? "session" : `${shown} sessions`} (oldest → newest)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Check</th>
                  <th scope="col">Pass rate</th>
                  <th scope="col">Trend</th>
                </tr>
              </thead>
              <tbody>
                {trends.map((t) => (
                  <tr key={t.id}>
                    <td>{t.label}</td>
                    <td className={s.trendRates}>{t.rates.map(pct).join(" → ")}</td>
                    <td>{t.trend ? TREND_TEXT[t.trend] : "Not enough sessions yet"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <ul className={s.historyList} aria-label="Saved sessions">
            {sessions.slice(0, 10).map((x) => (
              <SessionLine key={x.id} session={x} showDrill={false} />
            ))}
          </ul>
          <p className="muted" style={{ margin: 0 }}>
            Rough 2D camera estimates with first-guess thresholds. Use the trend as a guide, not a measurement.
          </p>
        </div>
      )}
    </Card>
  );
}
