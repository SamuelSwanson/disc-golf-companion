import { useCallback, useEffect, useReducer, useState, type DragEvent } from "react";
import { Link } from "react-router";
import { downloadText } from "../../data/dataset/dataset";
import { serializeDataset } from "../../data/dataset/schema";
import { forgetDatasetsFolder, pickDatasetsFolder, rememberedFolder, saveToDatasetsFolder, supportsFolderSave } from "../../data/training/folderSave";
import { deleteTrainingItem, exportTrainingBatch, labelCount, listTrainingItems, saveTrainingItem, trainingFileNames } from "../../data/training/repository";
import type { TrainingItemRecord } from "../../data/training/types";
import { Button, Card, Notice } from "../../ui/components";
import { isAcceptedVideo } from "../video-analysis/components/FileDrop";
import { aspectOf } from "../video-analysis/lib/aspect";
import { newId } from "../video-analysis/lib/browser";
import { VIEW_TEXT } from "../video-analysis/lib/format";
import { ClipDetailsForm } from "./components/ClipDetailsForm";
import { LabelWorkbench } from "./components/LabelWorkbench";
import { currentIndex, useClipQueue, type QueueClip } from "./hooks/useClipQueue";
import {
  buildTrainingItem,
  confirmedCount,
  initialLabelState,
  labelReducer,
  loadStickyDetails,
  runningCount,
  saveStickyDetails,
  type ClipDetails,
} from "./lib/training";
import s from "./training.module.css";

const STATUS_WORDS: Record<QueueClip["status"], string> = {
  waiting: "Waiting",
  reading: "Reading the video…",
  analysing: "Finding the body…",
  ready: "Ready to label",
  error: "Couldn't be analysed",
  done: "Done",
  skipped: "Skipped",
};

/**
 * Training mode: label clip after clip to build the website's training set. Nothing here is saved
 * as an analysis or appears in your history — labelled throws go to a separate training batch
 * (skeleton + labels only), which you can download or save straight into the project's datasets folder.
 */
export default function TrainingPage() {
  const queue = useClipQueue();
  const [items, setItems] = useState<TrainingItemRecord[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [details, setDetailsState] = useState<ClipDetails>(() => loadStickyDetails());
  const [editing, setEditing] = useState<TrainingItemRecord | null>(null);

  const reload = useCallback(() => {
    listTrainingItems()
      .then(setItems)
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(reload, [reload]);

  const setDetails = (d: ClipDetails) => {
    setDetailsState(d);
    saveStickyDetails(d);
  };

  const cur = currentIndex(queue.clips);
  const clip = cur >= 0 ? queue.clips[cur]! : null;
  const remaining = queue.clips.filter((c) => c.status !== "done" && c.status !== "skipped").length;

  return (
    <div className={s.page}>
      <h1>Training</h1>
      <p className={s.intro}>
        Mark the key moments on clip after clip to build the training set that ships with the website, so the automatic moments get better
        for everyone. Clips you label here are <strong>not</strong> saved as analyses and don't appear in your history — only the skeleton
        (body points) and your marks are kept, in a separate training batch. No video, no pictures.
      </p>

      <Card>
        <div className={s.stack}>
          <p className={s.count} aria-live="polite">
            {items === null ? "Loading the training batch…" : runningCount(items)}
          </p>
          {loadError && <Notice tone="error">Couldn't load the training batch: {loadError}</Notice>}
          {items && <ExportPanel items={items} />}
        </div>
      </Card>

      {editing ? (
        <SavedItemEditor
          item={editing}
          onDone={(saved) => {
            setEditing(null);
            if (saved) reload();
          }}
        />
      ) : (
        <>
          <Card>
            <div className={s.stack}>
              <h2 style={{ margin: 0 }}>Clips to label {queue.clips.length > 0 && <span className={s.hint}>({remaining} left)</span>}</h2>
              <MultiFileDrop onFiles={queue.add} />
              {queue.clips.length > 0 && (
                <ol className={s.queue} aria-label="Clip queue">
                  {queue.clips.map((c, i) => (
                    <li key={c.id} aria-current={i === cur ? "true" : undefined}>
                      <span>{c.name}</span>
                      <span className={s.hint}>
                        {STATUS_WORDS[c.status]}
                        {c.status === "analysing" && c.progress && c.progress.total > 0 ? ` ${Math.round((100 * c.progress.done) / c.progress.total)}%` : ""}
                        {c.throwsSaved > 0 ? ` · ${c.throwsSaved} throw${c.throwsSaved === 1 ? "" : "s"} saved` : ""}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {queue.clips.some((c) => c.status === "done" || c.status === "skipped") && (
                <div>
                  <Button size="small" onClick={queue.clearFinished}>
                    Remove finished clips from the list
                  </Button>
                </div>
              )}
            </div>
          </Card>

          {clip && (
            <ClipSession
              key={clip.id}
              clip={clip}
              details={details}
              onDetails={setDetails}
              onPlaybackFps={(fps) => queue.setPlaybackFps(clip.id, fps)}
              onRetry={() => queue.retry(clip.id)}
              onSaved={() => {
                queue.countSaved(clip.id);
                reload();
              }}
              onFinish={(status) => queue.finish(clip.id, status)}
              runningText={items ? runningCount(items) : ""}
            />
          )}
          {!clip && queue.clips.length > 0 && <Notice>All clips in the list are done. Add more above, or download / save the training file.</Notice>}
        </>
      )}

      {items && items.length > 0 && !editing && (
        <BatchList
          items={items}
          onOpen={setEditing}
          onDelete={async (id) => {
            await deleteTrainingItem(id);
            reload();
          }}
        />
      )}

      <p className={s.hint}>
        Prefer to label a throw you've already analysed? The <strong>Label</strong> tab on a saved analysis still works, and the{" "}
        <Link to="/accuracy">Labels &amp; Accuracy</Link> page shows how close the automatic moments are to your marks.
      </p>
    </div>
  );
}

/** Pick or drop many videos at once. */
function MultiFileDrop({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [active, setActive] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);
  const take = (list: FileList | null | undefined) => {
    const all = Array.from(list ?? []);
    const ok = all.filter(isAcceptedVideo).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    setRejected(all.filter((f) => !isAcceptedVideo(f)).map((f) => f.name));
    if (ok.length) onFiles(ok);
  };
  return (
    <div
      className={[s.drop, active && s.dropActive].filter(Boolean).join(" ")}
      onDragOver={(e: DragEvent) => {
        e.preventDefault();
        setActive(true);
      }}
      onDragLeave={() => setActive(false)}
      onDrop={(e: DragEvent) => {
        e.preventDefault();
        setActive(false);
        take(e.dataTransfer.files);
      }}
    >
      <label className={s.fileLabel}>
        Choose videos
        <input
          className={s.fileInput}
          type="file"
          multiple
          accept="video/mp4,video/quicktime,video/webm,.mov,.mp4,.m4v,.webm"
          aria-label="Choose videos to label"
          onChange={(e) => {
            take(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      <p className={s.hint}>…or drop several video files here. They're handled one after another; the next one is prepared while you label. Videos stay on this device.</p>
      {rejected.length > 0 && <p className={s.hint} role="alert">Not a supported video (MP4, MOV, WebM), so left out: {rejected.join(", ")}</p>}
    </div>
  );
}

/** Labelling the clip at the front of the queue (one or more throws). */
function ClipSession({
  clip,
  details,
  onDetails,
  onPlaybackFps,
  onRetry,
  onSaved,
  onFinish,
  runningText,
}: {
  clip: QueueClip;
  details: ClipDetails;
  onDetails: (d: ClipDetails) => void;
  onPlaybackFps: (fps: number) => void;
  onRetry: () => void;
  onSaved: () => void;
  onFinish: (status: "done" | "skipped") => void;
  runningText: string;
}) {
  const [label, dispatch] = useReducer(labelReducer, undefined, () => initialLabelState());
  const [range, setRange] = useState<[number, number] | null>(null);
  const [throwNo, setThrowNo] = useState(1);
  const [msg, setMsg] = useState<{ tone: "info" | "warning" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const header = (
    <h2 style={{ margin: 0 }}>
      {clip.name}
      {throwNo > 1 ? ` — throw ${throwNo}` : ""}
    </h2>
  );

  if (clip.status === "error")
    return (
      <Card>
        <div className={s.stack}>
          {header}
          <Notice tone="error">{clip.error}</Notice>
          <div className={s.row}>
            <Button onClick={onRetry}>Try again</Button>
            <Button onClick={() => onFinish("skipped")}>Skip clip</Button>
          </div>
        </div>
      </Card>
    );

  if (clip.status !== "ready" || !clip.metadata || clip.playbackFps == null)
    return (
      <Card>
        <div className={s.stack}>
          {header}
          <p aria-live="polite">
            {STATUS_WORDS[clip.status]}
            {clip.progress && clip.progress.total > 0 ? ` ${clip.progress.done} of ${clip.progress.total} frames` : ""}
          </p>
          <div>
            <Button onClick={() => onFinish("skipped")}>Skip clip</Button>
          </div>
        </div>
      </Card>
    );

  const save = async (then: "next" | "another") => {
    if (confirmedCount(label) === 0) {
      setMsg({ tone: "warning", text: "Nothing confirmed yet. Confirm at least one moment (or skip the clip)." });
      return;
    }
    setSaving(true);
    try {
      await saveTrainingItem(
        buildTrainingItem({
          id: newId(), now: new Date(), clipName: clip.name, throwInClip: throwNo, metadata: clip.metadata!, playbackFps: clip.playbackFps!,
          details, frames: clip.frames, range, poseModel: clip.modelUsed, label,
        }),
      );
      onSaved();
      if (then === "next") onFinish("done");
      else {
        const lastFrame = clip.frames.length ? clip.frames[clip.frames.length - 1]!.frameIndex : 0;
        const end = range ? Math.max(...range) : lastFrame;
        setThrowNo((n) => n + 1);
        setRange([Math.min(end + 1, lastFrame), lastFrame]);
        dispatch({ type: "load", labels: {}, notVisible: [] });
        setMsg({ tone: "info", text: `Throw ${throwNo} saved. Set the section for the next throw (Start here / End here), then label it.` });
      }
    } catch (e) {
      setMsg({ tone: "error", text: `Couldn't save: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <div className={s.stack}>
        <div className={s.row} style={{ justifyContent: "space-between" }}>
          {header}
          <span className={s.hint}>{runningText}</span>
        </div>
        <LabelWorkbench
          key={`${clip.id}-${throwNo}`}
          frames={clip.frames}
          playbackFps={clip.playbackFps}
          captureFps={details.captureFps}
          setup={details.setup}
          aspect={aspectOf(clip.metadata)}
          videoUrl={clip.url}
          mediaWidth={clip.metadata.width}
          mediaHeight={clip.metadata.height}
          durationMs={clip.metadata.durationMs}
          label={label}
          dispatch={dispatch}
          range={range}
          onRangeChange={setRange}
          onSaveNext={() => void save("next")}
          side={<ClipDetailsForm details={details} onChange={onDetails} playbackFps={clip.playbackFps} onPlaybackFps={onPlaybackFps} fpsAssumed={clip.fpsAssumed} />}
          footer={
            <div className={s.stack}>
              {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
              <div className={s.row}>
                <Button variant="primary" disabled={saving} onClick={() => void save("next")}>
                  Save &amp; next clip
                </Button>
                <Button disabled={saving} onClick={() => onFinish("skipped")}>
                  Skip clip
                </Button>
              </div>
              <div className={s.row}>
                <Button size="small" disabled={saving} onClick={() => void save("another")}>
                  Save &amp; mark another throw in this clip
                </Button>
              </div>
              <p className={s.hint}>{confirmedCount(label)} of 6 moments confirmed. Moments you didn't confirm are simply left unlabelled — that's fine.</p>
            </div>
          }
        />
      </div>
    </Card>
  );
}

/** Fix the labels of a throw already in the batch (skeleton replay — no video is kept). */
function SavedItemEditor({ item, onDone }: { item: TrainingItemRecord; onDone: (saved: boolean) => void }) {
  const known = Object.fromEntries(Object.entries(item.labels).map(([k, v]) => [k, v!.frame]));
  const [label, dispatch] = useReducer(labelReducer, undefined, () => initialLabelState(known, item.notVisible ?? []));
  const [details, setDetails] = useState<ClipDetails>({
    setup: { style: item.style, handedness: item.handedness, view: item.view, targetDirection: item.targetDirection },
    captureFps: item.captureFps === item.playbackFps ? null : item.captureFps,
    thrower: item.thrower,
    sourceKind: item.sourceKind ?? "own",
    sourceNote: "",
  });
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    try {
      const rebuilt = buildTrainingItem({
        id: item.id, now: new Date(), clipName: item.clipName, throwInClip: item.throwInClip, metadata: item.video, playbackFps: item.playbackFps,
        details, frames: item.frames, range: null, poseModel: item.poseModel, label, createdAt: item.createdAt, previousLabels: item.labels,
      });
      // Keep the original title and, unless the source kind changed, the original source text.
      await saveTrainingItem({ ...rebuilt, title: item.title, source: details.sourceKind === item.sourceKind ? item.source : rebuilt.source });
      onDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Card>
      <div className={s.stack}>
        <h2 style={{ margin: 0 }}>Fix labels: {item.title}</h2>
        <p className={s.hint}>Saved throws keep no video, so this is a skeleton replay. Step through it the same way as a clip.</p>
        <LabelWorkbench
          frames={item.frames}
          playbackFps={item.playbackFps}
          captureFps={details.captureFps}
          setup={details.setup}
          aspect={item.video.width > 0 && item.video.height > 0 ? item.video.width / item.video.height : null}
          videoUrl={null}
          mediaWidth={item.video.width}
          mediaHeight={item.video.height}
          durationMs={0}
          label={label}
          dispatch={dispatch}
          range={null}
          onSaveNext={() => void save()}
          side={<ClipDetailsForm details={details} onChange={setDetails} playbackFps={item.playbackFps} />}
          footer={
            <div className={s.stack}>
              {error && <Notice tone="error">Couldn't save: {error}</Notice>}
              <div className={s.row}>
                <Button variant="primary" onClick={() => void save()}>
                  Save changes
                </Button>
                <Button onClick={() => onDone(false)}>Cancel</Button>
              </div>
            </div>
          }
        />
      </div>
    </Card>
  );
}

/** The training batch: list, open to fix, delete. */
function BatchList({ items, onOpen, onDelete }: { items: TrainingItemRecord[]; onOpen: (t: TrainingItemRecord) => void; onDelete: (id: string) => void }) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  return (
    <Card>
      <div className={s.stack}>
        <h2 style={{ margin: 0 }}>Training batch on this device ({items.length})</h2>
        <div className={s.tableWrap}>
          <table className={s.table} aria-label="Training batch">
            <thead>
              <tr>
                <th>Throw</th>
                <th>Thrower</th>
                <th>View</th>
                <th>Filmed at</th>
                <th>Moments</th>
                <th>Source</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {[...items].reverse().map((t) => (
                <tr key={t.id}>
                  <td>{t.title}</td>
                  <td>{t.thrower || "—"}</td>
                  <td>{VIEW_TEXT[t.view]}</td>
                  <td>{t.captureFps} fps</td>
                  <td>{labelCount(t)} of 6</td>
                  <td>{t.sourceKind === "pro-no-permission" ? "Private (no permission yet)" : t.sourceKind === "pro-permission" ? "Pro, with permission" : t.sourceKind === "friend" ? "Friend" : "Own"}</td>
                  <td>
                    <div className={s.row}>
                      <Button size="small" onClick={() => onOpen(t)} aria-label={`Fix labels of ${t.title}`}>
                        Fix labels
                      </Button>
                      {confirmId === t.id ? (
                        <>
                          <Button size="small" variant="danger" onClick={() => onDelete(t.id)} aria-label={`Really delete ${t.title}`}>
                            Really delete
                          </Button>
                          <Button size="small" onClick={() => setConfirmId(null)}>
                            Keep
                          </Button>
                        </>
                      ) : (
                        <Button size="small" onClick={() => setConfirmId(t.id)} aria-label={`Delete ${t.title}`}>
                          Delete
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}

/** Getting the batch into the website: download, or save straight into the project's datasets folder. */
function ExportPanel({ items }: { items: TrainingItemRecord[] }) {
  const canFolder = supportsFolderSave();
  const [folder, setFolder] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "info" | "warning" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!canFolder) return;
    void rememberedFolder().then((h) => setFolder(h?.name ?? null));
  }, [canFolder]);

  const exp = exportTrainingBatch(items);
  const nPublic = exp.public?.throws.length ?? 0;
  const nPrivate = exp.private?.throws.length ?? 0;
  const none = nPublic + nPrivate === 0;

  const download = () => {
    const names = trainingFileNames();
    if (exp.public) downloadText(serializeDataset(exp.public), names.public);
    if (exp.private) downloadText(serializeDataset(exp.private), names.private);
    setMsg({
      tone: "info",
      text:
        `Downloaded. Put ${names.public} in the project's datasets folder` +
        (exp.private ? `, and ${names.private} in datasets/private (it holds pro clips without permission, which must never go to GitHub).` : "."),
    });
  };
  const saveFolder = async () => {
    setBusy(true);
    try {
      const r = await saveToDatasetsFolder(exp);
      setMsg({ tone: r.ok ? "info" : "error", text: r.message });
    } finally {
      setBusy(false);
    }
  };
  const choose = async () => {
    const r = await pickDatasetsFolder();
    if (r) {
      setFolder(r.name);
      setMsg(r.name === "datasets" ? null : { tone: "warning", text: `The chosen folder is called “${r.name}”. Pick the “datasets” folder inside the disc-golf-companion project.` });
    }
  };

  return (
    <div className={s.stack}>
      <p className={s.hint}>
        To get these throws into the website: save them into the project's <span className={s.mono}>datasets</span> folder, then publish the
        site as usual. Every labelled throw there ships with the website.
        {nPrivate > 0 && ` ${nPrivate} pro throw${nPrivate === 1 ? "" : "s"} without permission yet go to datasets/private instead, which never leaves this computer.`}
      </p>
      <div className={s.row}>
        {canFolder &&
          (folder ? (
            <>
              <Button variant="primary" disabled={none || busy} onClick={() => void saveFolder()}>
                Save straight into “{folder}”
              </Button>
              <Button size="small" onClick={() => void choose()}>
                Choose a different folder
              </Button>
              <Button size="small" onClick={() => void forgetDatasetsFolder().then(() => setFolder(null))}>
                Forget folder
              </Button>
            </>
          ) : (
            <Button variant="primary" onClick={() => void choose()}>
              Choose the project's datasets folder…
            </Button>
          ))}
        <Button variant={canFolder ? "default" : "primary"} disabled={none} onClick={download}>
          Download training file
        </Button>
      </div>
      {canFolder && !folder && (
        <p className={s.hint}>
          Pick the <span className={s.mono}>datasets</span> folder inside the disc-golf-companion project once; after that one click saves there. Saving adds to
          what's already in the file — it never removes throws.
        </p>
      )}
      {!canFolder && <p className={s.hint}>Saving straight into a folder needs Chrome or Edge on a computer. The download works everywhere.</p>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </div>
  );
}
