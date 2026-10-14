import { useId } from "react";
import { describeTimebase } from "../../../core/timing";
import { SOURCE_KIND_LABELS, SOURCE_KINDS, type SourceKind } from "../../../data/dataset/schema";
import { CaptureFpsControl } from "../../video-analysis/components/CaptureFpsControl";
import { SetupForm } from "../../video-analysis/components/SetupForm";
import { VIEW_TEXT } from "../../video-analysis/lib/format";
import type { ClipDetails } from "../lib/training";
import s from "../training.module.css";

const THROWER_SUGGESTIONS = ["Me", "Friend A", "Friend B", "Pro: "];
const PLAYBACK_CHOICES = [24, 25, 30, 60, 120, 240];

/**
 * Per-clip details, remembered from the previous clip: style, hand, view, target direction,
 * "filmed at", thrower and source. Shown as a one-line summary; open it to change anything.
 */
export function ClipDetailsForm({
  details,
  onChange,
  playbackFps,
  onPlaybackFps,
  fpsAssumed = false,
  defaultOpen = false,
}: {
  details: ClipDetails;
  onChange: (d: ClipDetails) => void;
  playbackFps: number;
  /** Change the rate the FILE plays at (the clip is analysed again). Omitted for saved throws. */
  onPlaybackFps?: (fps: number) => void;
  fpsAssumed?: boolean;
  defaultOpen?: boolean;
}) {
  const id = useId();
  const { setup } = details;
  const summary = [
    setup.style === "backhand" ? "Backhand" : "Forehand",
    `${setup.handedness} hand`,
    VIEW_TEXT[setup.view].toLowerCase(),
    describeTimebase(playbackFps, details.captureFps),
    details.thrower || "no thrower",
    SOURCE_KIND_LABELS[details.sourceKind],
  ].join(" · ");
  return (
    <details className={s.details} open={defaultOpen || fpsAssumed || undefined}>
      <summary>
        <strong>Clip details:</strong> {summary} <span className={s.hint}>(click to change — kept for the next clip)</span>
      </summary>
      <div className={s.stack} style={{ marginTop: "var(--space-2)" }}>
        <SetupForm setup={setup} onChange={(p) => onChange({ ...details, setup: { ...setup, ...p } })} />
        <div className={s.formGrid}>
          <div className={s.field}>
            <label htmlFor={`${id}-thrower`}>Thrower</label>
            <input id={`${id}-thrower`} list={`${id}-tl`} value={details.thrower} placeholder="Me, Friend A, Pro: <name>…" onChange={(e) => onChange({ ...details, thrower: e.target.value })} />
            <datalist id={`${id}-tl`}>
              {THROWER_SUGGESTIONS.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
          <div className={s.field}>
            <label htmlFor={`${id}-source`}>Where the clip came from</label>
            <select id={`${id}-source`} value={details.sourceKind} onChange={(e) => onChange({ ...details, sourceKind: e.target.value as SourceKind })}>
              {SOURCE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {SOURCE_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div className={s.field}>
            <label htmlFor={`${id}-note`}>Source note (optional)</label>
            <input id={`${id}-note`} value={details.sourceNote} placeholder="e.g. Filmed by Sam / channel name and date of permission" onChange={(e) => onChange({ ...details, sourceNote: e.target.value })} />
          </div>
          {onPlaybackFps && (
            <div className={s.field}>
              <label htmlFor={`${id}-play`}>The file plays at</label>
              <select id={`${id}-play`} value={playbackFps} onChange={(e) => onPlaybackFps(Number(e.target.value))}>
                {[...new Set([...PLAYBACK_CHOICES, playbackFps])].sort((a, b) => a - b).map((f) => (
                  <option key={f} value={f}>
                    {f} fps
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        {details.sourceKind === "pro-no-permission" && (
          <p className={s.hint}>
            Kept private: this throw is only ever saved into <span className={s.mono}>datasets/private/</span>, which is never uploaded to GitHub, until the creator says yes.
          </p>
        )}
        {fpsAssumed && <p className={s.hint}>The file's frame rate couldn't be read, so 30 fps was assumed. If that's wrong, pick the right one above (the clip is analysed again).</p>}
        {onPlaybackFps && <p className={s.hint}>Changing “the file plays at” analyses the clip again.</p>}
        <CaptureFpsControl playbackFps={playbackFps} captureFps={details.captureFps} onChange={(captureFps) => onChange({ ...details, captureFps })} />
      </div>
    </details>
  );
}
