/**
 * The state of the net page as a pure function: tap two corners to set the target, then tap where
 * each throw hit (issues #63, #64). The page only draws it and speaks the lines it returns, so the
 * whole flow can be tested without a camera.
 */
import { cellName, isOver, missWords, newGame, playThrow, scoreHit, summarise, zoneFromCorners, type GameCell, type Hit, type NetGame, type NetSummary, type Point, type TargetZone } from "../../../core/net";

export type NetMode = "target" | "game";

export interface Throw {
  cell: GameCell;
  hit: Hit;
  point: Point;
  /** When the hit was marked (ms since 1970), to pair it with the disc's own numbers. */
  atMs: number;
}

export interface NetState {
  mode: NetMode;
  /** The corner taps made so far while the zone is being set (0–2). */
  corners: Point[];
  zone: TargetZone | null;
  throws: Throw[];
  game: NetGame | null;
}

export type NetEvent =
  | { kind: "mode"; mode: NetMode }
  | { kind: "tap"; point: Point; aspect: number; atMs?: number }
  | { kind: "undo" }
  | { kind: "retarget" }
  | { kind: "again" };

/** What the page should say after an event (the quiet coach: a few words). */
export interface NetStep {
  state: NetState;
  say: string | null;
}

/** A game's zone: 3 × 3 cells of a foot. A single target: one cell of a foot. */
const ZONE_FOR: Record<NetMode, { cols: number; rows: number }> = { target: { cols: 1, rows: 1 }, game: { cols: 3, rows: 3 } };

export const initialNetState = (mode: NetMode = "target"): NetState => ({ mode, corners: [], zone: null, throws: [], game: null });

/** The cell being aimed at now (a single target's only cell, or the game's call), or null when the game is over. */
export function aimCell(s: NetState): GameCell | null {
  if (!s.zone) return null;
  if (s.mode === "game") return s.game?.call ?? null;
  return { col: 0, row: 0 };
}

export function summaryOf(s: NetState): NetSummary {
  return summarise(s.throws.map((t) => t.hit));
}

function callLine(s: NetState): string | null {
  const c = aimCell(s);
  return s.zone && c ? `${cap(cellName(s.zone, c.col, c.row))}.` : null;
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function netStep(s: NetState, e: NetEvent, random: () => number = Math.random): NetStep {
  switch (e.kind) {
    case "mode":
      return { state: initialNetState(e.mode), say: null };
    case "retarget":
      return { state: { ...initialNetState(s.mode) }, say: null };
    case "again": {
      if (!s.zone) return { state: s, say: null };
      const game = s.mode === "game" ? newGame(s.zone, random) : null;
      const next = { ...s, throws: [], game };
      return { state: next, say: callLine(next) };
    }
    case "undo": {
      if (!s.throws.length) return { state: s, say: null };
      // The game's score can't be rewound cheaply and honestly; undo is for the single target.
      if (s.mode === "game") return { state: s, say: null };
      return { state: { ...s, throws: s.throws.slice(0, -1) }, say: null };
    }
    case "tap": {
      if (!s.zone) {
        const corners = [...s.corners, e.point];
        if (corners.length < 2) return { state: { ...s, corners }, say: null };
        const zone = zoneFromCorners(corners[0]!, corners[1]!, { ...ZONE_FOR[s.mode], aspect: e.aspect });
        // Too small to be a target: start the two taps again.
        if (!zone) return { state: { ...s, corners: [] }, say: "Tap two opposite corners." };
        const game = s.mode === "game" ? newGame(zone, random) : null;
        const next: NetState = { ...s, corners: [], zone, game, throws: [] };
        return { state: next, say: s.mode === "game" ? callLine(next) : "Throw." };
      }
      const cell = aimCell(s);
      if (!cell || (s.game && isOver(s.game))) return { state: s, say: null };
      const hit = scoreHit(s.zone, cell.col, cell.row, e.point);
      const game = s.game ? playThrow(s.game, s.zone, hit, random) : null;
      const next: NetState = { ...s, game, throws: [...s.throws, { cell, hit, point: e.point, atMs: e.atMs ?? 0 }] };
      if (game && isOver(game)) return { state: next, say: `Done. ${game.hits} of ${game.rounds}.` };
      const result = hit.hit ? "Hit." : `Miss. ${missWords(hit)}.`;
      return { state: next, say: game ? `${result} ${callLine(next) ?? ""}`.trim() : result };
    }
  }
}
