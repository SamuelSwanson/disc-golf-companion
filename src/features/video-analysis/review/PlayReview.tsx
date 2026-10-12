import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MOMENT_FLAG_LABELS, THROW_PHASE_LABELS, type ReviewMoment } from "../../../core/review/types";
import { Button, Notice } from "../../../ui/components";
import type { PlaybackController } from "../hooks/usePlayback";
import type { MomentEditing } from "../components/MomentEditControls";
import { DrillLinks, FlagChip, MomentCard } from "./MomentCard";
import {
  continueAction,
  replayStartFrame,
  reviewStartFrame,
  reviewStops,
  reviewTick,
  stopsPassed,
  SKIP_REASON_FALLBACK,
  summarizeReview,
} from "./reviewLogic";
import { useNarration } from "./useNarration";
import s from "./review.module.css";

export const REVIEW_RATES = [0.1, 0.25, 0.5] as const;
export const DEFAULT_REVIEW_RATE = 0.25;

type Mode =
  | { kind: "idle" }
  | { kind: "playing"; lastIndex: number }
  /** Showing a moment card. Tracked by moment id so editing a frame (which can re-order or remove stops) keeps the same moment. */
  | { kind: "card"; id: string }
  | { kind: "interrupted"; lastIndex: number }
  | { kind: "summary" };

/** "Play review" (re-checking plant & release lives in ReviewPanel, always visible): slow playback that pauses at each moment and explains it. */
export function PlayReview({
  moments,
  controller,
  fps,
  editing,
}: {
  moments: ReviewMoment[];
  controller: PlaybackController;
  fps: number;
  /** Lets each moment card fix its frame (Set / Reset / Clear). */
  editing?: MomentEditing;
}) {
  const stops = useMemo(() => reviewStops(moments), [moments]);
  const skipped = useMemo(() => moments.filter((m) => m.frame === null), [moments]);
  const [mode, setMode] = useState<Mode>({ kind: "idle" });
  const [rate, setRate] = useState<number>(DEFAULT_REVIEW_RATE);
  const startedRef = useRef(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const { speak, cancel, supported: canSpeak, enabled: readAloud, setEnabled: setReadAloud } = useNarration();
  const { frame, playing, frameCount, pause, seek, play, setRate: setPlayerRate } = controller;

  const showStop = useCallback(
    (index: number) => {
      const stop = stops[index];
      if (!stop) return;
      pause();
      seek(stop.frame);
      setMode({ kind: "card", id: stop.moment.id });
      speak(stop.moment.narration);
    },
    [pause, seek, speak, stops],
  );

  const playFrom = useCallback(
    (lastIndex: number, fromFrame: number | null) => {
      cancel();
      startedRef.current = false;
      if (fromFrame !== null) seek(fromFrame);
      setPlayerRate(rate);
      setMode({ kind: "playing", lastIndex });
      play();
    },
    [cancel, play, rate, seek, setPlayerRate],
  );

  const finish = useCallback(() => {
    cancel();
    pause();
    setMode({ kind: "summary" });
  }, [cancel, pause]);

  // Index of the card being shown in the (possibly re-ordered) stops; -1 if it lost its frame.
  const cardIndex = mode.kind === "card" ? stops.findIndex((st) => st.moment.id === mode.id) : -1;

  // The pause-on-moments loop: watch the frame while playing.
  useEffect(() => {
    if (mode.kind === "playing") {
      if (playing) startedRef.current = true;
      const action = reviewTick({ stops, lastIndex: mode.lastIndex, frame, playing, hasStarted: startedRef.current, frameCount });
      if (action.kind === "pause") showStop(action.index);
      else if (action.kind === "finish") finish();
      else if (action.kind === "interrupted") setMode({ kind: "interrupted", lastIndex: mode.lastIndex });
    } else if (mode.kind === "card" && playing) {
      // The user pressed play (e.g. Space) while a card was showing: treat it as Continue.
      startedRef.current = true;
      cancel();
      setMode({ kind: "playing", lastIndex: cardIndex >= 0 ? cardIndex : stopsPassed(stops, frame) - 1 });
    }
  }, [mode, cardIndex, frame, playing, frameCount, stops, showStop, finish, cancel]);

  // Focus Continue when the review pauses, so Space/Enter continues.
  useEffect(() => {
    if (mode.kind !== "card") return;
    const btn = cardRef.current?.querySelector<HTMLButtonElement>("[data-review-continue]");
    btn?.focus({ preventScroll: true });
  }, [mode]);

  const changeRate = (r: number) => {
    setRate(r);
    if (mode.kind === "playing") setPlayerRate(r);
  };

  const onContinue = (index: number) => {
    const a = continueAction(stops, index, frame);
    if (a.kind === "finish") finish();
    else if (a.kind === "show") showStop(a.index);
    else playFrom(index, null);
  };

  const current = cardIndex >= 0 ? stops[cardIndex] : undefined;
  const nextStop = mode.kind === "playing" || mode.kind === "interrupted" ? stops[mode.lastIndex + 1] : undefined;
  const summary = mode.kind === "summary" ? summarizeReview(moments) : null;
  const liveText = current
    ? `${current.moment.title}. ${MOMENT_FLAG_LABELS[current.moment.flag]}. ${current.moment.headline}`
    : summary
      ? `Review finished. ${summary.headline}`
      : "";

  const rateControl = (
    <div className={s.row}>
      <span className={s.muted} id="review-speed-label">
        Speed
      </span>
      <div className={s.rates} role="group" aria-labelledby="review-speed-label">
        {REVIEW_RATES.map((r) => (
          <button key={r} type="button" className={s.rate} aria-pressed={rate === r} onClick={() => changeRate(r)}>
            {r}×
          </button>
        ))}
      </div>
      {canSpeak && (
        <label className={s.toggle}>
          <input
            type="checkbox"
            checked={readAloud}
            onChange={(e) => {
              setReadAloud(e.target.checked);
              if (e.target.checked && current) speak(current.moment.narration, true);
            }}
          />
          Read aloud
        </label>
      )}
    </div>
  );

  const skippedList = skipped.length > 0 && (
    <div>
      <p className={s.muted}>Not shown in the review:</p>
      <ul className={s.list}>
        {skipped.map((m) => (
          <li key={m.id} className={s.muted}>
            <span className={s.strong}>{THROW_PHASE_LABELS[m.phase]}</span> — {m.headline || SKIP_REASON_FALLBACK}
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className={s.panel}>
      <div className={s.srOnly} aria-live="polite" aria-atomic="true">
        {liveText}
      </div>

      {mode.kind === "idle" && (
        <>
          <div className={s.head}>
            <h3 className={s.title}>Guided review</h3>
          </div>
          <p className={s.lead}>Watch your throw in slow motion. It stops at each key moment, explains it and points out anything worth a look.</p>
          {stops.length === 0 ? (
            <Notice tone="warning">Nothing to review yet — mark your plant and release first. You can fix any moment later from the phase strip under the video.</Notice>
          ) : (
            <>
              <Button variant="primary" className={s.bigButton} onClick={() => playFrom(-1, reviewStartFrame(stops, fps))}>
                ▶ Play review
              </Button>
              <p className={s.muted}>Stops at: {stops.map((st) => st.moment.title).join(" · ")}</p>
            </>
          )}
          {rateControl}
          {skippedList}
        </>
      )}

      {(mode.kind === "playing" || mode.kind === "interrupted") && (
        <>
          <p className={s.lead}>
            {mode.kind === "playing" ? `Playing at ${rate}×` : "Review paused"}
            {nextStop && ` — next stop: ${nextStop.moment.title}`}
          </p>
          <div className={s.row}>
            {mode.kind === "playing" ? (
              <Button onClick={() => { pause(); setMode({ kind: "interrupted", lastIndex: mode.lastIndex }); }}>
                Pause
              </Button>
            ) : (
              <Button variant="primary" onClick={() => playFrom(mode.lastIndex, null)}>
                Resume review ▶
              </Button>
            )}
            <Button
              onClick={() => {
                cancel();
                pause();
                setMode({ kind: "idle" });
              }}
            >
              Stop review
            </Button>
          </div>
          {rateControl}
        </>
      )}

      {mode.kind === "card" && !current && (
        <>
          <Notice>That moment no longer has a frame, so it was taken out of the review. You can set it again from the phase strip.</Notice>
          <div className={s.row}>
            <Button variant="primary" onClick={() => playFrom(stopsPassed(stops, frame) - 1, null)} disabled={stops.length === 0}>
              Resume review ▶
            </Button>
          </div>
        </>
      )}

      {mode.kind === "card" && current && (
        <>
          <MomentCard
            moment={current.moment}
            index={cardIndex}
            total={stops.length}
            cardRef={cardRef}
            onPrevious={() => showStop(cardIndex - 1)}
            onReplay={() => playFrom(cardIndex - 1, replayStartFrame(stops, cardIndex, fps))}
            onContinue={() => onContinue(cardIndex)}
            editing={editing}
          />
          {rateControl}
        </>
      )}

      {summary && (
        <>
          <div className={s.head}>
            <h3 className={s.title}>Review finished</h3>
          </div>
          <p className={s.headline}>{summary.headline}</p>
          {summary.worthALook.length > 0 && (
            <ul className={s.list}>
              {summary.worthALook.map((m) => {
                const idx = stops.findIndex((st) => st.moment.id === m.id);
                return (
                  <li key={m.id}>
                    <span className={s.strong}>{m.title}:</span> {m.headline}{" "}
                    {idx >= 0 && (
                      <button type="button" className={s.linkButton} onClick={() => showStop(idx)}>
                        Show me
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <DrillLinks ids={summary.drillIds} label="Recommended drills:" />
          {summary.unclear.length > 0 && (
            <div className={s.row}>
              <FlagChip flag="unclear" />
              <span className={s.muted}>{summary.unclear.map((m) => m.title).join(", ")}</span>
            </div>
          )}
          {skippedList}
          <p className={s.muted}>One throw isn&apos;t a pattern — compare a few.</p>
          <div className={s.row}>
            <Button variant="primary" onClick={() => playFrom(-1, reviewStartFrame(stops, fps))} disabled={stops.length === 0}>
              ▶ Watch again
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
