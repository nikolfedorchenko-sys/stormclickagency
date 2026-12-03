import { Chess } from 'chess.js';
import { pieceValue } from './evals';
import { netLoss } from './explain';
import type { Puzzle } from './types';

export const LESSON_EXAMPLES = 7;
/** Якщо власних прикладів менше, добираємо навчальними до цієї кількості. */
export const LESSON_MIN = 6;

/** Чи виграє суперник матеріал першим ходом спростування – з урахуванням того, що взяв сам хід із партії. */
function refuteWinsMaterial(p: Puzzle): boolean {
  if (!p.refute.length) return false;
  const c = new Chess(p.fen);
  // чистий виграш: взяття суперника мінус те, що хід із партії взяв сам
  return !!netLoss(p, c.move(p.played), p.refute[0]);
}

/** Приклади до уроку: позиції, де після ходу з партії суперник одним взяттям виграє матеріал. Зівки – першими, далі за виразністю. */
export function lessonExamples(puzzles: Puzzle[], n = LESSON_EXAMPLES): Puzzle[] {
  return puzzles
    .filter((p) => p.type !== 'take' && p.type !== 'win' && p.type !== 'mate' && !p.mate && refuteWinsMaterial(p))
    .sort((a, b) => Number(isZ(b)) - Number(isZ(a)) || b.gap - a.gap || a.id.localeCompare(b.id))
    .slice(0, n);
}

const isZ = (p: Puzzle) => p.type === 'hung' || p.type === 'loose';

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
