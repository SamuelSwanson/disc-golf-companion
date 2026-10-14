import { useEffect, useState } from "react";
import { Link } from "react-router";
import { listAnalyses } from "../../data/repositories/analyses";
import { getSettings } from "../../data/repositories/settings";
import { daysSince, isBackupDue } from "../../data/storage";
import type { VideoAnalysisRecord } from "../../data/types";
import { Badge, Card, Notice } from "../../ui/components";
import { RecentLiveSessions } from "../live-coach/components/LiveHistory";
import s from "./DashboardPage.module.css";

const RECENT_LIMIT = 6;

type StepStatus = "ready" | "early" | "soon";

interface Step {
  title: string;
  text: string;
  status: StepStatus;
  link?: { to: string; label: string; hash?: boolean };
}

/** The training loop. Keep `status` honest: only mark "ready" what actually works today. */
const STEPS: Step[] = [
  { title: "Record", text: "Film a short clip of one throw from the side or from behind.", status: "ready", link: { to: "#filming", label: "Filming tips", hash: true } },
  { title: "Analyse", text: "The app finds your joints in every frame, on this device. Mark key moments like plant and release.", status: "ready", link: { to: "/analyze", label: "Start" } },
  { title: "Pick a priority", text: "See observations about your form, each linked to the measurements behind it. Choose one thing to work on.", status: "early" },
  { title: "Do a drill", text: "Practise with a drill matched to that priority.", status: "ready", link: { to: "/drills", label: "Drill library" } },
  { title: "Record follow-up throws", text: "Film again after practising, linked to your earlier baseline.", status: "soon" },
  { title: "Compare", text: "Put two throws side by side to see what changed.", status: "ready", link: { to: "/compare", label: "Compare" } },
];

const STATUS_LABEL: Record<StepStatus, { text: string; color: string }> = {
  ready: { text: "Available", color: "var(--q-high)" },
  early: { text: "Early version", color: "var(--q-moderate)" },
  soon: { text: "Coming soon", color: "var(--q-insufficient)" },
};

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

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className={s.page}>
      <section className={s.hero} aria-labelledby="hero-title">
        <div className={s.heroText}>
          <p className={s.eyebrow}>Throwing-form analysis</p>
          <h1 id="hero-title" className={s.heroTitle}>
            See what your body is doing in the throw, then train one thing at a time.
          </h1>
          <p className={s.heroLead}>
            Upload a short video of a backhand or forehand. The app tracks your body frame by frame, measures what a 2D
            video can honestly show, and points you to a drill. Everything runs in your browser.
          </p>
          <div className={s.ctas}>
            <Link to="/analyze" className={[s.cta, s.ctaPrimary].join(" ")}>
              Analyse a throw
            </Link>
            <a href="#filming" className={s.cta}>
              How to film your throw
            </a>
          </div>
        </div>
        <ol className={s.steps} aria-label="How it works">
          {STEPS.map((step, i) => (
            <li key={step.title} className={[s.step, step.status === "soon" && s.stepSoon].filter(Boolean).join(" ")}>
              <span className={s.stepNum} aria-hidden>
                {i + 1}
              </span>
              <div className={s.stepBody}>
                <div className={s.stepHead}>
                  <h3 className={s.stepTitle}>{step.title}</h3>
                  <Badge color={STATUS_LABEL[step.status].color}>{STATUS_LABEL[step.status].text}</Badge>
                </div>
                <p className={s.stepText}>{step.text}</p>
                {step.link &&
                  (step.link.hash ? (
                    <a href={step.link.to} className={s.stepLink}>
                      {step.link.label} →
                    </a>
                  ) : (
                    <Link to={step.link.to} className={s.stepLink}>
                      {step.link.label} →
                    </Link>
                  ))}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {error && (
        <Notice tone="error">
          Your saved analyses could not be loaded ({error}). This can happen in a private window or when the browser
          blocks site storage.
        </Notice>
      )}

      {data?.backupDue && (
        <Notice tone="warning">
          <strong>Back up your analyses.</strong>{" "}
          {data.daysSinceBackup === null
            ? "You haven't made a backup yet."
            : `Your last backup was ${data.daysSinceBackup} days ago.`}{" "}
          Your data lives only in this browser, which can clear it (Safari may after 7 days without a visit).{" "}
          <Link to="/settings#backup">Export a backup</Link>
        </Notice>
      )}

      <section aria-labelledby="recent-title" className={s.recent}>
        <div className={s.sectionHead}>
          <h2 id="recent-title">Recent analyses</h2>
          {data && data.total >= 2 && (
            <Link to="/compare" className={s.cta}>
              Compare two throws
            </Link>
          )}
        </div>
        {!data && !error && <p className="muted">Loading…</p>}
        {data && data.total === 0 && (
          <Card className={s.empty}>
            <h3>No analyses yet</h3>
            <p className="muted">
              Your analysed throws will appear here. Start with one clip; a side view filmed from about 6 m away works best.
            </p>
            <Link to="/analyze" className={[s.cta, s.ctaPrimary].join(" ")}>
              Analyse your first throw
            </Link>
          </Card>
        )}
        {data && data.total > 0 && (
          <>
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
          </>
        )}
      </section>

      <RecentLiveSessions />

      <FilmingTips />

      <p className={s.privacy}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
          <path d="M8 1 2 3.5V8c0 3.2 2.6 6 6 7 3.4-1 6-3.8 6-7V3.5L8 1Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        Videos are analysed on this device and never uploaded. Your data stays in this browser.{" "}
        <Link to="/settings#data">Where your data lives</Link>
      </p>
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

function FilmingTips() {
  return (
    <Card className={s.filming}>
      <h2 id="filming" className={s.anchor}>
        How to film your throw
      </h2>
      <p className="muted">Good footage matters more than anything else for useful results.</p>
      <div className={s.tipsGrid}>
        <div>
          <h3>Camera position</h3>
          <ul>
            <li>
              <strong>Side view:</strong> stand the phone about 5–8 m away, side-on to your throwing line, at hip height.
            </li>
            <li>
              <strong>Rear view:</strong> about 4–6 m behind you, looking down the line toward the target.
            </li>
            <li>Use a tripod or prop the phone up. Keep it still; don&apos;t follow the throw.</li>
          </ul>
        </div>
        <div>
          <h3>Framing</h3>
          <ul>
            <li>Your whole body, head to feet, in frame for the entire throw, including the run-up and follow-through.</li>
            <li>Landscape (sideways) orientation. Don&apos;t zoom.</li>
            <li>Only one person in the picture.</li>
          </ul>
        </div>
        <div>
          <h3>Phone settings</h3>
          <ul>
            <li>
              <strong>Slow-motion (120 or 240 fps)</strong> gives the best timing. 60 fps is OK; 30 fps limits timing
              results.
            </li>
            <li>
              iPhone: Settings → Camera → Formats → <strong>Most Compatible</strong> so the video plays on any computer.
            </li>
            <li>Good daylight, and clothes that contrast with the background.</li>
          </ul>
        </div>
      </div>
      <p className={s.tipsFoot}>
        The full filming guide is in the project docs (<code>docs/RECORDING-GUIDE.md</code>).{" "}
        <Link to="/analyze">Ready? Analyse a throw →</Link>
      </p>
    </Card>
  );
}
