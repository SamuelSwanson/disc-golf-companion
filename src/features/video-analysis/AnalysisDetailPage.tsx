import { aspectOf } from "./lib/aspect";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { deleteAnalysis, getAnalysis, saveAnalysis } from "../../data/repositories/analyses";
import type { VideoAnalysisRecord } from "../../data/types";
import { Button, Notice } from "../../ui/components";
import { AnalysisWorkspace } from "./components/AnalysisWorkspace";
import { FileDrop } from "./components/FileDrop";
import { CaptureFpsControl } from "./components/CaptureFpsControl";
import { FpsSummary } from "./components/FpsSummary";
import { timingFpsOf } from "./lib/analysisState";
import { SaveBar } from "./components/SaveBar";
import { SummaryBar } from "./components/SummaryBar";
import s from "./components/va.module.css";
import { useAnalysis } from "./hooks/useAnalysis";
import { usePlayback } from "./hooks/usePlayback";
import { safeCreateObjectURL, safeRevokeObjectURL } from "./lib/browser";
import { frameCountFor, formatMs } from "./lib/frameMath";
import { formatDate, setupParts, TARGET_TEXT } from "./lib/format";
import { poseFrameCount } from "./lib/poseFrames";
import { loadMetadata } from "./lib/videoProbe";

type LoadState = { status: "loading" } | { status: "missing" } | { status: "error"; message: string } | { status: "ready"; record: VideoAnalysisRecord };

export default function AnalysisDetailPage() {
  const { id = "" } = useParams();
  // Remount per id so all state starts fresh.
  return <AnalysisDetail key={id} id={id} />;
}

function AnalysisDetail({ id }: { id: string }) {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const { state, dispatch, actions } = useAnalysis();
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    let alive = true;
    getAnalysis(id)
      .then((rec) => {
        if (!alive) return;
        if (!rec) {
          setLoad({ status: "missing" });
          return;
        }
        setLoad({ status: "ready", record: rec });
        setTitle(rec.title);
        setNotes(rec.notes);
        dispatch({
          type: "load",
          setup: rec.setup,
          fps: rec.fps,
          captureFps: rec.captureFps ?? null,
          reference: rec.reference ?? null,
          frames: rec.frames,
          events: rec.events,
          modelUsed: rec.modelUsed,
          aspect: aspectOf(rec.video),
        });
      })
      .catch((e: unknown) => alive && setLoad({ status: "error", message: e instanceof Error ? e.message : String(e) }));
    return () => {
      alive = false;
    };
  }, [id, dispatch]);

  if (load.status === "loading") return <p className={s.small}>Loading analysis…</p>;
  if (load.status === "missing") {
    return (
      <div className={s.page}>
        <h1>Analysis not found</h1>
        <p>It may have been deleted. <Link to="/analyze">Back to video analysis</Link></p>
      </div>
    );
  }
  if (load.status === "error") return <Notice tone="error">Couldn't load this analysis: {load.message}</Notice>;
  if (state.fps == null) return <p className={s.small}>Loading analysis…</p>;

  return (
    <LoadedAnalysis
      record={load.record}
      state={state}
      actions={actions}
      onSaved={(record) => {
        setLoad({ status: "ready", record });
        dispatch({ type: "markSaved" });
      }}
      title={title}
      notes={notes}
      setTitle={setTitle}
      setNotes={setNotes}
    />
  );
}

function LoadedAnalysis({
  record,
  state,
  actions,
  onSaved,
  title,
  notes,
  setTitle,
  setNotes,
}: {
  record: VideoAnalysisRecord;
  state: ReturnType<typeof useAnalysis>["state"];
  actions: ReturnType<typeof useAnalysis>["actions"];
  onSaved: (r: VideoAnalysisRecord) => void;
  title: string;
  notes: string;
  setTitle: (v: string) => void;
  setNotes: (v: string) => void;
}) {
  const navigate = useNavigate();
  const fps = state.fps ?? record.fps;
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [attachNote, setAttachNote] = useState<{ tone: "info" | "warning"; text: string } | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

  useEffect(() => () => safeRevokeObjectURL(videoUrl), [videoUrl]);

  const frameCount = Math.max(poseFrameCount(state.frames), frameCountFor(record.video.durationMs, fps), 1);
  const controller = usePlayback({ fps, frameCount, hasVideo: !!videoUrl });
  const dirty = state.dirty || title !== record.title || notes !== record.notes;

  const attach = async (file: File) => {
    setVideoError(null);
    setVideoUrl(safeCreateObjectURL(file));
    setAttachNote({ tone: "info", text: "Checking the file…" });
    const { metadata, warning } = await loadMetadata(file, null);
    if (warning) {
      setAttachNote({ tone: "warning", text: `Couldn't verify this is the original video. The overlay may not line up. (${warning})` });
    } else if (metadata.fingerprint !== record.video.fingerprint) {
      setAttachNote({
        tone: "warning",
        text: `This doesn't look like the original file (${record.video.fileName}). The skeleton and event frames may not line up with this video.`,
      });
    } else {
      setAttachNote({ tone: "info", text: "Matched the original video." });
    }
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    setSavedMsg(null);
    try {
      const next: VideoAnalysisRecord = {
        ...record,
        title: title.trim() || record.title,
        notes,
        setup: state.setup,
        fps,
        captureFps: timingFpsOf(state) ?? fps,
        ...(state.reference ? { reference: state.reference } : {}),
        events: state.events,
        measurements: state.measurements,
        updatedAt: new Date().toISOString(),
      };
      await saveAnalysis(next);
      onSaved(next);
      setSavedMsg("Saved.");
    } catch (e) {
      setSaveError(`Couldn't save: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async () => {
    setDeleteError(null);
    try {
      await deleteAnalysis(record.id);
      navigate("/analyze");
    } catch (e) {
      setDeleteError(`Couldn't delete: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const summaryItems = [
    <strong key="file">{record.video.fileName}</strong>,
    ...setupParts(record.setup),
    <FpsSummary key="fps" playbackFps={fps} captureFps={state.captureFps} />,
    `Saved ${formatDate(record.createdAt)}`,
  ];

  return (
    <div className={`${s.page} ${s.narrow}`}>
      <div className={s.pageHeader}>
        <h1>{record.title || "Untitled throw"}</h1>
        <div className={s.row}>
          <Link to={`/compare?a=${encodeURIComponent(record.id)}`}>Compare with another throw</Link>
          <Link to="/analyze">All analyses</Link>
        </div>
      </div>

      <SummaryBar label="Analysis details" items={summaryItems} expanded={detailsOpen} onToggle={() => setDetailsOpen((v) => !v)} editLabel="Details">
        <dl className={s.metaList} style={{ margin: 0 }}>
          <dt>Target</dt>
          <dd>{TARGET_TEXT[record.setup.targetDirection]}</dd>
          <dt>Video</dt>
          <dd>
            {record.video.fileName} ({formatMs(record.video.durationMs)}
            {record.video.width > 0 ? `, ${record.video.width} × ${record.video.height}` : ""})
          </dd>
          <dt>Pose model</dt>
          <dd>{record.modelUsed ?? "None (events marked by hand)"}</dd>
          <dt>File frame rate</dt>
          <dd>{fps} fps (playback)</dd>
        </dl>
        <div style={{ marginTop: "var(--space-3)" }}>
          <CaptureFpsControl playbackFps={fps} captureFps={state.captureFps} onChange={actions.setCaptureFps} />
        </div>
      </SummaryBar>

      {!videoUrl ? (
        <div className={s.stack} style={{ gap: "var(--space-2)" }}>
          <p className={s.small} style={{ margin: 0 }}>
            The video file isn't stored, so you're seeing the skeleton only. Attach the original file <strong>{record.video.fileName}</strong> to
            see the video again.
          </p>
          <FileDrop onFile={attach} label="Attach video file" compact />
        </div>
      ) : (
        <div className={s.row}>
          <Button size="small" onClick={() => setVideoUrl(null)}>
            Detach video (skeleton only)
          </Button>
          {attachNote && <span className={s.small}>{attachNote.tone === "info" ? attachNote.text : null}</span>}
        </div>
      )}
      {attachNote && videoUrl && attachNote.tone === "warning" && <Notice tone="warning">{attachNote.text}</Notice>}
      {videoError && <Notice tone="error">{videoError}</Notice>}

      <AnalysisWorkspace
        state={state}
        actions={actions}
        controller={controller}
        videoUrl={videoUrl}
        mediaWidth={record.video.width}
        mediaHeight={record.video.height}
        onVideoError={setVideoError}
        belowTabs={
          <>
            <SaveBar
              title={title}
              notes={notes}
              onTitle={setTitle}
              onNotes={setNotes}
              onSave={save}
              saving={saving}
              error={saveError}
              saveLabel="Save changes"
              disabled={!dirty}
              status={dirty ? "Unsaved changes" : savedMsg}
            >
              {!confirmDelete && (
                <Button variant="danger" size="small" onClick={() => setConfirmDelete(true)} style={{ marginLeft: "auto" }}>
                  Delete this analysis…
                </Button>
              )}
            </SaveBar>
            {confirmDelete && (
              <Notice tone="warning">
                <div className={s.stack} role="group" aria-label="Confirm delete">
                  <p className={s.small} style={{ margin: 0 }}>
                    Delete “{record.title}” permanently from this device? This can't be undone.
                  </p>
                  <div className={s.confirmBox}>
                    <Button variant="danger" onClick={doDelete}>
                      Yes, delete
                    </Button>
                    <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
                  </div>
                </div>
              </Notice>
            )}
            {deleteError && <Notice tone="error">{deleteError}</Notice>}
          </>
        }
      />
    </div>
  );
}
