/**
 * Training mode — pure logic (no React, no DOM), so it is unit-tested:
 *   - labelling state for one throw (labels, "can't see it", which moment is picked),
 *   - keyboard shortcuts,
 *   - sticky clip details (remembered from the previous clip),
 *   - turning a labelled throw into a training-batch record (skeleton + labels only),
 *   - the running count.
 */
import { KEY_LABEL_EVENTS, type KeyLabelEvent } from "../../../core/events/types";
import { describeTrainingSet, summarizeTrainingSet } from "../../../core/learning";
import type { PoseFrame, ThrowSetup } from "../../../core/pose/types";
import type { SourceKind } from "../../../data/dataset/schema";
import type { TrainingItemRecord } from "../../../data/training/types";
import type { VideoMetadata } from "../../../video/types";

/** The six moments in the owner's order, with the names used on the Training page. */
export const TRAINING_MOMENTS: ReadonlyArray<{ type: KeyLabelEvent; label: string; hint: string }> = [
  { type: "plant-foot-contact", label: "Plant", hint: "First frame the front (plant) foot is down on the ground." },
  { type: "pelvis-rotation-start", label: "Hips fire", hint: "First frame the hips start turning toward the target." },
  { type: "max-reach-back", label: "Full reach-back", hint: "The throwing hand at its furthest point back." },
  { type: "power-pocket", label: "Power pocket", hint: "Disc pulled in close across the chest, elbow and shoulder leading, just before the arm unfolds." },
  { type: "release", label: "Release", hint: "First frame the disc has left the hand." },
  { type: "follow-through", label: "Follow-through", hint: "Where the arm and body finish turning after release." },
];

// ---------- Label state for one throw ----------

export interface LabelState {
  labels: Partial<Record<KeyLabelEvent, number>>;
  /** Moments marked "can't see it" (unlabelled on purpose). */
  notVisible: KeyLabelEvent[];
  selected: KeyLabelEvent;
}

export type LabelAction =
  | { type: "select"; event: KeyLabelEvent }
  | { type: "confirm"; frame: number }
  | { type: "cantSee" }
  | { type: "clear"; event?: KeyLabelEvent }
  | { type: "load"; labels: Partial<Record<KeyLabelEvent, number>>; notVisible: KeyLabelEvent[] };

export function initialLabelState(labels: Partial<Record<KeyLabelEvent, number>> = {}, notVisible: KeyLabelEvent[] = []): LabelState {
  const s: LabelState = { labels: { ...labels }, notVisible: [...notVisible], selected: "plant-foot-contact" };
  return { ...s, selected: nextOpen(s, null) ?? "plant-foot-contact" };
}

/** True when the moment is done: confirmed or marked "can't see it". */
export function isDone(s: Pick<LabelState, "labels" | "notVisible">, e: KeyLabelEvent): boolean {
  return s.labels[e] !== undefined || s.notVisible.includes(e);
}

/** Next moment after `from` (wrapping, throw order) that is neither confirmed nor "can't see it". */
export function nextOpen(s: Pick<LabelState, "labels" | "notVisible">, from: KeyLabelEvent | null): KeyLabelEvent | null {
  const start = from ? KEY_LABEL_EVENTS.indexOf(from) + 1 : 0;
  for (let k = 0; k < KEY_LABEL_EVENTS.length; k++) {
    const e = KEY_LABEL_EVENTS[(start + k) % KEY_LABEL_EVENTS.length]!;
    if (!isDone(s, e)) return e;
  }
  return null;
}

export function labelReducer(s: LabelState, a: LabelAction): LabelState {
  switch (a.type) {
    case "select":
      return { ...s, selected: a.event };
    case "confirm": {
      const labels = { ...s.labels, [s.selected]: a.frame };
      const notVisible = s.notVisible.filter((e) => e !== s.selected);
      const next = { ...s, labels, notVisible };
      return { ...next, selected: nextOpen(next, s.selected) ?? s.selected };
    }
    case "cantSee": {
      const labels = { ...s.labels };
      delete labels[s.selected];
      const notVisible = s.notVisible.includes(s.selected) ? s.notVisible : [...s.notVisible, s.selected];
      const next = { ...s, labels, notVisible };
      return { ...next, selected: nextOpen(next, s.selected) ?? s.selected };
    }
    case "clear": {
      const e = a.event ?? s.selected;
      const labels = { ...s.labels };
      delete labels[e];
      return { ...s, labels, notVisible: s.notVisible.filter((x) => x !== e), selected: e };
    }
    case "load":
      return initialLabelState(a.labels, a.notVisible);
  }
}

export function confirmedCount(s: Pick<LabelState, "labels">): number {
  return KEY_LABEL_EVENTS.filter((e) => s.labels[e] !== undefined).length;
}

// ---------- Keyboard ----------

export type TrainingShortcut =
  | { kind: "select"; index: number }
  | { kind: "confirm" }
  | { kind: "guess" }
  | { kind: "cantSee" }
  | { kind: "clear" }
  | { kind: "saveNext" };

export const TRAINING_SHORTCUTS: ReadonlyArray<{ keys: string; action: string }> = [
  { keys: "1 – 6", action: "Pick a moment and jump to the app's guess (or your mark)" },
  { keys: "← / →  (Shift = 10 frames)", action: "Step through the frames" },
  { keys: "Space", action: "Play / pause" },
  { keys: "Enter (or C)", action: "Confirm this frame for the picked moment and go to the next one" },
  { keys: "G", action: "Back to the app's guess for the picked moment" },
  { keys: "X", action: "Can't see it — leave this moment unlabelled and go to the next one" },
  { keys: "U", action: "Undo the picked moment (back to not labelled)" },
  { keys: "Shift + Enter", action: "Save & next clip" },
];

/** What a keydown means on the labelling screen. Same keys as the Label tab, plus X and Shift+Enter. */
export function trainingShortcutFor(e: { key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; targetTag: string | null; targetEditable: boolean }): TrainingShortcut | null {
  if (e.altKey || e.ctrlKey || e.metaKey) return null;
  const tag = e.targetTag?.toUpperCase() ?? "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.targetEditable) return null;
  const k = e.key.toLowerCase();
  if (/^[1-9]$/.test(k) && Number(k) <= KEY_LABEL_EVENTS.length) return { kind: "select", index: Number(k) - 1 };
  if (k === "enter") {
    // Enter on a focused button must press that button instead.
    if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return null;
    return e.shiftKey ? { kind: "saveNext" } : { kind: "confirm" };
  }
  if (k === "c") return { kind: "confirm" };
  if (k === "g") return { kind: "guess" };
  if (k === "x") return { kind: "cantSee" };
  if (k === "u") return { kind: "clear" };
  return null;
}

// ---------- Sticky clip details ----------

/** Details that carry over from one clip to the next. */
export interface ClipDetails {
  setup: ThrowSetup;
  /** "Filmed at" fps; null = same as the file. */
  captureFps: number | null;
  thrower: string;
  sourceKind: SourceKind;
  /** Free-text source / permission note (e.g. "Filmed by Sam, 2026-10-01"). */
  sourceNote: string;
}

export const DEFAULT_CLIP_DETAILS: ClipDetails = {
  setup: { style: "backhand", handedness: "right", view: "side", targetDirection: "image-right" },
  captureFps: null,
  thrower: "Me",
  sourceKind: "own",
  sourceNote: "",
};

const STICKY_KEY = "dgc-training-details";

/** Remembered details from the previous clip (per browser; a convenience only). */
export function loadStickyDetails(storage: Pick<Storage, "getItem"> | null = safeStorage()): ClipDetails {
  try {
    const raw = storage?.getItem(STICKY_KEY);
    if (!raw) return DEFAULT_CLIP_DETAILS;
    const v = JSON.parse(raw) as Partial<ClipDetails>;
    return { ...DEFAULT_CLIP_DETAILS, ...v, setup: { ...DEFAULT_CLIP_DETAILS.setup, ...(v.setup ?? {}) } };
  } catch {
    return DEFAULT_CLIP_DETAILS;
  }
}

export function saveStickyDetails(d: ClipDetails, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try {
    storage?.setItem(STICKY_KEY, JSON.stringify(d));
  } catch {
    /* private window etc. — the details just won't carry over */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

// ---------- Building a batch record ----------

/** Frames inside the trimmed throw section (inclusive), keeping the clip's own frame numbers. */
export function framesInRange(frames: readonly PoseFrame[], range: [number, number] | null): PoseFrame[] {
  if (!range) return [...frames];
  const [a, b] = range[0] <= range[1] ? range : [range[1], range[0]];
  return frames.filter((f) => f.frameIndex >= a && f.frameIndex <= b);
}

export interface BuildItemInput {
  id: string;
  now: Date;
  clipName: string;
  throwInClip: number;
  metadata: Pick<VideoMetadata, "width" | "height" | "durationMs" | "fingerprint">;
  playbackFps: number;
  details: ClipDetails;
  frames: readonly PoseFrame[];
  range: [number, number] | null;
  poseModel: "full" | "heavy" | null;
  label: Pick<LabelState, "labels" | "notVisible">;
  /** Keep the original creation time when re-saving an item. */
  createdAt?: string;
  /** Labels saved before: an unchanged frame keeps its original confirmation time. */
  previousLabels?: TrainingItemRecord["labels"];
}

/** A throw ready for the training batch: skeleton + labels only (no video, no picture). */
export function buildTrainingItem(i: BuildItemInput): TrainingItemRecord {
  const at = i.now.toISOString();
  const labels: TrainingItemRecord["labels"] = {};
  for (const e of KEY_LABEL_EVENTS) {
    const f = i.label.labels[e];
    const prev = i.previousLabels?.[e];
    // A label outside the trimmed throw section doesn't belong to this throw.
    if (f !== undefined && i.range && (f < Math.min(...i.range) || f > Math.max(...i.range))) continue;
    if (f !== undefined) labels[e] = { frame: f, confirmedAt: prev && prev.frame === f ? prev.confirmedAt : at };
  }
  const base = i.clipName.replace(/\.[^.]+$/, "");
  const sourceWords = { own: "Own clip", friend: "Friend's clip, OK to use", "pro-permission": "Pro clip, permission given", "pro-no-permission": "Pro clip, NO permission yet" }[i.details.sourceKind];
  return {
    id: i.id,
    title: i.throwInClip > 1 ? `${base} — throw ${i.throwInClip}` : base,
    thrower: i.details.thrower.trim(),
    source: [sourceWords, i.details.sourceNote.trim()].filter(Boolean).join(". "),
    sourceKind: i.details.sourceKind,
    createdAt: i.createdAt ?? at,
    updatedAt: at,
    ...i.details.setup,
    playbackFps: i.playbackFps,
    captureFps: i.details.captureFps ?? i.playbackFps,
    video: { width: i.metadata.width, height: i.metadata.height, durationMs: i.metadata.durationMs, fingerprint: i.metadata.fingerprint },
    poseModel: i.poseModel,
    frames: framesInRange(i.frames, i.range),
    labels,
    notVisible: KEY_LABEL_EVENTS.filter((e) => i.label.notVisible.includes(e) && i.label.labels[e] === undefined),
    clipName: i.clipName,
    throwInClip: i.throwInClip,
  };
}

/** "23 throws labelled — side view 15, rear 8" (throws with at least one confirmed label). */
export function runningCount(items: ReadonlyArray<Pick<TrainingItemRecord, "view" | "labels">>): string {
  const labelled = items.filter((t) => KEY_LABEL_EVENTS.some((e) => t.labels[e]));
  const s = describeTrainingSet(summarizeTrainingSet(labelled));
  return s.replace(/^(\d+ throws?)/, "$1 labelled");
}
