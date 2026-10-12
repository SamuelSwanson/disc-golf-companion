import { Link } from "react-router";
import type { CoachingResult, Observation, Recommendation } from "../../../core/coaching/types";
import { getDrill } from "../../../content/drills";
import { Accordion, AccordionItem } from "../../../ui/Accordion";
import { Button, InterpretationBadge } from "../../../ui/components";
import { firstSentence } from "../lib/format";
import s from "./va.module.css";

/** Linked card for one recommended drill. */
export function DrillCard({ drillId, why }: { drillId: string; why?: string }) {
  const drill = getDrill(drillId);
  return (
    <Link to={`/drills/${encodeURIComponent(drillId)}`} className={s.drillCard}>
      <span className={s.drillName}>{drill?.name ?? drillId}</span>
      {drill?.objective && <span className={s.small}>{drill.objective}</span>}
      {why && <span className={s.hint}>Why: {why}</span>}
    </Link>
  );
}

function PriorityCard({
  rank,
  observation: o,
  recs,
  onJumpToFrame,
}: {
  rank: number;
  observation: Observation;
  recs: Recommendation[];
  onJumpToFrame: (frame: number) => void;
}) {
  const evidenceFrame = o.evidence.find((e) => e.frame != null)?.frame ?? null;
  return (
    <li className={s.priority}>
      <div className={s.itemHead}>
        <h3 className={s.priorityTitle}>
          <span className={s.rank} aria-hidden>
            {rank}
          </span>
          {o.title}
        </h3>
        <InterpretationBadge confidence={o.confidence} />
      </div>
      <p className={s.small} style={{ margin: 0 }}>
        {firstSentence(o.explanation)}
      </p>
      {recs.length > 0 && (
        <div className={s.drillCards} aria-label="Recommended drills">
          {recs.map((r) => (
            <DrillCard key={r.drillId} drillId={r.drillId} why={r.why} />
          ))}
        </div>
      )}
      <div className={s.row}>
        {evidenceFrame != null && (
          <Button size="small" variant="primary" onClick={() => onJumpToFrame(evidenceFrame)} aria-label={`Show me: ${o.title} (frame ${evidenceFrame})`}>
            Show me
          </Button>
        )}
      </div>
      {(o.evidence.length > 0 || o.explanation !== firstSentence(o.explanation) || recs.some((r) => r.followUpCheck)) && (
        <AccordionItem title={<span className={s.small}>Why the app says this</span>}>
          <div className={s.stack} style={{ gap: "var(--space-2)" }}>
            {o.explanation !== firstSentence(o.explanation) && (
              <p className={s.small} style={{ margin: 0 }}>
                {o.explanation}
              </p>
            )}
            {o.evidence.length > 0 && (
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
            )}
            {recs
              .filter((r) => r.followUpCheck)
              .map((r) => (
                <p key={r.drillId} className={s.hint}>
                  Check next time: {r.followUpCheck}
                </p>
              ))}
          </div>
        </AccordionItem>
      )}
    </li>
  );
}

/** "Couldn't assess" — inline when short, collapsed when longer than two lines. */
function Limitations({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  const list = (
    <ul className={s.limitList}>
      {items.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  );
  if (items.length <= 2) {
    return (
      <section aria-label="Couldn't assess">
        <h3 className={s.groupTitle}>Couldn't assess</h3>
        {list}
      </section>
    );
  }
  return (
    <Accordion>
      <AccordionItem title={<strong>Couldn't assess ({items.length})</strong>}>{list}</AccordionItem>
    </Accordion>
  );
}

/**
 * Default tab: the coaching engine's top priorities first (title, confidence, one line, drills,
 * "Show me"), then what couldn't be assessed. Shows exactly what the engine returned.
 */
export function SummaryTab({
  coaching,
  onJumpToFrame,
  onOpenMarking,
}: {
  coaching: CoachingResult | null;
  onJumpToFrame: (frame: number) => void;
  /** Opens the event-marking view (Advanced tab). */
  onOpenMarking?: () => void;
}) {
  const observations = coaching?.observations ?? [];
  const recommendations = coaching?.recommendations ?? [];
  const limitations = coaching?.limitations ?? [];
  return (
    <div className={s.stack}>
      {observations.length === 0 ? (
        <div className={s.emptyState}>
          <h3 style={{ margin: 0 }}>No priorities yet</h3>
          <p className={s.small} style={{ margin: 0 }}>
            Mark <strong>plant-foot contact</strong> (the first frame the front foot is planted) and <strong>release</strong> (the first frame
            the disc has left the hand). Running the movement analysis adds posture measurements. The app only comments on what your data
            supports.
          </p>
          {onOpenMarking && (
            <div className={s.row}>
              <Button size="small" onClick={onOpenMarking}>
                Go to event marking
              </Button>
            </div>
          )}
        </div>
      ) : (
        <>
          <h3 className={s.groupTitle} style={{ marginTop: 0 }}>
            Top {observations.length === 1 ? "priority" : "priorities"}
          </h3>
          <ol className={s.priorityList}>
            {observations.map((o, i) => (
              <PriorityCard
                key={o.id}
                rank={i + 1}
                observation={o}
                recs={recommendations.filter((r) => r.observationId === o.id)}
                onJumpToFrame={onJumpToFrame}
              />
            ))}
          </ol>
        </>
      )}
      <Limitations items={limitations} />
      <p className={s.hint}>Not medical advice. Stop any drill that causes pain.</p>
    </div>
  );
}
