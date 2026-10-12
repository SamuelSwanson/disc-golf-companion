// CONTRACT (owned by the guided-review agent): existing props must stay as-is; new ones are optional.
import { useMemo, useState } from "react";
import type { ThrowEventType, DetectedEvent } from "../../../core/events/types";
import type { ReviewMoment } from "../../../core/review/types";
import { Card, Notice } from "../../../ui/components";
import type { MomentEditing } from "../components/MomentEditControls";
import type { PlaybackController } from "../hooks/usePlayback";
import { PlayReview } from "./PlayReview";
import { QuickCheck } from "./QuickCheck";
import { nextOverride, QUICK_CHECK_EVENTS, quickCheckStep, type QuickCheckSkips, type QuickCheckStep } from "./reviewLogic";
import s from "./review.module.css";

export interface ReviewPanelProps {
  moments: ReviewMoment[];
  events: DetectedEvent[];
  controller: PlaybackController;
  fps: number | null;
  /** Mark (or confirm) an event at a frame → becomes a manual event. */
  onSetEventFrame: (type: ThrowEventType, frame: number) => void;
  /** Clear an event (moment cards show "Clear" when given). */
  onClearEvent?: (type: ThrowEventType) => void;
  /** Go back to the automatic result (moment cards show "Reset to automatic" when given and `canResetEvent` allows). */
  onResetEvent?: (type: ThrowEventType) => void;
  /** Whether an automatic/estimated value exists to go back to. */
  canResetEvent?: (type: ThrowEventType) => boolean;
}

/**
 * Guided review: check plant / mark release, then "Play review" that pauses at each moment.
 * "Re-check plant & release" is always available, the quick check can step back, and every
 * moment card can fix its own frame.
 */
export function ReviewPanel({ moments, events, controller, fps, onSetEventFrame, onClearEvent, onResetEvent, canResetEvent }: ReviewPanelProps) {
  const [skips, setSkips] = useState<QuickCheckSkips>({ plant: false, release: false });
  const [override, setOverride] = useState<QuickCheckStep | null>(null);
  const [userActed, setUserActed] = useState(false);
  const step = quickCheckStep(events, skips, override);
  const currentFrame = controller.frame;
  const editing = useMemo<MomentEditing>(
    () => ({
      currentFrame,
      canEdit: fps !== null,
      events,
      onSet: onSetEventFrame,
      onClear: onClearEvent,
      onReset: onResetEvent,
      canReset: canResetEvent,
    }),
    [currentFrame, fps, events, onSetEventFrame, onClearEvent, onResetEvent, canResetEvent],
  );

  if (fps === null) {
    return (
      <Card>
        <Notice>Confirm the video&apos;s frame rate first — the guided review needs it to find the right frames.</Notice>
      </Card>
    );
  }

  const advance = (from: "plant" | "release", skipped: boolean) => {
    setUserActed(true);
    if (override) setOverride(nextOverride(from));
    else if (skipped) setSkips((prev) => ({ ...prev, [from]: true }));
  };

  const recheck = () => {
    setUserActed(true);
    setOverride("plant");
  };

  return (
    <Card className={s.panel}>
      <div className={s.head} style={{ justifyContent: "flex-end" }}>
        <button type="button" className={s.linkButton} onClick={recheck}>
          Re-check plant &amp; release
        </button>
      </div>
      {step !== "done" ? (
        <QuickCheck
          key={step}
          step={step}
          events={events}
          controller={controller}
          focusOnMount={userActed}
          onUseFrame={(frame) => {
            onSetEventFrame(QUICK_CHECK_EVENTS[step], frame);
            advance(step, false);
          }}
          onSkip={() => advance(step, true)}
          onBack={
            step === "release"
              ? () => {
                  setUserActed(true);
                  setOverride("plant");
                }
              : undefined
          }
        />
      ) : (
        <PlayReview moments={moments} controller={controller} fps={fps} editing={editing} />
      )}
    </Card>
  );
}
