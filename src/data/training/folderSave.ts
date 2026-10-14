/**
 * "Save straight into the project's datasets folder" (Chrome / Edge desktop only).
 *
 * Uses the File System Access API: the owner picks C:\Users\samue\source\disc-golf-companion\datasets
 * once; the folder handle is remembered in IndexedDB (db.appState) so later saves only need a
 * permission click. Other browsers fall back to "Download training file".
 *
 * Files written (each MERGED with what is already there, never blindly overwritten):
 *   datasets/labelled-throws.json                   — throws that may be public
 *   datasets/private/labelled-throws-private.json   — "pro clip, no permission yet" throws
 *                                                      (datasets/private/ is git-ignored)
 */
import { db } from "../db";
import { mergeDatasetThrows, makeDataset, parseDataset, serializeDataset, type Dataset } from "../dataset/schema";

export const PUBLIC_FILE = "labelled-throws.json";
export const PRIVATE_DIR = "private";
export const PRIVATE_FILE = "labelled-throws-private.json";
const HANDLE_KEY = "datasets-folder";

// The parts of the API we use (not all are in TypeScript's DOM typings yet).
interface DirHandle {
  name: string;
  kind: "directory";
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandle>;
  queryPermission?(opts: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission?(opts: { mode: "readwrite" }): Promise<PermissionState>;
}
interface FileHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}
type PickerWindow = Window & { showDirectoryPicker?: (opts?: { id?: string; mode?: "readwrite" }) => Promise<DirHandle> };

/** True when this browser can write straight into a folder (Chrome / Edge on a computer). */
export function supportsFolderSave(): boolean {
  return typeof window !== "undefined" && typeof (window as PickerWindow).showDirectoryPicker === "function";
}

/** Result of merging new throws into a file's existing text. Pure. */
export type MergeResult = { ok: true; text: string; added: number; updated: number; total: number } | { ok: false; error: string };

export function mergeIntoFileText(existingText: string | null, incoming: Dataset, now: Date = new Date()): MergeResult {
  let existing: Dataset["throws"] = [];
  if (existingText !== null && existingText.trim() !== "") {
    const parsed = parseDataset(existingText);
    // Never overwrite a file we can't read: it may hold labels from another day.
    if (!parsed.ok) return { ok: false, error: `The file that's already there couldn't be read, so it was left alone (${parsed.error})` };
    existing = parsed.dataset.throws;
  }
  const m = mergeDatasetThrows(existing, incoming.throws);
  return { ok: true, text: serializeDataset(makeDataset(m.throws, now)), added: m.added, updated: m.updated, total: m.throws.length };
}

export async function rememberedFolder(): Promise<DirHandle | null> {
  try {
    const r = await db.appState.get(HANDLE_KEY);
    return (r?.value as DirHandle | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Asks the owner to pick the datasets folder and remembers it. Returns null if they cancel. */
export async function pickDatasetsFolder(): Promise<{ name: string } | null> {
  const w = window as PickerWindow;
  if (!w.showDirectoryPicker) return null;
  try {
    const dir = await w.showDirectoryPicker({ id: "dgc-datasets", mode: "readwrite" });
    await db.appState.put({ id: HANDLE_KEY, value: dir });
    return { name: dir.name };
  } catch {
    return null; // cancelled
  }
}

export async function forgetDatasetsFolder(): Promise<void> {
  await db.appState.delete(HANDLE_KEY);
}

async function ensurePermission(dir: DirHandle): Promise<boolean> {
  try {
    if ((await dir.queryPermission?.({ mode: "readwrite" })) === "granted") return true;
    return (await dir.requestPermission?.({ mode: "readwrite" })) === "granted";
  } catch {
    return false;
  }
}

async function readText(dir: DirHandle, name: string): Promise<string | null> {
  try {
    const fh = await dir.getFileHandle(name);
    return await (await fh.getFile()).text();
  } catch {
    return null; // not there yet
  }
}

async function writeText(dir: DirHandle, name: string, text: string): Promise<void> {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
}

export interface FolderSaveResult {
  ok: boolean;
  /** Plain-language summary or problem. */
  message: string;
}

/** Writes the public and private datasets into the remembered folder (merging with what's there). */
export async function saveToDatasetsFolder(exp: { public: Dataset | null; private: Dataset | null }): Promise<FolderSaveResult> {
  const dir = await rememberedFolder();
  if (!dir) return { ok: false, message: "Choose the project's datasets folder first." };
  if (!(await ensurePermission(dir))) return { ok: false, message: "The browser wasn't allowed to save into that folder. Try again and choose “Allow”." };
  const parts: string[] = [];
  try {
    if (exp.public) {
      const m = mergeIntoFileText(await readText(dir, PUBLIC_FILE), exp.public);
      if (!m.ok) return { ok: false, message: m.error };
      await writeText(dir, PUBLIC_FILE, m.text);
      parts.push(`${dir.name}/${PUBLIC_FILE}: ${m.total} throws (${m.added} new, ${m.updated} updated)`);
    }
    if (exp.private) {
      const sub = await dir.getDirectoryHandle(PRIVATE_DIR, { create: true });
      const m = mergeIntoFileText(await readText(sub, PRIVATE_FILE), exp.private);
      if (!m.ok) return { ok: false, message: m.error };
      await writeText(sub, PRIVATE_FILE, m.text);
      parts.push(`${dir.name}/${PRIVATE_DIR}/${PRIVATE_FILE}: ${m.total} throws (${m.added} new, ${m.updated} updated) — kept private`);
    }
  } catch (e) {
    return { ok: false, message: `Couldn't save into the folder: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (parts.length === 0) return { ok: false, message: "There are no labelled throws to save yet." };
  const warn = dir.name !== "datasets" ? ` Note: the chosen folder is called “${dir.name}”, not “datasets”.` : "";
  return { ok: true, message: `Saved. ${parts.join("; ")}.${warn}` };
}
