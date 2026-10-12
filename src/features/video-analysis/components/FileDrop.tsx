import { useId, useState, type DragEvent } from "react";
import s from "./va.module.css";

export const ACCEPTED_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];

export function isAcceptedVideo(file: { type: string; name: string }): boolean {
  if (ACCEPTED_VIDEO_TYPES.includes(file.type)) return true;
  // Some browsers report an empty type for .mov files.
  return file.type === "" && /\.(mp4|m4v|mov|webm)$/i.test(file.name);
}

/** File picker + drag-and-drop. Files stay on this device. */
export function FileDrop({ onFile, label = "Choose a video", compact = false }: { onFile: (file: File) => void; label?: string; compact?: boolean }) {
  const id = useId();
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const take = (file: File | undefined) => {
    if (!file) return;
    if (!isAcceptedVideo(file)) {
      setError(`"${file.name}" isn't a supported video. Use MP4, MOV (QuickTime) or WebM.`);
      return;
    }
    setError(null);
    onFile(file);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setActive(false);
    take(e.dataTransfer.files[0]);
  };

  return (
    <div
      className={[s.drop, compact && s.dropCompact, active && s.dropActive].filter(Boolean).join(" ")}
      onDragOver={(e) => {
        e.preventDefault();
        setActive(true);
      }}
      onDragLeave={() => setActive(false)}
      onDrop={onDrop}
    >
      <label htmlFor={id} className={s.fileLabel}>
        {label}
        <input
          id={id}
          className={s.fileInput}
          type="file"
          accept={ACCEPTED_VIDEO_TYPES.join(",")}
          onChange={(e) => {
            take(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      <p className={s.small}>…or drag a video file here (MP4, MOV, WebM).</p>
      <p className={`${s.hint}`}>The video is processed on this device and never uploaded.</p>
      {error && (
        <p role="alert" className={s.small} style={{ color: "var(--q-low)" }}>
          {error}
        </p>
      )}
    </div>
  );
}
