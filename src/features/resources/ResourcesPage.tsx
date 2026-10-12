import type { ReactNode } from "react";
import { Link } from "react-router";
import { ALL_CREATORS } from "../../content/creators";
import { resourcesByCreator } from "../../content/resources";
import { TOPIC_LABELS, type Resource, type VerificationStatus } from "../../content/schema";
import { getDrill } from "../../content/drills";
import { Badge, Card, Notice } from "../../ui/components";
import s from "./resources.module.css";

const STATUS: Record<VerificationStatus, { text: string; color: string; title: string }> = {
  verified: { text: "Official links verified", color: "var(--q-high)", title: "Links confirmed from the creator's own channel or site" },
  "partly-verified": { text: "Partly verified", color: "var(--q-moderate)", title: "Some details still unconfirmed — see the note" },
  unverified: { text: "Unverified", color: "var(--q-insufficient)", title: "No official link confirmed yet" },
};

const FORMAT: Record<Resource["format"], string> = {
  "youtube-channel": "YouTube channel",
  video: "Video",
  playlist: "Playlist",
  website: "Website",
  course: "Course",
  social: "Social",
};

const ACCESS: Record<Resource["access"], string> = { free: "Free", paid: "Paid", unknown: "Cost unknown" };

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <span className={s.srOnly}> (opens in a new tab)</span>
    </a>
  );
}

export default function ResourcesPage() {
  return (
    <div className={s.page}>
      <h1 style={{ margin: 0 }}>Resources</h1>
      <p className={s.intro}>Instruction from independent disc golf coaches and creators, grouped by creator.</p>
      <Notice>
        These are <strong>third-party resources</strong>. This app is not affiliated with, sponsored by, or endorsed by any of these
        creators. Summaries are our own short descriptions; links go to the creators’ own pages. Links were checked on the date shown
        and may change.
      </Notice>

      {ALL_CREATORS.map((c) => {
        const status = STATUS[c.verificationStatus];
        const resources = resourcesByCreator(c.id);
        return (
          <Card key={c.id} className={s.creator}>
            <div className={s.head}>
              <h2 id={`creator-${c.id}`}>{c.name}</h2>
              <Badge color={status.color} title={status.title}>
                {status.text}
              </Badge>
            </div>

            {c.officialUrls.length > 0 ? (
              <ul className={s.links} aria-label={`${c.name} official links`}>
                {c.officialUrls.map((u) => (
                  <li key={u.url}>
                    <ExternalLink href={u.url}>{u.label}</ExternalLink>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={s.pending} style={{ margin: 0 }}>
                Link pending verification.
              </p>
            )}
            <p className={s.notes}>
              {c.notes} <span>Last checked {c.lastVerified}.</span>
            </p>

            {resources.length > 0 && (
              <ul className={s.list} aria-labelledby={`creator-${c.id}`}>
                {resources.map((r) => {
                  const drills = r.relatedDrillIds.map((id) => getDrill(id)).filter((d) => d !== undefined);
                  return (
                    <li key={r.id} className={s.item}>
                      <span className={s.itemTitle}>
                        <ExternalLink href={r.url}>{r.title}</ExternalLink>
                      </span>
                      <p>{r.summary}</p>
                      <p className={s.small}>Useful when: {r.useCase}</p>
                      <div className={s.tags}>
                        <Badge>{FORMAT[r.format]}</Badge>
                        <Badge color={r.access === "free" ? "var(--q-high)" : "var(--text-muted)"}>{ACCESS[r.access]}</Badge>
                        {r.topics.map((t) => (
                          <Badge key={t} color="var(--text-muted)">
                            {TOPIC_LABELS[t]}
                          </Badge>
                        ))}
                      </div>
                      {drills.length > 0 && (
                        <p className={s.small}>
                          Related drills:{" "}
                          {drills.map((d, i) => (
                            <span key={d.id}>
                              {i > 0 && ", "}
                              <Link to={`/drills/${d.id}`}>{d.name}</Link>
                            </span>
                          ))}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        );
      })}
    </div>
  );
}
