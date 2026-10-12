import { useId, useState } from "react";
import type { Measurement } from "../../../core/measurements/types";
import { Button, QualityBadge } from "../../../ui/components";
import { formatValue, GROUP_TEXT, groupMeasurements, KIND_TEXT, type MeasurementGroup } from "../lib/format";
import s from "./va.module.css";

/** True when a value must not be shown as a number (ARCHITECTURE Q5). */
export function isHiddenValue(m: Measurement): boolean {
  return m.quality === "insufficient" || m.value == null || !Number.isFinite(m.value);
}

/** Groups shown in the table. Timing intervals live in the Advanced tab instead. */
const TABLE_GROUPS: MeasurementGroup[] = ["posture", "quality"];

function Row({ m, open, onToggle, onJump, rowId }: { m: Measurement; open: boolean; onToggle: () => void; onJump: (f: number) => void; rowId: string }) {
  const hidden = isHiddenValue(m);
  const frame = m.frameRange?.[0];
  return (
    <>
      <tr data-open={open}>
        <th scope="row" className={s.mCell}>
          <button type="button" className={s.rowToggle} aria-expanded={open} aria-controls={rowId} onClick={onToggle}>
            <span className={s.chev} aria-hidden>
              ▸
            </span>
            {m.label}
          </button>
        </th>
        <td className={s.mono}>
          {hidden ? (
            <span className={s.hint}>
              <span aria-hidden>—</span>
              <span className={s.srOnly}>Not shown</span>
            </span>
          ) : (
            formatValue(m.value, m.unit, m.id)
          )}
        </td>
        <td>
          <QualityBadge quality={m.quality} reasons={m.qualityReasons} />
        </td>
      </tr>
      {open && (
        <tr id={rowId} className={s.detailRow}>
          <td colSpan={3}>
            <div className={s.stack} style={{ gap: "var(--space-2)" }}>
              {hidden && (
                <p className={s.small} style={{ margin: 0 }}>
                  Not shown — {m.qualityReasons[0] ?? "not enough reliable data for a number"}.
                </p>
              )}
              <p className={s.small} style={{ margin: 0 }}>
                <strong>{KIND_TEXT[m.kind]}</strong>
                {m.kind === "estimate" ? " — an approximation from the 2D picture, not a direct measurement." : m.kind === "measured-2d" ? " — as it appears in the picture." : ""}
              </p>
              {m.qualityReasons.length > 0 && (
                <ul className={s.limitList}>
                  {m.qualityReasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              )}
              <div className={s.row}>
                {frame != null && (
                  <Button size="small" onClick={() => onJump(frame)} aria-label={`Jump to frame ${frame} for ${m.label}`}>
                    Jump to frame {frame}
                    {m.frameRange && m.frameRange[1] !== m.frameRange[0] ? `–${m.frameRange[1]}` : ""}
                  </Button>
                )}
                <span className={s.hint}>Method: {m.methodId}</span>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * Posture and data-quality measurements as a compact table (Measurement | Value | Confidence).
 * Rows expand to show the kind, quality reasons and a jump button. Values with insufficient
 * quality show "—". Timing intervals are deliberately excluded (see the Advanced tab).
 */
export function MeasurementsTable({ measurements, onJump }: { measurements: Measurement[]; onJump: (frame: number) => void }) {
  const id = useId();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const groups = groupMeasurements(measurements);
  const shown = TABLE_GROUPS.flatMap((g) => groups[g]);
  const toggle = (mid: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(mid)) next.delete(mid);
      else next.add(mid);
      return next;
    });

  if (shown.length === 0) {
    return (
      <div className={s.emptyState}>
        <p className={s.small} style={{ margin: 0 }}>
          No measurements yet. Run the movement analysis and mark plant-foot contact and release — most measurements are taken at those
          moments.
        </p>
      </div>
    );
  }
  return (
    <div className={s.stack} style={{ gap: "var(--space-2)" }}>
      <div className={s.tableWrap}>
        <table className={`${s.table} ${s.mTable}`}>
          <thead>
            <tr>
              <th scope="col">Measurement</th>
              <th scope="col">Value</th>
              <th scope="col">Confidence</th>
            </tr>
          </thead>
          {TABLE_GROUPS.map((g) =>
            groups[g].length === 0 ? null : (
              <tbody key={g}>
                <tr className={s.groupRow}>
                  <th scope="colgroup" colSpan={3}>
                    {GROUP_TEXT[g]}
                  </th>
                </tr>
                {groups[g].map((m) => (
                  <Row key={m.id} m={m} open={open.has(m.id)} onToggle={() => toggle(m.id)} onJump={onJump} rowId={`${id}-${m.id}`} />
                ))}
              </tbody>
            ),
          )}
        </table>
      </div>
      <p className={s.hint}>Tap a row for details. Angles and positions are as they appear in the 2D picture.</p>
    </div>
  );
}
