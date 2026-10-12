import type { ReactNode } from "react";
import { Notice } from "../../../ui/components";
import type { AnalysisActions } from "../hooks/useAnalysis";
import type { PlaybackController } from "../hooks/usePlayback";
import { usePlayerShortcuts } from "../hooks/usePlayerShortcuts";
import { hasAutoAlternative, type AnalysisState } from "../lib/analysisState";
import { CoachingPanel } from "./CoachingPanel";
import { EventsPanel } from "./EventsPanel";
import { MeasurementsPanel } from "./MeasurementsPanel";
import { Player, type VideoElementInfo } from "./Player";
import { Timeline } from "./Timeline";
import s from "./va.module.css";

/**
 * Player + timeline on the left; events, measurements, coaching (and any extra panels) on the
 * right. Shared by the new-analysis flow and the saved-analysis page.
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
  mainExtra,
  sideTop,
  sideBottom,
}: {
  state: AnalysisState;
  actions: AnalysisActions;
  controller: PlaybackController;
  videoUrl: string | null;
  mediaWidth: number;
  mediaHeight: number;
  onVideoInfo?: (info: VideoElementInfo) => void;
  onVideoError?: (message: string) => void;
  mainExtra?: ReactNode;
  sideTop?: ReactNode;
  sideBottom?: ReactNode;
}) {
  usePlayerShortcuts(true, controller.step, controller.toggle);
  const canEdit = state.fps != null;

  return (
    <div className={s.workspace}>
      <div className={s.workspaceMain}>
        <Player
          controller={controller}
          videoUrl={videoUrl}
          frames={state.frames}
          setup={state.setup}
          mediaWidth={mediaWidth}
          mediaHeight={mediaHeight}
          label="Throw video"
          onVideoInfo={onVideoInfo}
          onVideoError={onVideoError}
        />
        <Timeline frameCount={controller.frameCount} frame={controller.frame} onSeek={controller.seek} events={state.events} frames={state.frames} />
        {mainExtra}
      </div>
      <div className={s.workspaceSide}>
        {sideTop}
        {state.derivationErrors.map((e) => (
          <Notice key={e} tone="warning">
            {e}
          </Notice>
        ))}
        <EventsPanel
          events={state.events}
          currentFrame={controller.frame}
          canEdit={canEdit}
          canRevert={(t) => hasAutoAlternative(state, t)}
          onSet={(t) => actions.setEventFrame(t, controller.frame)}
          onClear={actions.clearEvent}
          onReset={actions.resetEvent}
          onJump={controller.seek}
        />
        <MeasurementsPanel measurements={state.measurements} fps={state.fps} onJump={controller.seek} />
        <CoachingPanel coaching={state.coaching} onJumpToFrame={controller.seek} />
        {sideBottom}
      </div>
    </div>
  );
}
