/**
 * Guided Session — the program after the test throws (issue #50): which drills, which camera view
 * each runs in (the phone never moves: the person turns), the slow → game-speed ladder inside a
 * drill, and what changed between the before and after throws.
 *
 * Pure. Drill choice only uses drills with a Live Coach script (the session coaches them live).
 */
import type { Drill } from "../../content/schema";
import type { LiveScript, LiveView, Tempo } from "../live/types";
import type { ThrowStyle } from "../pose/types";
import type { ScoreItem } from "./score";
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

/** Spoken when the person has to turn for the next part. Null when no turn is needed. */
export function turnLine(from: LiveView, to: LiveView): string | null {
  if (from === to) return null;
  switch (to) {
    case "side":
      return "Turn side-on to the phone, with your target to one side, like for your test throws.";
    case "rear":
      return "Turn your back to the phone. Your target is now straight ahead of you, away from the phone.";
    case "front":
      return "Turn to face the phone. Dry reps only from here: don't let go of the disc.";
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
    { tempo: "medium", untilRep: slow + medium, say: "Good. Now a bit faster: I'll call the steps closer together." },
    { tempo: "game", untilRep: repTarget, say: "Now at game speed. I'll call the start, you do the rest." },
  ];
}

export interface ItemChange {
  key: string;
  label: string;
  /** Mean points (0 off target … 1 on target) over the throws that measured it. */
  before: number;
  after: number;
  delta: number;
}

/** Per target range, how the before and after throws did; biggest changes first. Ranges measured on only one side are left out. */
export function compareItems(before: readonly (readonly ScoreItem[])[], after: readonly (readonly ScoreItem[])[]): ItemChange[] {
  const meanPoints = (throws: readonly (readonly ScoreItem[])[]) => {
    const acc = new Map<string, { label: string; sum: number; n: number }>();
    for (const items of throws)
      for (const i of items) {
        const a = acc.get(i.key) ?? { label: i.label, sum: 0, n: 0 };
        a.sum += i.points;
        a.n++;
        acc.set(i.key, a);
      }
    return acc;
  };
  const b = meanPoints(before), a = meanPoints(after);
  const out: ItemChange[] = [];
  for (const [key, x] of b) {
    const y = a.get(key);
    if (!y) continue;
    const pb = x.sum / x.n, pa = y.sum / y.n;
    out.push({ key, label: x.label, before: pb, after: pa, delta: pa - pb });
  }
  return out.sort((p, q) => Math.abs(q.delta) - Math.abs(p.delta) || p.key.localeCompare(q.key));
}
