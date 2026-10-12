import { Button } from "../../../ui/components";
import { PLAYBACK_RATES, type PlaybackController } from "../hooks/usePlayback";
import { SHORTCUTS } from "../hooks/usePlayerShortcuts";
import { formatMs, frameToMs } from "../lib/frameMath";
import s from "./va.module.css";

export function FrameReadout({ frame, frameCount, fps }: { frame: number; frameCount: number; fps: number }) {
  return (
    <span className={s.readout} aria-live="off">
      Frame {frame} / {Math.max(0, frameCount - 1)} · {formatMs(frameToMs(frame, fps))}
    </span>
  );
}

/** Play/pause, frame stepping, playback rate and the frame/time readout. */
export function PlayerControls({ controller: c, compact = false }: { controller: PlaybackController; compact?: boolean }) {
  return (
    <div className={s.stack}>
      <div className={s.controls} role="group" aria-label="Playback controls">
        <Button onClick={() => c.step(-10)} aria-label="Back 10 frames">
          −10
        </Button>
        <Button onClick={() => c.step(-1)} aria-label="Back 1 frame">
          −1
        </Button>
        <Button variant="primary" onClick={c.toggle} aria-label={c.playing ? "Pause" : "Play"} style={{ minWidth: 84 }}>
          {c.playing ? "Pause" : "Play"}
        </Button>
        <Button onClick={() => c.step(1)} aria-label="Forward 1 frame">
          +1
        </Button>
        <Button onClick={() => c.step(10)} aria-label="Forward 10 frames">
          +10
        </Button>
        <FrameReadout frame={c.frame} frameCount={c.frameCount} fps={c.fps} />
      </div>
      <div className={s.row}>
        <span className={s.small}>
          Speed
        </span>
        <div className={s.segmented} role="group" aria-label="Playback speed">
          {PLAYBACK_RATES.map((r) => (
            <Button key={r} size="small" aria-pressed={c.rate === r} onClick={() => c.setRate(r)}>
              {r}×
            </Button>
          ))}
        </div>
      </div>
      {!compact && <ShortcutHelp />}
    </div>
  );
}

export function ShortcutHelp() {
  return (
    <ul className={s.shortcuts} aria-label="Keyboard shortcuts">
      {SHORTCUTS.map((k) => (
        <li key={k.keys}>
          <kbd>{k.keys}</kbd> {k.action}
        </li>
      ))}
    </ul>
  );
}
