import { THROW_EVENT_LABELS, type DetectedEvent, type ThrowEventType } from "../../../core/events/types";
import { Button } from "../../../ui/components";
import { EDIT_STATUS_TEXT, type EditStatus } from "../lib/phases";
import s from "./va.module.css";

/**
 * Everything a moment's controls need to fix its frame. Built once by the workspace and passed
 * to the phase strip, the review card and the Moments tab, so every place edits the same way
 * (through the reducer's setEventFrame / clearEvent / resetEvent).
 */
export interface MomentEditing {
  /** The frame the video is on ("Set to current frame"). */
  currentFrame: number;
  canEdit: boolean;
  events: readonly DetectedEvent[];
  onSet: (type: ThrowEventType, frame: number) => void;
  onClear?: (type: ThrowEventType) => void;
  onReset?: (type: ThrowEventType) => void;
  /** An automatic/estimated value exists and the current one is the user's (marked or cleared). */
  canReset?: (type: ThrowEventType) => boolean;
}

/** "Auto / Estimated / You marked / Not marked", as text (never colour alone). */
export function EditStatusText({ status }: { status: EditStatus }) {
  return (
    <span className={s.editStatus} data-status={status}>
      {EDIT_STATUS_TEXT[status]}
    </span>
  );
}

/** Set to current frame / Reset to automatic / Clear, for the event behind one moment. */
export function MomentEditControls({
  eventType,
  label,
  editing,
  onDone,
}: {
  eventType: ThrowEventType;
  /** Moment name for accessible labels, e.g. "Full reach-back". */
  label: string;
  editing: MomentEditing;
  /** Called after any action (e.g. to close a menu). */
  onDone?: () => void;
}) {
  const { currentFrame, canEdit, events, onSet, onClear, onReset, canReset } = editing;
  const ev = events.find((e) => e.type === eventType);
  const hasValue = !!ev && ev.frame != null && ev.status !== "not-detected";
  const showReset = !!onReset && !!canReset?.(eventType);
  const eventLabel = THROW_EVENT_LABELS[eventType];
  const act = (fn: () => void) => () => {
    fn();
    onDone?.();
  };
  return (
    <div className={s.itemActions} role="group" aria-label={`Adjust ${label}`}>
      <Button
        size="small"
        disabled={!canEdit}
        onClick={act(() => onSet(eventType, currentFrame))}
        aria-label={`Set ${label} to the current frame (${currentFrame})`}
      >
        Set to current frame ({currentFrame})
      </Button>
      {showReset && (
        <Button size="small" onClick={act(() => onReset!(eventType))} aria-label={`Reset ${label} to automatic`}>
          Reset to automatic
        </Button>
      )}
      {onClear && (
        <Button size="small" disabled={!canEdit || !hasValue} onClick={act(() => onClear(eventType))} aria-label={`Clear ${label}`}>
          Clear
        </Button>
      )}
      {eventLabel !== label && <span className={s.hint}>Edits “{eventLabel}”.</span>}
    </div>
  );
}
