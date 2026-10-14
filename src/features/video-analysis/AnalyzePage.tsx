import { aspectOf } from "./lib/aspect";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { saveAnalysis } from "../../data/repositories/analyses";
import { getSettings } from "../../data/repositories/settings";
import { DEFAULT_SETTINGS, type SettingsRecord, type VideoAnalysisRecord } from "../../data/types";
import { Button, Card, Notice } from "../../ui/components";
import { AnalysisWorkspace } from "./components/AnalysisWorkspace";
import { FileDrop } from "./components/FileDrop";
import { MetadataPanel } from "./components/MetadataPanel";
import type { VideoElementInfo } from "./components/Player";
import { PoseRunPanel } from "./components/PoseRunPanel";
import { RecordingGuide } from "./components/RecordingGuide";
import { SavedAnalysesList } from "./components/SavedAnalysesList";
import { SaveBar } from "./components/SaveBar";
import { SummaryBar } from "./components/SummaryBar";
import { SetupForm } from "./components/SetupForm";
import s from "./components/va.module.css";
import { useAnalysis } from "./hooks/useAnalysis";
import { usePlayback } from "./hooks/usePlayback";
import { usePoseRun } from "./hooks/usePoseRun";
import { DEFAULT_SETUP, timingFpsOf } from "./lib/analysisState";
import { CaptureFpsControl } from "./components/CaptureFpsControl";
import { FpsSummary } from "./components/FpsSummary";
import { frameCountFor } from "./lib/frameMath";
import { frameAt, poseFrameCount } from "./lib/poseFrames";
import { newId, safeCreateObjectURL, safeRevokeObjectURL } from "./lib/browser";
import { captureThumbnail } from "./lib/thumbnail";
import { setupParts } from "./lib/format";
import { loadMetadata, type MetadataResult } from "./lib/videoProbe";

function defaultTitle(file: File): string {
  const base = file.name.replace(/\.[^.]+$/, "");
  return `${base} — ${new Date().toLocaleDateString()}`;
}

/** New analysis: guide → file → setup + fps → pose → events/measurements/coaching → save. */
export default function AnalyzePage() {
  const navigate = useNavigate();
  const { state, dispatch, actions } = useAnalysis();
  const pose = usePoseRun();
  const [settings, setSettings] = useState<SettingsRecord>(DEFAULT_SETTINGS);
  const setupTouched = useRef(false);

  const [file, setFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState<MetadataResult | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const loadToken = useRef(0);

  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** Setup steps are collapsed into a summary bar once done; this re-opens them. */
  const [setupOpen, setSetupOpen] = useState(false);

  // Defaults (hand, style, model) from settings, unless the user already changed the setup.
  useEffect(() => {
    let alive = true;
    getSettings()
      .then((st) => {
        if (!alive) return;
        setSettings(st);
        if (!setupTouched.current) dispatch({ type: "reset", setup: { ...DEFAULT_SETUP, handedness: st.defaultHandedness, style: st.defaultStyle } });
      })
      .catch(() => {
        /* defaults are fine */
      });
    return () => {
      alive = false;
    };
  }, [dispatch]);

  useEffect(() => () => safeRevokeObjectURL(videoUrl), [videoUrl]);

  const fps = state.fps;
  const durationMs = meta?.metadata.durationMs ?? 0;
  const frameCount = Math.max(poseFrameCount(state.frames), fps ? frameCountFor(durationMs, fps) : 0, 1);
  const controller = usePlayback({ fps: fps ?? 30, frameCount, hasVideo: !!videoUrl });

  const onFile = useCallback(
    async (f: File) => {
      const token = ++loadToken.current;
      pose.reset();
      dispatch({ type: "reset" });
      const url = safeCreateObjectURL(f);
      setFile(f);
      setVideoUrl(url);
      setMeta(null);
      setVideoError(null);
      setTitle(defaultTitle(f));
      setNotes("");
      setSaveError(null);
      setSetupOpen(false);
      const res = await loadMetadata(f, url);
      if (loadToken.current === token) setMeta(res);
    },
    [dispatch, pose],
  );

  const startOver = () => {
    loadToken.current++;
    pose.reset();
    dispatch({ type: "reset" });
    setFile(null);
    setVideoUrl(null);
    setMeta(null);
    setVideoError(null);
  };

  // Fill in duration/resolution from the <video> element when the metadata reader couldn't.
  const onVideoInfo = useCallback((info: VideoElementInfo) => {
    setMeta((m) => {
      if (!m) return m;
      const md = m.metadata;
      if (md.durationMs > 0 && md.width > 0) return m;
      return {
        ...m,
        metadata: {
          ...md,
          durationMs: md.durationMs > 0 ? md.durationMs : info.durationMs,
          width: md.width > 0 ? md.width : info.width,
          height: md.height > 0 ? md.height : info.height,
        },
      };
    });
  }, []);

  const runPose = async () => {
    if (!file || fps == null) return;
    const model = settings.poseModel === "heavy" && settings.heavyModelConsent ? "heavy" : "full";
    const res = await pose.start(file, { fps, model });
    if (res) dispatch({ type: "setPoseResult", frames: res.frames, modelUsed: res.modelUsed, aspect: aspectOf(meta?.metadata) });
  };

  const save = async () => {
    if (!meta || fps == null) return;
    setSaving(true);
    setSaveError(null);
    try {
      const id = newId();
      const now = new Date().toISOString();
      const thumbnail = captureThumbnail({
        video: controller.getVideoElement(),
        mediaWidth: meta.metadata.width,
        mediaHeight: meta.metadata.height,
        landmarks: frameAt(state.frames, controller.frame)?.landmarks ?? null,
        setup: state.setup,
      });
      const record: VideoAnalysisRecord = {
        id,
        createdAt: now,
        updatedAt: now,
        title: title.trim() || (file ? defaultTitle(file) : "Untitled throw"),
        setup: state.setup,
        video: meta.metadata,
        fps,
        captureFps: timingFpsOf(state) ?? fps,
        ...(state.reference ? { reference: state.reference } : {}),
        frames: state.frames,
        modelUsed: state.modelUsed,
        events: state.events,
        measurements: state.measurements,
        notes,
        thumbnail,
        isSample: false,
      };
      await saveAnalysis(record);
      dispatch({ type: "markSaved" });
      navigate(`/analyze/${encodeURIComponent(id)}`);
    } catch (e) {
      setSaveError(`Couldn't save: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const running = pose.status.state === "running";
  const setupComplete = !!file && !!meta && fps != null;
  const poseDone = state.frames.length > 0 && !running;

  const metadataCard = meta ? (
    <Card>
      <h2>1. Video & frame rate</h2>
      <MetadataPanel
        key={meta.metadata.fingerprint}
        metadata={meta.metadata}
        warning={meta.warning}
        confirmedFps={fps}
        onConfirmFps={actions.setFps}
        poseWillReset={state.frames.length > 0}
        locked={running}
      />
      {fps != null && (
        <div style={{ marginTop: "var(--space-3)" }}>
          <CaptureFpsControl playbackFps={fps} captureFps={state.captureFps} onChange={actions.setCaptureFps} disabled={running} />
        </div>
      )}
    </Card>
  ) : (
    <Card>
      <h2>1. Video & frame rate</h2>
      <p className={s.small} aria-live="polite">
        Reading video details…
      </p>
    </Card>
  );
  const setupCard = (
    <Card>
      <h2>2. Throw setup</h2>
      <SetupForm
        setup={state.setup}
        disabled={running}
        onChange={(patch) => {
          setupTouched.current = true;
          actions.setSetup(patch);
        }}
      />
    </Card>
  );
  const setupGrid = (
    <div className={s.formGrid} style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))", alignItems: "start" }}>
      {metadataCard}
      {setupCard}
    </div>
  );
  const posePanel = (
    <PoseRunPanel status={pose.status} disabled={running} hasPose={state.frames.length > 0} onStart={runPose} onCancel={pose.cancel} />
  );

  const summaryItems =
    file && fps != null
    ? [
        <strong key="file">{file.name}</strong>,
        ...setupParts(state.setup),
        <FpsSummary key="fps" playbackFps={fps} captureFps={state.captureFps} />,
        ...(poseDone
          ? [pose.status.state === "done" ? `Body found in ${Math.round(pose.status.detectionRate * 100)} % of frames` : "Movement analysed"]
          : []),
      ]
    : [];

  return (
    <div className={`${s.page} ${s.narrow}`}>
      <div className={s.pageHeader}>
        <h1>Video analysis</h1>
        {file && (
          <Button onClick={startOver} disabled={running}>
            Choose a different video
          </Button>
        )}
      </div>

      {!setupComplete && <RecordingGuide defaultOpen={!file} />}

      {!file && (
        <Card>
          <div className={s.stack}>
            <h2>1. Choose a throw video</h2>
            <FileDrop onFile={onFile} />
          </div>
        </Card>
      )}

      {file && !setupComplete && setupGrid}

      {setupComplete && (
        <SummaryBar label="Setup summary" items={summaryItems} expanded={setupOpen} onToggle={() => setSetupOpen((v) => !v)} editLabel="Edit setup">
          <RecordingGuide defaultOpen={false} />
          {setupGrid}
          {poseDone && (
            <Card>
              <h2>3. Movement analysis</h2>
              {posePanel}
            </Card>
          )}
        </SummaryBar>
      )}

      {videoError && <Notice tone="error">{videoError}</Notice>}

      {setupComplete && meta && (
        <>
          {!poseDone && (
            <Card>
              <h2>3. Movement analysis</h2>
              {posePanel}
            </Card>
          )}
          <AnalysisWorkspace
            state={state}
            actions={actions}
            controller={controller}
            videoUrl={videoUrl}
            mediaWidth={meta.metadata.width}
            mediaHeight={meta.metadata.height}
            onVideoInfo={onVideoInfo}
            onVideoError={setVideoError}
            belowTabs={
              <SaveBar
                title={title}
                notes={notes}
                onTitle={setTitle}
                onNotes={setNotes}
                onSave={save}
                saving={saving}
                error={saveError}
                disabled={running}
              />
            }
          />
        </>
      )}

      {file && fps == null && meta && <Notice>Confirm the frame rate above to open the player and start marking events.</Notice>}

      <SavedAnalysesList />
    </div>
  );
}
