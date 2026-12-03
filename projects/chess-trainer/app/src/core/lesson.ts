import { Chess } from 'chess.js';
import { pieceValue } from './evals';
import type { Puzzle } from './types';

export const LESSON_EXAMPLES = 7;

/** Чи виграє суперник матеріал першим ходом спростування (взяття без рівноцінної відплати). */
function refuteWinsMaterial(p: Puzzle): boolean {
  if (!p.refute.length) return false;
  const c = new Chess(p.fen);
  c.move(p.played);
  const r = c.move(p.refute[0]);
  if (!r.captured) return false;
  const recapture = c.moves({ verbose: true }).some((x) => x.to === r.to && x.captured);
  return pieceValue(r.captured) - (recapture ? pieceValue(r.piece) : 0) > 0;
}

/** Приклади до уроку: позиції, де хід у партії просто віддав матеріал. Найвиразніші – першими. */
export function lessonExamples(puzzles: Puzzle[], n = LESSON_EXAMPLES): Puzzle[] {
  return puzzles
    .filter((p) => (p.type === 'hung' || p.type === 'loose') && !p.mate && refuteWinsMaterial(p))
    .sort((a, b) => b.gap - a.gap || a.id.localeCompare(b.id))
    .slice(0, n);
}

/** Чи карає хід суперника помилку з партії: той самий хід, взяття тієї самої фігури або мат. */
export function isRefutation(p: Puzzle, uci: string): boolean {
  const c = new Chess(p.fen);
  c.move(p.played);
  const moves = c.moves({ verbose: true });
  const mv = moves.find((m) => m.from + m.to + (m.promotion || '') === uci);
  if (!mv) return false;
  if (mv.san === p.refute[0] || mv.san.endsWith('#')) return true;
  const best = moves.find((m) => m.san === p.refute[0]);
  return !!best && !!best.captured && !!mv.captured && mv.to === best.to && pieceValue(mv.piece) <= pieceValue(best.piece);
}
