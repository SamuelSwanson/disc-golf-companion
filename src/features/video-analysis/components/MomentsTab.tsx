import { MOMENT_EVENT, THROW_PHASES, THROW_PHASE_LABELS, MOMENT_FLAG_LABELS, type MomentFlag, type ReviewMoment } from "../../../core/review/types";
import { Accordion, AccordionItem } from "../../../ui/Accordion";
import { Badge, Button } from "../../../ui/components";
import { editStatus, FLAG_COLOR, FLAG_GLYPH, sortByKnownFrame } from "../lib/phases";
import { EditStatusText, MomentEditControls, type MomentEditing } from "./MomentEditControls";
import { DrillCard } from "./SummaryTab";
import s from "./va.module.css";

/** Flag as icon + text (never colour alone). */
export function MomentFlagBadge({ flag }: { flag: MomentFlag }) {
  return (
    <Badge color={FLAG_COLOR[flag]}>
      <span aria-hidden>{FLAG_GLYPH[flag]}</span> {MOMENT_FLAG_LABELS[flag]}
    </Badge>
  );
}

/**
 * The five throw moments as an accordion (in the order they happened, throw order where unknown):
 * phase, flag, frame status and headline; expand for details, drills, jump and — with `editing` —
 * Set to current frame / Reset to automatic / Clear.
 */
export function MomentsTab({
  moments,
  onJumpToFrame,
  editing,
}: {
  moments: ReviewMoment[];
  onJumpToFrame: (frame: number) => void;
  editing?: MomentEditing;
}) {
  if (moments.length === 0) {
    return (
      <div className={s.emptyState}>
        <p className={s.small} style={{ margin: 0 }}>
          The key moments of the throw ({THROW_PHASES.map((p) => THROW_PHASE_LABELS[p].toLowerCase()).join(", ")}) appear here once plant-foot
          contact and release are marked. You can fix any moment later from the phase strip under the video (choose “Adjust”) or here.
        </p>
      </div>
    );
  }
  const ordered = sortByKnownFrame([...moments].sort((a, b) => THROW_PHASES.indexOf(a.phase) - THROW_PHASES.indexOf(b.phase)));
  return (
    <Accordion label="Throw moments">
      {ordered.map((m) => (
        <AccordionItem
          key={m.id}
          title={
            <>
              <strong>{THROW_PHASE_LABELS[m.phase]}</strong>
              <MomentFlagBadge flag={m.flag} />
              <EditStatusText status={editStatus(m.frame, m.eventStatus)} />
              <span className={s.small} style={{ flexBasis: "100%" }}>
                {m.headline}
              </span>
            </>
          }
        >
          <div className={s.stack} style={{ gap: "var(--space-2)" }}>
            {m.details.length > 0 && (
              <ul className={s.limitList}>
                {m.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
            {m.drillIds.length > 0 && (
              <div className={s.drillCards} aria-label="Related drills">
                {m.drillIds.map((id) => (
                  <DrillCard key={id} drillId={id} />
                ))}
              </div>
            )}
            <div className={s.row}>
              <Button size="small" disabled={m.frame == null} onClick={() => m.frame != null && onJumpToFrame(m.frame)}>
                {m.frame != null ? `Jump to frame ${m.frame}` : "Not located yet"}
              </Button>
            </div>
            {editing && <MomentEditControls eventType={MOMENT_EVENT[m.phase]} label={THROW_PHASE_LABELS[m.phase]} editing={editing} />}
          </div>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
