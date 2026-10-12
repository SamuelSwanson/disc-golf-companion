/**
 * Browser-only helpers for saving and reading backup files. Kept separate from backup.ts so the
 * core backup logic can be tested without a real download.
 */
import { backupFileName, serializeBackup, type Backup } from "./backup";

/** Starts a download of the backup as a .json file. Returns the file name used. */
export function downloadBackup(backup: Backup, fileName = backupFileName(new Date(backup.exportedAt))): string {
  const blob = new Blob([serializeBackup(backup)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before releasing the memory.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return fileName;
}

/** Reads a chosen file as text (uses FileReader when Blob.text() is unavailable). */
export function readFileAsText(file: Blob): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file."));
    reader.readAsText(file);
  });
}
