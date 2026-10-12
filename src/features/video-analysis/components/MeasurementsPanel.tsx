import type { Measurement } from "../../../core/measurements/types";
import { Badge, Button, Card, QualityBadge } from "../../../ui/components";
import { formatValue, GROUP_TEXT, groupMeasurements, KIND_TEXT, type MeasurementGroup } from "../lib/format";
import { PrecisionBadge } from "./MetadataPanel";
import s from "./va.module.css";

export function MeasurementValue({ m }: { m: Measurement }) {
  if (m.quality === "insufficient" || m.value == null) {
    return <span className={s.small}>Not shown — {m.qualityReasons[0] ?? "not enough reliable data for a number"}.</span>;
  }
  return <span className={s.value}>{formatValue(m.value, m.unit, m.id)}</span>;
}

function MeasurementItem({ m, onJump }: { m: Measurement; onJump: (frame: number) => void }) {
  const frame = m.frameRange?.[0];
  return (
    <li className={s.item}>
      <div className={s.itemHead}>
        <span className={s.itemTitle}>{m.label}</span>
        <span className={s.row}>
          <Badge color="var(--text-muted)">{KIND_TEXT[m.kind]}</Badge>
          <QualityBadge quality={m.quality} reasons={m.qualityReasons} />
        </span>
      </div>
      <div style={{ marginTop: "var(--space-1)" }}>
        <MeasurementValue m={m} />
      </div>
      <div className={s.row}>
        {m.qualityReasons.length > 0 && (
          <details className={s.details}>
            <summary>Why this rating</summary>
            <ul>
              {m.qualityReasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <p className={s.hint}>Method: {m.methodId}</p>
          </details>
        )}
        {frame != null && (
          <Button size="small" onClick={() => onJump(frame)} aria-label={`Jump to frame ${frame} for ${m.label}`}>
            Jump to frame {frame}
            {m.frameRange && m.frameRange[1] !== m.frameRange[0] ? `–${m.frameRange[1]}` : ""}
          </Button>
        )}
      </div>
    </li>
  );
}

const ORDER: MeasurementGroup[] = ["posture", "timing", "quality"];

/** Measurements grouped by posture / timing / data quality, each with its quality and kind. */
export function MeasurementsPanel({ measurements, fps, onJump }: { measurements: Measurement[]; fps: number | null; onJump: (frame: number) => void }) {
  const groups = groupMeasurements(measurements);
  return (
    <Card>
      <div className={s.panelTitle}>
        <h2>Measurements</h2>
      </div>
      <p className={s.hint}>
        From 2D video these are angles and positions as they appear in the picture. Video can't measure forces, joint loading or exact 3D rotation.
      </p>
      {measurements.length === 0 && (
        <p className={s.small}>
          No measurements yet. Run the movement analysis and mark plant-foot contact and release — most measurements are taken at those moments.
        </p>
      )}
      {ORDER.map((g) =>
        groups[g].length === 0 ? null : (
          <section key={g} aria-label={GROUP_TEXT[g]}>
            <h3 className={s.groupTitle}>
              {GROUP_TEXT[g]} {g === "timing" && fps != null && <PrecisionBadge fps={fps} />}
            </h3>
            <ul className={s.list}>
              {groups[g].map((m) => (
                <MeasurementItem key={m.id} m={m} onJump={onJump} />
              ))}
            </ul>
          </section>
        ),
      )}
    </Card>
  );
}
