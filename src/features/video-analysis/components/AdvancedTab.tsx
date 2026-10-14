import type { DetectedEvent, ThrowEventType } from "../../../core/events/types";
import type { Measurement } from "../../../core/measurements/types";
import type { ThrowStyle } from "../../../core/pose/types";
import { Button, Card, QualityBadge } from "../../../ui/components";
import { formatValue, groupMeasurements } from "../lib/format";
import { EventsPanel } from "./EventsPanel";
import { IdealBand } from "./IdealBand";
import { PrecisionBadge } from "./MetadataPanel";
import { isHiddenValue } from "./MeasurementsTable";
import { TempoBar } from "./TempoBar";
import s from "./va.module.css";

/** Timing intervals between events as a table. */
export function IntervalsTable({ intervals, fps, onJump, style }: { intervals: Measurement[]; fps: number | null; onJump: (frame: number) => void; style?: ThrowStyle }) {
  if (intervals.length === 0) {
    return <p className={s.small}>No timing intervals yet — they need at least two marked events.</p>;
  }
  return (
    <div className={s.stack} style={{ gap: "var(--space-2)" }}>
      {fps != null && (
        <p className={s.hint}>
          Precision at {fps} fps: <PrecisionBadge fps={fps} />
        </p>
      )}
      <div className={s.tableWrap}>
        <table className={`${s.table} ${s.mTable}`}>
          <thead>
            <tr>
              <th scope="col">Interval</th>
              <th scope="col">Time</th>
              <th scope="col">Confidence</th>
              <th scope="col">
                <span className={s.srOnly}>Jump</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {intervals.map((m) => {
              const frame = m.frameRange?.[0];
              const hidden = isHiddenValue(m);
              return (
                <tr key={m.id}>
                  <th scope="row" style={{ fontWeight: 500, color: "var(--text)" }}>
                    {m.label}
                  </th>
                  <td>
                    <div className={s.valueCell}>
                      {hidden ? <span className={s.hint}>— {m.qualityReasons[0] ?? "not enough data"}</span> : <span className={s.mono}>{formatValue(m.value, m.unit, m.id)}</span>}
                      <IdealBand id={m.id} value={m.value} style={style} usable={!hidden} />
                    </div>
                  </td>
                  <td>
                    <QualityBadge quality={m.quality} reasons={m.qualityReasons} />
                  </td>
                  <td>
                    {frame != null && (
                      <Button size="small" onClick={() => onJump(frame)} aria-label={`Jump to frame ${frame} for ${m.label}`}>
                        Frame {frame}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Everything detailed: tempo bar, the full events list with manual marking, all timing intervals. */
export function AdvancedTab({
  events,
  measurements,
  fps,
  currentFrame,
  canEdit,
  canRevert,
  onSet,
  onClear,
  onReset,
  onJump,
  style,
}: {
  events: DetectedEvent[];
  measurements: Measurement[];
  fps: number | null;
  currentFrame: number;
  canEdit: boolean;
  canRevert: (t: ThrowEventType) => boolean;
  onSet: (t: ThrowEventType) => void;
  onClear: (t: ThrowEventType) => void;
  onReset: (t: ThrowEventType) => void;
  onJump: (frame: number) => void;
  /** Throwing style, to pick the right target for each interval. */
  style?: ThrowStyle;
}) {
  const intervals = groupMeasurements(measurements).timing;
  return (
    <div className={s.stack}>
      <Card>
        <h2>Throw tempo</h2>
        <TempoBar events={events} onJump={onJump} measurements={measurements} fps={fps} />
      </Card>
      <EventsPanel
        events={events}
        currentFrame={currentFrame}
        canEdit={canEdit}
        canRevert={canRevert}
        onSet={onSet}
        onClear={onClear}
        onReset={onReset}
        onJump={onJump}
      />
      <Card>
        <h2>Timing intervals</h2>
        <IntervalsTable intervals={intervals} fps={fps} onJump={onJump} style={style} />
      </Card>
      <p className={s.hint}>
        From 2D video these are angles, positions and times as they appear in the picture. Video can't measure forces, joint loading or exact 3D
        rotation.
      </p>
    </div>
  );
}
