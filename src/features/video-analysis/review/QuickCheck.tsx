import { useEffect, useRef } from "react";
import type { DetectedEvent } from "../../../core/events/types";
import { Button } from "../../../ui/components";
import type { PlaybackController } from "../hooks/usePlayback";
import { guessFor, QUICK_CHECK_EVENTS } from "./reviewLogic";
import s from "./review.module.css";

const CONFIDENCE_WORDS = { high: "high confidence", moderate: "medium confidence", low: "low confidence" } as const;

/**
 * One quick-check step: confirm (or correct) the plant, or mark the release. The panel decides
 * which step is shown; this component only renders it and reports what the user chose.
 */
export function QuickCheck({
  step,
  events,
  controller,
  focusOnMount,
  onUseFrame,
  onSkip,
  onBack,
}: {
  step: "plant" | "release";
  events: DetectedEvent[];
  controller: PlaybackController;
  /** Move focus to the step heading (only after a user action, never on page load). */
  focusOnMount: boolean;
  onUseFrame: (frame: number) => void;
  onSkip: () => void;
  /** Go back to the previous step (shown on step 2). */
  onBack?: () => void;
}) {
  const type = QUICK_CHECK_EVENTS[step];
  const guess = guessFor(events, type);
  const current = events.find((e) => e.type === type && e.status === "manual" && e.frame !== null) ?? null;
  const plant = events.find((e) => e.type === "plant-foot-contact" && e.frame !== null && e.status !== "not-detected") ?? null;
  const anchor = guess?.frame ?? current?.frame ?? (step === "release" ? plant?.frame ?? null : null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { seek, pause, step: stepBy, frame } = controller;

  // Entering a step: jump to the app's guess (or the marked frame / the plant, for release).
  // Only on entering the step (or when the guess itself changes), never on every render.
  const anchoredRef = useRef<string | null>(null);
  useEffect(() => {
    const key = `${step}:${anchor}`;
    if (anchor === null || anchoredRef.current === key) return;
    anchoredRef.current = key;
    pause();
    seek(anchor);
  }, [step, anchor, pause, seek]);

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [step, focusOnMount]);

  const stepNo = step === "plant" ? 1 : 2;
  const atGuess = guess !== null && frame === guess.frame;

  return (
    <div className={s.panel}>
      <div className={s.head}>
        <h3 ref={headingRef} tabIndex={-1} className={s.stepHeading}>
          {step === "plant" ? "Check the plant" : "Mark release"}
        </h3>
        <span className={s.progress}>Quick check · Step {stepNo} of 2</span>
      </div>

      {step === "plant" ? (
        guess ? (
          <p className={s.lead}>
            We think your plant foot landed here (frame {guess.frame}, {CONFIDENCE_WORDS[guess.confidence]}). Does it look right?
          </p>
        ) : current ? (
          <p className={s.lead}>Your plant is marked at frame {current.frame}. Adjust it if needed.</p>
        ) : (
          <p className={s.lead}>Step to the frame where your front foot lands and press Use this frame.</p>
        )
      ) : (
        <>
          <p className={s.lead}>Step frame by frame to the first frame the disc has clearly left your hand, then press Use this frame.</p>
          {guess && (
            <p className={s.muted}>
              Our guess: frame {guess.frame} ({CONFIDENCE_WORDS[guess.confidence]}).
            </p>
          )}
          {!guess && current && <p className={s.muted}>Currently marked at frame {current.frame}.</p>}
        </>
      )}

      <p className={s.muted} aria-live="polite">
        You&apos;re on frame {frame}.
        {guess && !atGuess && " That's not our guess — press Use this frame if this one is right."}
      </p>

      <div className={s.row}>
        {guess && atGuess && (
          <Button variant="primary" onClick={() => onUseFrame(guess.frame as number)}>
            Looks right
          </Button>
        )}
        <Button onClick={() => stepBy(-1)} aria-label="Nudge back 1 frame">
          ◀ 1 frame
        </Button>
        <Button onClick={() => stepBy(1)} aria-label="Nudge forward 1 frame">
          1 frame ▶
        </Button>
        <Button variant={guess && atGuess ? "default" : "primary"} onClick={() => onUseFrame(frame)}>
          Use this frame
        </Button>
        {guess && !atGuess && <Button onClick={() => seek(guess.frame as number)}>Back to our guess</Button>}
        <Button onClick={onSkip}>Skip</Button>
        {onBack && <Button onClick={onBack}>◀ Back to plant</Button>}
      </div>
      <p className={s.muted}>
        Not sure? You can fix any moment later — plant, full reach-back, power pocket, release or follow-through — with “Adjust” on the
        phase strip under the video.
      </p>
    </div>
  );
}
