import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { getDrill } from "../../content/drills";
import { getCreator } from "../../content/creators";
import { getResource } from "../../content/resources";
import { TOPIC_LABELS } from "../../content/schema";
import { MEASUREMENT_CATALOG } from "../../core/measurements/catalog";
import { THROW_EVENT_LABELS } from "../../core/events/types";
import { Badge, Card, Notice } from "../../ui/components";
import { DrillLiveHistory } from "../live-coach/components/LiveHistory";
import { SKILL_COLORS, SKILL_LABELS, STYLE_LABELS, TECHDISC_LABELS } from "./labels";
import { StageBadge } from "./StageBadge";
import s from "./drills.module.css";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className={s.section}>
      <h2>{title}</h2>
      {children}
    </Card>
  );
}

function List({ items, ordered }: { items: string[]; ordered?: boolean }) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag>
      {items.map((it) => (
        <li key={it}>{it}</li>
      ))}
    </Tag>
  );
}

export default function DrillDetailPage() {
  const { id = "" } = useParams();
  const drill = getDrill(id);

  if (!drill) {
    return (
      <div className={s.detail}>
        <Link to="/drills" className={s.back}>
          ← All drills
        </Link>
        <h1>Drill not found</h1>
        <Notice tone="warning">There is no drill with the id “{id}”. It may have been renamed.</Notice>
      </div>
    );
  }

  const resources = drill.relatedResourceIds.map(getResource).filter((r) => r !== undefined);
  const dosage = [drill.dosage.reps, drill.dosage.duration, drill.dosage.frequency].filter(Boolean).join(" · ");

  return (
    <article className={s.detail}>
      <Link to="/drills" className={s.back}>
        ← All drills
      </Link>
      <header>
        <h1>{drill.name}</h1>
        <p>{drill.objective}</p>
        {drill.live && (
          <p>
            <Link to={`/live/${drill.id}`} className={s.liveButton}>
              Coach me live
            </Link>{" "}
            <span className="muted">Camera + voice: set the phone up, step back, and get spoken cues.</span>
          </p>
        )}
        <div className={s.meta}>
          <Badge color={SKILL_COLORS[drill.skillLevel]}>{SKILL_LABELS[drill.skillLevel]}</Badge>
          <StageBadge stage={drill.stage} />
          {drill.styles.map((st) => (
            <Badge key={st}>{STYLE_LABELS[st]}</Badge>
          ))}
          {drill.topics.map((t) => (
            <Badge key={t} color="var(--text-muted)">
              {TOPIC_LABELS[t]}
            </Badge>
          ))}
          <Badge color="var(--accent-strong)" title="Written for this app">
            Origin: {drill.origin === "app-original" ? "app-original" : "external reference"}
          </Badge>
        </div>
      </header>

      <Notice tone="warning">
        <strong>Safety</strong>
        <ul className={s.limitations}>
          {drill.safety.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </Notice>

      <Section title="Setup">
        <p>{drill.setup}</p>
        <dl className={s.dl}>
          <dt>Equipment</dt>
          <dd>{drill.equipment.join(", ")}</dd>
          <dt>How much</dt>
          <dd>{dosage}</dd>
        </dl>
      </Section>

      <Section title="Steps">
        <List items={drill.steps} ordered />
      </Section>

      <Section title="Common mistakes">
        <List items={drill.commonMistakes} />
      </Section>

      <Section title="What to observe">
        <List items={drill.whatToObserve} />
        {(drill.relatedMeasurementIds.length > 0 || drill.relatedEvents.length > 0 || drill.relatedTechDiscMetrics.length > 0) && (
          <dl className={s.dl}>
            {drill.relatedMeasurementIds.length > 0 && (
              <>
                <dt>App measurements</dt>
                <dd>{drill.relatedMeasurementIds.map((m) => MEASUREMENT_CATALOG[m].label).join("; ")}</dd>
              </>
            )}
            {drill.relatedEvents.length > 0 && (
              <>
                <dt>Throw events</dt>
                <dd>{drill.relatedEvents.map((e) => THROW_EVENT_LABELS[e]).join(", ")}</dd>
              </>
            )}
            {drill.relatedTechDiscMetrics.length > 0 && (
              <>
                <dt>TechDisc metrics</dt>
                <dd>{drill.relatedTechDiscMetrics.map((m) => TECHDISC_LABELS[m]).join(", ")}</dd>
              </>
            )}
          </dl>
        )}
      </Section>

      {drill.live && <DrillLiveHistory drillId={drill.id} />}

      <Section title="Follow-up test">
        <p>{drill.followUpTest}</p>
      </Section>

      {resources.length > 0 && (
        <Section title="Related third-party resources">
          <ul>
            {resources.map((r) => (
              <li key={r.id}>
                <a href={r.url} target="_blank" rel="noopener noreferrer">
                  {r.title}
                  <span className={s.srOnly}> (opens in a new tab)</span>
                </a>{" "}
                <span className="muted">— {getCreator(r.creatorId)?.name}</span>
              </li>
            ))}
          </ul>
          <p className="muted" style={{ marginTop: "var(--space-2)", marginBottom: 0 }}>
            External resources by independent creators. This app is not affiliated with them. See <Link to="/resources">Resources</Link>.
          </p>
        </Section>
      )}

      <Notice>
        <strong>About the evidence:</strong> {drill.evidenceNote}
      </Notice>
    </article>
  );
}
