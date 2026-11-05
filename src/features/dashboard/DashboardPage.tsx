import { useEffect, useState } from "react";
import { Link } from "react-router";
import { listAnalyses } from "../../data/repositories/analyses";
import { getSettings } from "../../data/repositories/settings";
import { daysSince, isBackupDue } from "../../data/storage";
import type { VideoAnalysisRecord } from "../../data/types";
import { Badge, Notice } from "../../ui/components";
import { usePlanHome } from "../plan/lib/usePlanHome";
import { Today } from "../plan/Today";
import s from "./DashboardPage.module.css";

const RECENT_LIMIT = 6;

const VIEW_LABEL: Record<string, string> = {
  side: "Side view",
  rear: "Rear view",
  "front-oblique": "Front-oblique",
  other: "Other view",
};

interface DashboardData {
  recent: VideoAnalysisRecord[];
  total: number;
  backupDue: boolean;
  daysSinceBackup: number | null;
}

/**
 * Route: / — Today while a 2-week plan runs (issue #56), otherwise the first-run home: one line on
 * what this is, then the throw test. Nothing shows for the moment it takes to look the plan up, so
 * plan users don't see a flash of the other home.
 */
export default function DashboardPage() {
  const { home, setPlan, reload } = usePlanHome();
  if (home === undefined) return null;
  if (home) return <Today home={home} onPlan={setPlan} onReload={reload} />;
  return <FirstRunHome />;
}

/**
 * No plan running: one main action, the throw test. Session and Live Coach history are on
 * Progress; how to film a throw is on the Video Analysis page. Filmed throws (and the backup
 * reminder for them) only show for people who have some.
 */
function FirstRunHome() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([listAnalyses(), getSettings()])
      .then(([all, settings]) => {
        if (!alive) return;
        const now = new Date();
        setData({
          recent: all.slice(0, RECENT_LIMIT),
          total: all.length,
          backupDue: isBackupDue(settings.lastBackupAt, all.length, now),
          daysSinceBackup: daysSince(settings.lastBackupAt, now),
        });
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className={s.page}>
      <section className={s.hero} aria-labelledby="hero-title">
        <p className={s.eyebrow}>Hands-free disc golf coach</p>
        <h1 id="hero-title" className={s.heroTitle}>
          A better throw in 10 minutes a day
        </h1>
        <p className={s.heroLead}>Test your throw, get a 2-week plan, test again.</p>
        <Link to="/session" className={[s.cta, s.ctaPrimary].join(" ")}>
          Start the throw test
        </Link>
        <p className={s.privacy}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <path d="M8 1 2 3.5V8c0 3.2 2.6 6 6 7 3.4-1 6-3.8 6-7V3.5L8 1Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          Runs on your device. Nothing is recorded or uploaded.
        </p>
      </section>

      {error && (
        <Notice tone="error">
          Your saved throws couldn&apos;t be loaded. This can happen in a private window, or when the browser blocks site storage. The throw test
          still works.
        </Notice>
      )}

      {data?.backupDue && (
        <Notice tone="warning">
          <strong>Back up your analyses.</strong>{" "}
          {data.daysSinceBackup === null ? "You haven't made a backup yet." : `Your last backup was ${data.daysSinceBackup} days ago.`} Your data lives
          only in this browser, which can clear it (Safari may after 7 days without a visit). <Link to="/settings#backup">Export a backup</Link>
        </Notice>
      )}

      {data && data.total > 0 && (
        <section aria-labelledby="recent-title" className={s.recent}>
          <div className={s.sectionHead}>
            <h2 id="recent-title">Recent analyses</h2>
            {data.total >= 2 && (
              <Link to="/compare" className={s.cta}>
                Compare two throws
              </Link>
            )}
          </div>
          <ul className={s.grid}>
            {data.recent.map((a) => (
              <li key={a.id}>
                <AnalysisCard analysis={a} />
              </li>
            ))}
          </ul>
          {data.total > data.recent.length && (
            <p className="muted">
              Showing the {data.recent.length} most recent of {data.total} analyses.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

function AnalysisCard({ analysis: a }: { analysis: VideoAnalysisRecord }) {
  const date = new Date(a.createdAt);
  const dateText = Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { dateStyle: "medium" });
  return (
    <Link to={`/analyze/${encodeURIComponent(a.id)}`} className={s.card}>
      <div className={s.thumb}>
        {a.thumbnail ? (
          <img src={a.thumbnail} alt="" loading="lazy" />
        ) : (
          <svg viewBox="0 0 32 32" width="40" height="40" aria-hidden>
            <ellipse cx="16" cy="16" rx="13" ry="5" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
        )}
      </div>
      <div className={s.cardBody}>
        <span className={s.cardTitle}>{a.title || "Untitled throw"}</span>
        <span className={s.cardDate}>{dateText}</span>
        <span className={s.badges}>
          <Badge>{a.setup.style === "backhand" ? "Backhand" : "Forehand"}</Badge>
          <Badge>{a.setup.handedness === "right" ? "Right hand" : "Left hand"}</Badge>
          <Badge>{VIEW_LABEL[a.setup.view] ?? a.setup.view}</Badge>
          {a.isSample && <Badge color="var(--info)">Sample</Badge>}
        </span>
      </div>
    </Link>
  );
}
