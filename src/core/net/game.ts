/**
 * The net game (issue #64): the coach calls a cell of the zone, you try to hit it. Pure: the random
 * choice comes in as a function, and every move returns a new state, so rounds are testable.
 */
import type { Hit, TargetZone } from "./geometry";

export interface GameCell {
  col: number;
  row: number;
}

export interface NetGame {
  rounds: number;
  /** Throws taken so far. */
  played: number;
  points: number;
  streak: number;
  bestStreak: number;
  hits: number;
  /** The cell called now; null once the game is over. */
  call: GameCell | null;
}

/** 1 point a hit, +1 once three in a row have hit. */
export const STREAK_BONUS_AT = 3;

export const DEFAULT_ROUNDS = 10;

/** Picks a cell, never the same one twice in a row when there is a choice. */
export function pickCell(z: Pick<TargetZone, "cols" | "rows">, last: GameCell | null, random: () => number): GameCell {
  const all: GameCell[] = [];
  for (let row = 0; row < z.rows; row++) for (let col = 0; col < z.cols; col++) all.push({ col, row });
  const choices = all.length > 1 && last ? all.filter((c) => c.col !== last.col || c.row !== last.row) : all;
  return choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))]!;
}

export function newGame(z: Pick<TargetZone, "cols" | "rows">, random: () => number, rounds = DEFAULT_ROUNDS): NetGame {
  return { rounds, played: 0, points: 0, streak: 0, bestStreak: 0, hits: 0, call: pickCell(z, null, random) };
}

export function isOver(g: NetGame): boolean {
  return g.played >= g.rounds;
}

/** Scores the throw against the called cell and calls the next one. */
export function playThrow(g: NetGame, z: Pick<TargetZone, "cols" | "rows">, hit: Pick<Hit, "hit">, random: () => number): NetGame {
  if (isOver(g)) return g;
  const streak = hit.hit ? g.streak + 1 : 0;
  const bonus = hit.hit && streak >= STREAK_BONUS_AT ? 1 : 0;
  const played = g.played + 1;
  return {
    ...g,
    played,
    points: g.points + (hit.hit ? 1 + bonus : 0),
    streak,
    bestStreak: Math.max(g.bestStreak, streak),
    hits: g.hits + (hit.hit ? 1 : 0),
    call: played >= g.rounds ? null : pickCell(z, g.call, random),
  };
}
