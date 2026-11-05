/**
 * Guided Session — the program after the test throws (issue #50): which drills, which camera view
 * each runs in (the phone never moves: the person turns), the slow → game-speed ladder inside a
 * drill, and what changed between the before and after throws.
 *
 * Pure. Drill choice only uses drills with a Live Coach script (the session coaches them live).
 */
import type { Drill } from "../../content/schema";
import type { LiveScript, LiveView, Tempo } from "../live/types";
import type { CameraView, ThrowStyle } from "../pose/types";
import { bestRangeView, type ScoreItem } from "./score";
import { focusDrills, type SessionFocus } from "./findings";

/** Drills per session: two keeps the whole session near 10 minutes. */
export const SESSION_DRILLS = 2;

/** When nothing stood out: an all-round drill per style. */
export const FALLBACK_DRILLS: Record<ThrowStyle, string> = {
  backhand: "standstill-ladder",
  forehand: "forehand-plant-and-turn",
};

export function planDrills(focus: readonly SessionFocus[], style: ThrowStyle, getDrill: (id: string) => Drill | undefined, max = SESSION_DRILLS): string[] {
  const usable = (id: string) => {
    const d = getDrill(id);
    return !!d?.live && d.styles.includes(style);
  };
  const picked = focusDrills(focus, 10).filter(usable).slice(0, max);
  if (picked.length === 0 && usable(FALLBACK_DRILLS[style])) picked.push(FALLBACK_DRILLS[style]);
  return picked;
}

/** The drill's view that needs no turn, else its first (most useful) view. */
export function pickDrillView(script: LiveScript, current: LiveView): number {
  const i = script.views.findIndex((v) => v.view === current);
  return i >= 0 ? i : 0;
}

/**
 * A line for the person: `say` is what the voice says (a few words, only what to do now), `show`
 * the fuller text for the screen. An empty `say` is shown only.
 */
export interface Spoken {
  say: string;
  show: string;
  /**
   * A drill's how-to (its instructions or safety line), read out in full before the reps: the
   * person stands away from the phone and can't read the screen. The one place longer speech is
   * allowed; every other line stays a few words.
   */
  long?: boolean;
}

/** When the person has to turn for the next part. Null when no turn is needed. */
export function turnLine(from: LiveView, to: LiveView): Spoken | null {
  if (from === to) return null;
  switch (to) {
    case "side":
      return { say: "Turn side-on to me.", show: "Turn side-on to the phone, with your target to one side, like for your test throws." };
    case "rear":
      return { say: "Turn your back to me.", show: "Turn your back to the phone. Your target is now straight ahead of you, away from the phone." };
    case "front":
      return { say: "Face me. Dry reps only.", show: "Turn to face the phone. Dry reps only from here: don't let go of the disc." };
  }
}

export interface LadderStage {
  /** Null for drills without coached steps (they run at their own pace). */
  tempo: Tempo | null;
  /** Rep count at which this stage is finished. */
  untilRep: number;
  /** Spoken when the stage starts (null for the first). */
  say: string | null;
}

/**
 * Slow → medium → game speed for coached-sequence drills, splitting the drill's reps about evenly
 * (slow gets the extra). Other drills are one stage.
 */
export function tempoLadder(repType: LiveScript["repType"], repTarget: number): LadderStage[] {
  if (repType !== "sequence" || repTarget < 3) return [{ tempo: null, untilRep: repTarget, say: null }];
  const slow = Math.ceil(repTarget / 3);
  const medium = Math.ceil((repTarget - slow) / 2);
  return [
    { tempo: "slow", untilRep: slow, say: null },
    { tempo: "medium", untilRep: slow + medium, say: "Faster now." },
    { tempo: "game", untilRep: repTarget, say: "Game speed now." },
  ];
}

export interface ItemChange {
  key: string;
  label: string;
  /** The camera view it was compared from (the one that sees it best, of those both sets measured it from). */
  view: CameraView;
  /** Mean points (0 off target … 1 on target) over the throws that measured it from that view. */
  before: number;
  after: number;
  delta: number;
}

/**
 * Per target range, how the before and after throws did; biggest changes first. Each range is
 * compared once, from the view that sees it best of those both sets measured it from (like the
 * combined score). Ranges measured in only one set are left out.
 */
export function compareItems(before: readonly (readonly ScoreItem[])[], after: readonly (readonly ScoreItem[])[]): ItemChange[] {
  const meanPoints = (throws: readonly (readonly ScoreItem[])[]) => {
    const acc = new Map<string, { label: string; sum: number; n: number }>();
    for (const items of throws)
      for (const i of items) {
        const k = `${i.key}|${i.view}`;
        const a = acc.get(k) ?? { label: i.label, sum: 0, n: 0 };
        a.sum += i.points;
        a.n++;
        acc.set(k, a);
      }
    return acc;
  };
  const b = meanPoints(before), a = meanPoints(after);
  const keys = new Set([...before, ...after].flatMap((items) => items.map((i) => i.key)));
  const views = (key: string) => [...new Set([...before, ...after].flatMap((items) => items.filter((i) => i.key === key).map((i) => i.view)))];
  const out: ItemChange[] = [];
  for (const key of keys) {
    const both = views(key)
      .map((view) => ({ view, x: b.get(`${key}|${view}`), y: a.get(`${key}|${view}`) }))
      .filter((e) => e.x && e.y);
    const view = bestRangeView(key, both.map((e) => ({ view: e.view, n: Math.min(e.x!.n, e.y!.n) })));
    const e = both.find((c) => c.view === view);
    if (!e) continue;
    const pb = e.x!.sum / e.x!.n, pa = e.y!.sum / e.y!.n;
    out.push({ key, label: e.x!.label, view: e.view, before: pb, after: pa, delta: pa - pb });
  }
  return out.sort((p, q) => Math.abs(q.delta) - Math.abs(p.delta) || p.key.localeCompare(q.key));
}
