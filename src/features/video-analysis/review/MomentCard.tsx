import type { Ref } from "react";
import { Link } from "react-router";
import { getDrill } from "../../../content/drills";
import { phaseExplanation } from "../../../core/review/build";
import { MOMENT_EVENT, MOMENT_FLAG_LABELS, THROW_PHASE_LABELS, type MomentFlag, type ReviewMoment } from "../../../core/review/types";
import { Badge, Button } from "../../../ui/components";
import { EditStatusText, MomentEditControls, type MomentEditing } from "../components/MomentEditControls";
import { TONE_SYMBOLS } from "../lib/overlay";
import { editStatus } from "../lib/phases";
import s from "./review.module.css";

const FLAG_COLORS: Record<MomentFlag, string> = {
  "worth-a-look": "var(--q-moderate)",
  "nothing-flagged": "var(--info)",
  unclear: "var(--q-insufficient)",
  "not-marked": "var(--q-insufficient)",
};

/** Flag chip: icon + text (never colour alone). Same symbols as the on-video markers. */
export function FlagChip({ flag }: { flag: MomentFlag }) {
  return (
    <Badge color={FLAG_COLORS[flag]}>
      <span className={s.chipIcon} aria-hidden>
        {TONE_SYMBOLS[flag]}
      </span>
      {MOMENT_FLAG_LABELS[flag]}
    </Badge>
  );
}

/** Recommended drills as links to their pages. */
export function DrillLinks({ ids, label = "Drills to try:" }: { ids: string[]; label?: string }) {
  const drills = ids.map((id) => ({ id, name: getDrill(id)?.name })).filter((d): d is { id: string; name: string } => !!d.name);
  if (drills.length === 0) return null;
  return (
    <div className={s.row}>
      <span className={s.strong}>{label}</span>
      <ul className={s.drills}>
        {drills.map((d) => (
          <li key={d.id}>
            <Link to={`/drills/${d.id}`}>{d.name}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The card shown while the review is paused on a moment. */
export function MomentCard({
  moment,
  index,
  total,
  cardRef,
  onPrevious,
  onReplay,
  onContinue,
  editing,
}: {
  moment: ReviewMoment;
  index: number;
  total: number;
  cardRef: Ref<HTMLDivElement>;
  onPrevious: () => void;
  onReplay: () => void;
  onContinue: () => void;
  /** Fix this moment's frame right from the card. */
  editing?: MomentEditing;
}) {
  const isLast = index >= total - 1;
  const headingId = `review-card-${moment.id}`;
  return (
    <div ref={cardRef} className={[s.momentCard, s[`tone-${moment.flag}`]].join(" ")} role="group" aria-labelledby={headingId}>
      <div className={s.cardHead}>
        <span className={s.counter}>
          Moment {index + 1} of {total}
        </span>
        <h3 id={headingId} className={s.cardTitle}>
          {moment.title}
        </h3>
        <FlagChip flag={moment.flag} />
        {moment.frame !== null && <span className={s.counter}>frame {moment.frame}</span>}
        <EditStatusText status={editStatus(moment.frame, moment.eventStatus)} />
      </div>
      <p className={s.muted}>{phaseExplanation(moment.phase)}</p>
      <p className={s.headline}>{moment.headline}</p>
      {moment.details.length > 0 && (
        <ul className={s.details}>
          {moment.details.map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ul>
      )}
      <DrillLinks ids={moment.drillIds} />
      {editing && (
        <div className={s.editBox}>
          <span className={s.muted}>Wrong frame? Step the video to the right one, then:</span>
          <MomentEditControls eventType={MOMENT_EVENT[moment.phase]} label={THROW_PHASE_LABELS[moment.phase]} editing={editing} />
        </div>
      )}
      <div className={s.row}>
        <Button onClick={onPrevious} disabled={index === 0}>
          ◀ Previous moment
        </Button>
        <Button onClick={onReplay}>Replay this part</Button>
        <Button data-review-continue="" variant="primary" onClick={onContinue}>
          {isLast ? "Finish ▶" : "Continue ▶"}
        </Button>
      </div>
    </div>
  );
}
