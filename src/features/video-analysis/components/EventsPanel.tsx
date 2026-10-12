import { THROW_EVENT_LABELS, type DetectedEvent, type ThrowEventType } from "../../../core/events/types";
import { Badge, Button, Card } from "../../../ui/components";
import { EVENT_GUIDANCE, PROMINENT_EVENTS, STATUS_COLOR, STATUS_GLYPH, STATUS_TEXT } from "../lib/events";
import { formatMs } from "../lib/frameMath";
import s from "./va.module.css";

export function EventStatusBadge({ status }: { status: DetectedEvent["status"] }) {
  return (
    <Badge color={STATUS_COLOR[status]}>
      <span aria-hidden>{STATUS_GLYPH[status]}</span> {STATUS_TEXT[status]}
    </Badge>
  );
}

function EventRow({
  event: e,
  prominent,
  currentFrame,
  canEdit,
  canRevert,
  onSet,
  onClear,
  onReset,
  onJump,
}: {
  event: DetectedEvent;
  prominent: boolean;
  currentFrame: number;
  canEdit: boolean;
  canRevert: boolean;
  onSet: (t: ThrowEventType) => void;
  onClear: (t: ThrowEventType) => void;
  onReset: (t: ThrowEventType) => void;
  onJump: (frame: number) => void;
}) {
  const label = THROW_EVENT_LABELS[e.type];
  const hasValue = e.frame != null && e.status !== "not-detected";
  const guidance = EVENT_GUIDANCE[e.type];
  return (
    <li className={[s.item, prominent && s.prominent].filter(Boolean).join(" ")}>
      <div className={s.itemHead}>
        <span className={s.itemTitle}>{label}</span>
        <EventStatusBadge status={e.status} />
      </div>
      {hasValue ? (
        <div className={s.itemMeta}>
          <span className={s.mono}>Frame {e.frame}</span>
          <span className={s.mono}>{formatMs(e.timeMs)}</span>
          <span className={s.mono}>±{Math.round(e.uncertaintyMs)} ms</span>
          <span>Confidence: {e.confidence}</span>
        </div>
      ) : null}
      {e.note && <p className={s.hint}>{e.note}</p>}
      {prominent && guidance && <p className={s.guidance}>{guidance}</p>}
      <div className={s.itemActions}>
        <Button size="small" variant={prominent ? "primary" : "default"} disabled={!canEdit} onClick={() => onSet(e.type)}>
          Set to current frame ({currentFrame})
        </Button>
        <Button size="small" disabled={!hasValue} onClick={() => hasValue && onJump(e.frame!)} aria-label={`Jump to ${label}`}>
          Jump
        </Button>
        <Button size="small" disabled={!canEdit || (!hasValue && e.status === "not-detected")} onClick={() => onClear(e.type)} aria-label={`Clear ${label}`}>
          Clear
        </Button>
        {canRevert && (
          <Button size="small" onClick={() => onReset(e.type)} aria-label={`Revert ${label} to the automatic result`}>
            Use automatic
          </Button>
        )}
      </div>
    </li>
  );
}

/** Every throw event with status, timing, uncertainty and manual-override actions. */
export function EventsPanel({
  events,
  currentFrame,
  canEdit,
  canRevert,
  onSet,
  onClear,
  onReset,
  onJump,
}: {
  events: DetectedEvent[];
  currentFrame: number;
  canEdit: boolean;
  canRevert: (t: ThrowEventType) => boolean;
  onSet: (t: ThrowEventType) => void;
  onClear: (t: ThrowEventType) => void;
  onReset: (t: ThrowEventType) => void;
  onJump: (frame: number) => void;
}) {
  const key = events.filter((e) => PROMINENT_EVENTS.includes(e.type));
  const rest = events.filter((e) => !PROMINENT_EVENTS.includes(e.type));
  const row = (e: DetectedEvent, prominent: boolean) => (
    <EventRow
      key={e.type}
      event={e}
      prominent={prominent}
      currentFrame={currentFrame}
      canEdit={canEdit}
      canRevert={canRevert(e.type)}
      onSet={onSet}
      onClear={onClear}
      onReset={onReset}
      onJump={onJump}
    />
  );
  return (
    <Card>
      <div className={s.panelTitle}>
        <h2>Events</h2>
        <span className={s.hint}>Step to the right frame, then “Set to current frame”.</span>
      </div>
      <h3 className={s.groupTitle}>Key events — mark these first</h3>
      <ul className={s.list}>{key.map((e) => row(e, true))}</ul>
      <details className={s.details} style={{ marginTop: "var(--space-3)" }}>
        <summary>Other events ({rest.filter((e) => e.status !== "not-detected").length} of {rest.length} set)</summary>
        <ul className={s.list} style={{ marginTop: "var(--space-2)" }}>
          {rest.map((e) => row(e, false))}
        </ul>
      </details>
    </Card>
  );
}
