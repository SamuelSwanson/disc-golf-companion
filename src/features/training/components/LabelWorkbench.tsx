import { useEffect, useMemo, useRef, type Dispatch, type ReactNode } from "react";
import { currentDetectorsGuesser, type EventGuess } from "../../../core/learning";
import type { KeyLabelEvent } from "../../../core/events/types";
import type { PoseFrame, ThrowSetup } from "../../../core/pose/types";
import { Badge, Button } from "../../../ui/components";
import { Player } from "../../video-analysis/components/Player";
import { usePlayback } from "../../video-analysis/hooks/usePlayback";
import { usePlayerShortcuts } from "../../video-analysis/hooks/usePlayerShortcuts";
import { frameCountFor } from "../../video-analysis/lib/frameMath";
import { poseFrameCount } from "../../video-analysis/lib/poseFrames";
import { framesInRange, isDone, TRAINING_MOMENTS, TRAINING_SHORTCUTS, trainingShortcutFor, type LabelAction, type LabelState } from "../lib/training";
import s from "../training.module.css";

/**
 * The labelling screen: big video (or skeleton replay) with the six moments in the owner's order.
 * The app's guesses are pre-placed; step to the right frame and press Enter. "Can't see it" leaves
 * a moment unlabelled on purpose. Keyboard: 1–6, ←/→ (Shift = 10), Enter/C, G, X, U, Shift+Enter.
 */
export function LabelWorkbench({
  frames,
  playbackFps,
  captureFps,
  setup,
  aspect,
  videoUrl,
  mediaWidth,
  mediaHeight,
  durationMs,
  label,
  dispatch,
  range,
  onRangeChange,
  onSaveNext,
  side,
  footer,
}: {
  frames: PoseFrame[];
  playbackFps: number;
  captureFps: number | null;
  setup: ThrowSetup;
  aspect: number | null;
  /** null = skeleton replay (saved throws keep no video). */
  videoUrl: string | null;
  mediaWidth: number;
  mediaHeight: number;
  durationMs: number;
  label: LabelState;
  dispatch: Dispatch<LabelAction>;
  /** Throw section (inclusive frames); null = whole clip. Only clips can be trimmed. */
  range: [number, number] | null;
  onRangeChange?: (r: [number, number] | null) => void;
  /** Shift+Enter. */
  onSaveNext?: () => void;
  /** Extra content above the moments (clip details). */
  side?: ReactNode;
  /** Buttons under the moments (save / skip). */
  footer?: ReactNode;
}) {
  const frameCount = Math.max(poseFrameCount(frames), frameCountFor(durationMs, playbackFps), 1);
  const controller = usePlayback({ fps: playbackFps, frameCount, hasVideo: !!videoUrl });
  usePlayerShortcuts(true, controller.step, controller.toggle);

  const section = useMemo(() => framesInRange(frames, range), [frames, range]);
  const guesses = useMemo<EventGuess[]>(() => {
    try {
      return currentDetectorsGuesser.guess({ frames: section, setup, playbackFps, captureFps, aspect, known: label.labels });
    } catch {
      return [];
    }
  }, [section, setup, playbackFps, captureFps, aspect, label.labels]);
  const guessOf = (e: KeyLabelEvent) => guesses.find((g) => g.type === e) ?? null;

  /** Where picking a moment jumps to: your mark, else the app's guess. */
  const targetOf = (e: KeyLabelEvent): number | null => label.labels[e] ?? guessOf(e)?.frame ?? null;

  // Jump to the picked moment whenever the pick changes (picking, confirming, "can't see it").
  const live = useRef({ targetOf, guessOf, controller, label, dispatch, onSaveNext });
  useEffect(() => {
    live.current = { targetOf, guessOf, controller, label, dispatch, onSaveNext };
  });
  useEffect(() => {
    const t = live.current.targetOf(label.selected);
    if (t !== null) live.current.controller.seek(t);
  }, [label.selected]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      const sc = trainingShortcutFor({ key: e.key, shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, targetTag: t?.tagName ?? null, targetEditable: !!t?.isContentEditable });
      if (!sc) return;
      const L = live.current;
      e.preventDefault();
      if (sc.kind === "select") {
        const m = TRAINING_MOMENTS[sc.index];
        if (!m) return;
        if (m.type === L.label.selected) {
          const tf = L.targetOf(m.type);
          if (tf !== null) L.controller.seek(tf);
        } else L.dispatch({ type: "select", event: m.type });
      } else if (sc.kind === "confirm") L.dispatch({ type: "confirm", frame: L.controller.frame });
      else if (sc.kind === "guess") {
        const g = L.guessOf(L.label.selected)?.frame;
        if (g != null) L.controller.seek(g);
      } else if (sc.kind === "cantSee") L.dispatch({ type: "cantSee" });
      else if (sc.kind === "clear") L.dispatch({ type: "clear" });
      else if (sc.kind === "saveNext") L.onSaveNext?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const frame = controller.frame;
  const lastFrame = frameCount - 1;
  const [from, to] = range ?? [0, lastFrame];

  return (
    <div className={s.bench}>
      <div className={s.stack}>
        <Player
          controller={controller}
          videoUrl={videoUrl}
          frames={frames}
          setup={setup}
          mediaWidth={mediaWidth}
          mediaHeight={mediaHeight}
          label="Clip to label"
          compact
        />
        {onRangeChange && (
          <div className={s.trim} role="group" aria-label="Throw section">
            <span>
              Throw section: frames <span className={s.mono}>{from}</span> – <span className={s.mono}>{to}</span>
              {range ? "" : " (whole clip)"}
            </span>
            <Button size="small" onClick={() => onRangeChange([Math.min(frame, to), to])}>
              Start here ({frame})
            </Button>
            <Button size="small" onClick={() => onRangeChange([from, Math.max(frame, from)])}>
              End here ({frame})
            </Button>
            {range && (
              <Button size="small" onClick={() => onRangeChange(null)}>
                Whole clip
              </Button>
            )}
            <span className={s.hint}>Only needed for long clips: one throw per saved item. Only the skeleton inside the section is kept.</span>
          </div>
        )}
      </div>

      <div className={s.stack}>
        {side}
        <ol className={s.moments} aria-label="Moments to label">
          {TRAINING_MOMENTS.map((m, i) => {
            const isSel = m.type === label.selected;
            const conf = label.labels[m.type];
            const unseen = label.notVisible.includes(m.type);
            const g = guessOf(m.type);
            return (
              <li key={m.type} className={s.moment} aria-current={isSel ? "true" : undefined}>
                <div className={s.momentHead}>
                  <button type="button" className={s.momentName} onClick={() => (isSel ? targetOf(m.type) !== null && controller.seek(targetOf(m.type)!) : dispatch({ type: "select", event: m.type }))} aria-label={`${i + 1}: ${m.label} — pick and jump`} title={m.hint}>
                    <span className={s.num}>{i + 1}</span> {m.label}
                  </button>
                  <span className={s.status}>
                    {conf !== undefined ? (
                      <Badge color="var(--q-high)">
                        <span aria-hidden>✓</span> frame {conf}
                      </Badge>
                    ) : unseen ? (
                      <span className={s.unseen}>Can't see it</span>
                    ) : g?.frame != null ? (
                      <span className={s.hint}>
                        {g.kind === "hint" ? "Rough hint" : "App's guess"}: frame {g.frame}
                      </span>
                    ) : (
                      <span className={s.hint}>No guess — find it yourself</span>
                    )}
                  </span>
                </div>
                {isSel && (
                  <>
                    <p className={s.hint}>{m.hint}</p>
                    <div className={s.actions}>
                      <Button size="small" variant="primary" onClick={() => dispatch({ type: "confirm", frame })} aria-label={`Confirm ${m.label} at frame ${frame}`}>
                        Confirm frame {frame} (Enter)
                      </Button>
                      <Button size="small" onClick={() => dispatch({ type: "cantSee" })}>
                        Can't see it (X)
                      </Button>
                      {g?.frame != null && (
                        <Button size="small" onClick={() => controller.seek(g.frame!)}>
                          Back to guess (G)
                        </Button>
                      )}
                      {isDone(label, m.type) && (
                        <Button size="small" onClick={() => dispatch({ type: "clear" })}>
                          Undo (U)
                        </Button>
                      )}
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ol>
        {footer}
        <details className={s.details}>
          <summary>Keyboard shortcuts</summary>
          <ul className={s.keys}>
            {TRAINING_SHORTCUTS.map((k) => (
              <li key={k.keys}>
                <span className={s.mono}>{k.keys}</span> — {k.action}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  );
}
