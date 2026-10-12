import { useMemo, useState } from "react";
import type { DetectedEvent } from "../../../core/events/types";
import type { ReviewMoment } from "../../../core/review/types";
import { Button } from "../../../ui/components";
import { FLAG_COLOR, FLAG_GLYPH, nearestChipIndex, phaseChips, EDIT_STATUS_TEXT } from "../lib/phases";
import { EditStatusText, MomentEditControls, type MomentEditing } from "./MomentEditControls";
import s from "./va.module.css";

/**
 * A row of throw-phase chips under the timeline, in the order they happened in this video (throw
 * order where a frame isn't known). Click → seek to that moment; the chip nearest the current frame
 * is highlighted. Each chip shows where its frame came from (Auto / Estimated / You marked / Not
 * marked) and, with `editing`, has an "Adjust" menu to set, reset or clear it. Falls back to
 * plant/release chips when there are no moments yet.
 */
export function PhaseStrip({
  moments,
  events,
  frame,
  onSeek,
  editing,
}: {
  moments: ReviewMoment[];
  events: DetectedEvent[];
  frame: number;
  onSeek: (frame: number) => void;
  editing?: MomentEditing;
}) {
  const chips = useMemo(() => phaseChips(moments, events), [moments, events]);
  const active = nearestChipIndex(chips, frame);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const open = chips.find((c) => c.key === openKey) ?? null;
  const panelId = "phase-adjust-panel";
  return (
    <nav aria-label="Throw phases" className={s.phaseNav}>
      <ol className={s.phaseStrip}>
        {chips.map((c, i) => {
          const isActive = i === active;
          const isOpen = c.key === openKey;
          return (
            <li key={c.key} className={s.phaseItem}>
              <button
                type="button"
                className={s.phaseChip}
                data-active={isActive}
                aria-current={isActive ? "step" : undefined}
                disabled={c.frame == null}
                onClick={() => c.frame != null && onSeek(c.frame)}
                aria-label={`${c.label}: ${c.note}, ${EDIT_STATUS_TEXT[c.status]}${c.frame != null ? ` — go to frame ${c.frame}` : ""}`}
              >
                <span className={s.phaseLabel}>{c.label}</span>
                <span className={s.phaseNote} style={c.flag ? { color: FLAG_COLOR[c.flag] } : undefined}>
                  {c.flag && (
                    <span className={s.flagGlyph} aria-hidden>
                      {FLAG_GLYPH[c.flag]}
                    </span>
                  )}
                  {c.note}
                </span>
                {!c.key.startsWith("event-") && <EditStatusText status={c.status} />}
              </button>
              {editing && (
                <button
                  type="button"
                  className={s.phaseAdjust}
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? panelId : undefined}
                  aria-label={`Adjust ${c.label}`}
                  onClick={() => setOpenKey(isOpen ? null : c.key)}
                >
                  Adjust {isOpen ? "▴" : "▾"}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {editing && open && (
        <div id={panelId} className={s.phaseAdjustPanel}>
          <p className={s.small} style={{ margin: 0 }}>
            <strong>{open.label}</strong> — {open.frame != null ? `frame ${open.frame}` : "no frame yet"} · <EditStatusText status={open.status} />
            <span className={s.hint}> Step the video to the right frame, then set it.</span>
          </p>
          <div className={s.row}>
            <MomentEditControls eventType={open.eventType} label={open.label} editing={editing} onDone={() => setOpenKey(null)} />
            <Button size="small" onClick={() => setOpenKey(null)}>
              Done
            </Button>
          </div>
        </div>
      )}
    </nav>
  );
}
