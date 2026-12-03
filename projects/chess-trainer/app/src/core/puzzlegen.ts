import { Chess } from 'chess.js';
import { classifyBlunder } from './classify';
import { phaseOf, winProb } from './evals';
import type { Color, Puzzle } from './types';

/** Рядок рушія: оцінка з боку того, хто ходить, і варіант. */
export interface EngineLine {
  t: 'cp' | 'mate';
  v: number;
  pv: string[];
}

/** Найкращий хід має бути сильнішим за другий щонайменше на стільки (шанс на перемогу, 0…1). */
export const MIN_GAP = 0.15;
/** І сильнішим за хід із партії щонайменше на стільки. */
export const MIN_PLAYED_GAP = 0.15;
/** Мат зараховуємо як однозначний розв'язок, якщо він не довший за стільки ходів, а другий хід мату не дає. Довші мати в задачі не беремо. */
export const MAX_MATE = 4;

export type Reject = 'no-eval' | 'single-move' | 'played-is-best' | 'not-unique' | 'played-ok' | 'long-mate';

export interface PuzzleInput {
  id: string;
  url: string;
  fen: string;
  ply: number;
  playedSan: string;
  /** Два найкращі ходи в позиції (MultiPV 2). */
  top: EngineLine[];
  /** Найкраща відповідь суперника на зіграний хід; null – партія цим ходом закінчилась. */
  reply: EngineLine | null;
  src: Puzzle['src'];
}

const wpMover = (l: EngineLine) => winProb({ t: l.t, v: l.v, ms: 0 });

function sanLine(fen: string, pv: string[], max: number): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const u of pv.slice(0, max)) {
    try {
      out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
    } catch {
      break;
    }
  }
  return out;
}

/**
 * Робить із грубої помилки задачу – якщо в позиції є один явно найсильніший хід.
 * Те саме правило діє і для набору з репозиторію (scripts/verify-puzzles.ts), і для задач, знайдених у браузері.
 */
export function buildPuzzle(x: PuzzleInput): { puzzle: Puzzle } | { reject: Reject } {
  const [b, s] = x.top;
  if (!b || !b.pv.length) return { reject: 'no-eval' };
  const c = new Chess(x.fen);
  if (c.moves().length < 2 || !s) return { reject: 'single-move' };
  const mv = c.move(x.playedSan);
  const playedUci = mv.from + mv.to + (mv.promotion || '');
  const afterFen = c.fen();
  if (b.pv[0] === playedUci) return { reject: 'played-is-best' };
  const wb = wpMover(b);
  const ws = wpMover(s);
  const wPlayed = x.reply ? 1 - wpMover(x.reply) : 1;
  const bestMate = b.t === 'mate' && b.v > 0;
  const secondMate = s.t === 'mate' && s.v > 0;
  if (bestMate && b.v > MAX_MATE) return { reject: 'long-mate' };
  if (!(wb - ws >= MIN_GAP || (bestMate && !secondMate && b.v <= MAX_MATE))) return { reject: 'not-unique' };
  const playedMates = !x.reply || (x.reply.t === 'mate' && x.reply.v < 0);
  if (wb - wPlayed < MIN_PLAYED_GAP && !(bestMate && !playedMates)) return { reject: 'played-ok' };
  const turn = x.fen.split(' ')[1] as Color;
  const sgn = turn === 'w' ? -1 : 1; // оцінка після ходу – з боку суперника; переводимо до білих
  const type = classifyBlunder({
    fenBefore: x.fen, fenAfter: afterFen, playedUci, bestUci: b.pv[0],
    after: x.reply ? { t: x.reply.t, v: x.reply.v * sgn, best: x.reply.pv[0] ?? null } : { t: 'cp', v: 0, best: null },
    me: turn, before: wb, drop: wb - wPlayed,
  });
  const line = sanLine(x.fen, b.pv, 5);
  if (!line.length) return { reject: 'no-eval' };
  const puzzle: Puzzle = {
    id: x.id, fen: x.fen, sol: b.pv[0], solSan: line[0], line,
    played: x.playedSan, playedUci, refute: x.reply ? sanLine(afterFen, x.reply.pv, 3) : [],
    type, ph: phaseOf(x.fen, x.ply), url: x.url, move: Math.floor(x.ply / 2) + 1,
    ...(bestMate ? { mate: b.v } : {}),
    gap: +(wb - ws).toFixed(2), src: x.src,
    be: +wb.toFixed(2), pe: +wPlayed.toFixed(2),
    ...(x.reply && x.reply.t === 'mate' && x.reply.v > 0 ? { oppMate: x.reply.v } : {}),
  };
  return { puzzle };
}
