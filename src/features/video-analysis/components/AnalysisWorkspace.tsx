import { useCallback, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { ThrowEventType } from "../../../core/events/types";
import { annotationsAtFrame, buildReviewMoments } from "../../../core/review/build";
import type { ReviewMoment } from "../../../core/review/types";
import { Tabs } from "../../../ui/Tabs";
import { Button, Notice } from "../../../ui/components";
import type { AnalysisActions } from "../hooks/useAnalysis";
import type { PlaybackController } from "../hooks/usePlayback";
import { usePlayerShortcuts } from "../hooks/usePlayerShortcuts";
import { hasAutoAlternative, timingFpsOf, type AnalysisState } from "../lib/analysisState";
import { ReferencePanel } from "./ReferencePanel";
import { ReviewPanel } from "../review/ReviewPanel";
import { AdvancedTab } from "./AdvancedTab";
import { MeasurementsTable } from "./MeasurementsTable";
import type { MomentEditing } from "./MomentEditControls";
import { MomentsTab } from "./MomentsTab";
import { PhaseStrip } from "./PhaseStrip";
import { Player, type VideoElementInfo } from "./Player";
import { SummaryTab } from "./SummaryTab";
import { Timeline } from "./Timeline";
import s from "./va.module.css";

export type WorkspaceTab = "summary" | "moments" | "measurements" | "advanced" | "label";

/** Small warning above the tabs listing derivation problems; dismissible until the errors change. */
function DerivationNotice({ errors }: { errors: string[] }) {
  const key = errors.join("\n");
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (!key || key === dismissed) return null;
  return (
    <Notice tone="warning">
      <div className={s.noticeRow}>
        <ul className={s.limitList} style={{ flex: "1 1 auto" }}>
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
        <Button size="small" onClick={() => setDismissed(key)} aria-label="Dismiss warning">
          Dismiss
        </Button>
      </div>
    </Notice>
  );
}

/**
 * Video-first, single-column analysis view shared by the new-analysis flow and the saved-analysis
 * page: video + timeline → phase strip → guided review → tabs (Summary, Moments, Measurements,
 * Advanced) → `belowTabs` (save bar etc.).
 */
export function AnalysisWorkspace({
  state,
  actions,
  controller,
  videoUrl,
  mediaWidth,
  mediaHeight,
  onVideoInfo,
  onVideoError,
  belowTabs,
}: {
  state: AnalysisState;
  actions: AnalysisActions;
  controller: PlaybackController;
  videoUrl: string | null;
  mediaWidth: number;
  mediaHeight: number;
  onVideoInfo?: (info: VideoElementInfo) => void;
  onVideoError?: (message: string) => void;
  belowTabs?: ReactNode;
}) {
  usePlayerShortcuts(true, controller.step, controller.toggle);
  const canEdit = state.fps != null;
  const [tab, setTab] = useState<WorkspaceTab>("summary");
  const videoRef = useRef<HTMLDivElement>(null);

  const { setup, fps, frames, events, measurements, coaching } = state;
  // Real-world frame rate ("filmed at"): durations, spans and precision use it; seeking uses fps.
  const timingFps = timingFpsOf(state);
  const moments = useMemo<ReviewMoment[]>(() => {
    if (timingFps == null) return [];
    try {
      return buildReviewMoments({ setup, fps: timingFps, frames, events, measurements, coaching });
    } catch {
      // A review problem must never take the whole analysis down.
      return [];
    }
  }, [setup, timingFps, frames, events, measurements, coaching]);
  const annotations = useMemo(() => {
    try {
      return annotationsAtFrame(moments, controller.frame);
    } catch {
      return [];
    }
  }, [moments, controller.frame]);

  /** Seek from a control below the video and bring the video back into view (phones). */
  const jump = (frame: number) => {
    controller.seek(frame);
    videoRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  };

  // One editing model for every place a moment is shown (phase strip, review card, Moments tab).
  // Each edit goes through the reducer, which re-detects and recomputes measurements, flags,
  // moments and the overlay.
  const canReset = useCallback((t: ThrowEventType) => hasAutoAlternative(state, t), [state]);
  const editing = useMemo<MomentEditing>(
    () => ({
      currentFrame: controller.frame,
      canEdit,
      events,
      onSet: actions.setEventFrame,
      onClear: actions.clearEvent,
      onReset: actions.resetEvent,
      canReset,
    }),
    [controller.frame, canEdit, events, actions, canReset],
  );

  const ar = mediaWidth > 0 && mediaHeight > 0 ? mediaWidth / mediaHeight : 16 / 9;

  return (
    <div className={s.workspace}>
      <div ref={videoRef} className={s.videoColumn} style={{ "--media-ar": ar } as CSSProperties}>
        <Player
          controller={controller}
          videoUrl={videoUrl}
          frames={frames}
          setup={setup}
          mediaWidth={mediaWidth}
          mediaHeight={mediaHeight}
          label="Throw video"
          onVideoInfo={onVideoInfo}
          onVideoError={onVideoError}
          annotations={annotations}
        />
        <Timeline
          frameCount={controller.frameCount}
          frame={controller.frame}
          onSeek={controller.seek}
          events={events}
          frames={frames}
          measurements={measurements}
          fps={timingFps}
        />
      </div>

      <PhaseStrip moments={moments} events={events} frame={controller.frame} onSeek={controller.seek} editing={canEdit ? editing : undefined} />

      <ReviewPanel
        moments={moments}
        events={events}
        controller={controller}
        fps={fps}
        onSetEventFrame={actions.setEventFrame}
        onClearEvent={actions.clearEvent}
        onResetEvent={actions.resetEvent}
        canResetEvent={canReset}
      />

      <DerivationNotice errors={state.derivationErrors} />

      <Tabs
        label="Analysis results"
        value={tab}
        onChange={(id) => setTab(id as WorkspaceTab)}
        items={[
          {
            id: "summary",
            label: "Summary",
            content: <SummaryTab coaching={coaching} onJumpToFrame={jump} onOpenMarking={() => setTab("advanced")} />,
          },
          { id: "moments", label: "Moments", content: <MomentsTab moments={moments} onJumpToFrame={jump} editing={canEdit ? editing : undefined} /> },
          { id: "measurements", label: "Measurements", content: <MeasurementsTable measurements={measurements} onJump={jump} style={setup.style} /> },
          {
            id: "advanced",
            label: "Advanced",
            content: (
              <AdvancedTab
                events={events}
                measurements={measurements}
                fps={timingFps}
                currentFrame={controller.frame}
                canEdit={canEdit}
                canRevert={(t) => hasAutoAlternative(state, t)}
                onSet={(t) => actions.setEventFrame(t, controller.frame)}
                onClear={actions.clearEvent}
                onReset={actions.resetEvent}
                onJump={jump}
                style={setup.style}
              />
            ),
          },
          {
            id: "label",
            label: "Label",
            content: (
              <ReferencePanel
                state={state}
                actions={actions}
                currentFrame={controller.frame}
                onSeek={controller.seek}
                moments={moments}
                active={tab === "label"}
              />
            ),
          },
        ]}
      />

      {belowTabs}
    </div>
  );
}
