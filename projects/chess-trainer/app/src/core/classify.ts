import { Chess } from 'chess.js';
import type { BlunderType, Color, PlyEval } from './types';

export interface ClassifyInput {
  /** Позиція перед моїм ходом. */
  fenBefore: string;
  /** Позиція після мого ходу. */
  fenAfter: string;
  playedUci: string;
  /** Найкращий хід рушія в позиції перед ходом. */
  bestUci: string | null;
  /** Оцінка позиції після мого ходу (з боку білих) і найкраща відповідь суперника. */
  after: Pick<PlyEval, 't' | 'v' | 'best'>;
  me: Color;
  /** Мій шанс на перемогу перед ходом і його падіння. */
  before: number;
  drop: number;
}

const uciOf = (m: { from: string; to: string; promotion?: string }) => m.from + m.to + (m.promotion || '');

/** Тип грубої помилки. Логіка перенесена з analysis/agg.js без змін. */
export function classifyBlunder(x: ClassifyInput): BlunderType {
  const n = x.after;
  if (n.t === 'mate' && ((x.me === 'w' && n.v < 0) || (x.me === 'b' && n.v > 0))) return 'mate';
  if (!n.best) return 'pos';
  const reply = new Chess(x.fenAfter).moves({ verbose: true }).find((m) => uciOf(m) === n.best);
  if (reply && reply.captured) {
    return reply.to === x.playedUci.slice(2, 4) ? 'hung' : 'loose';
  }
  if (x.bestUci && x.bestUci !== x.playedUci) {
    const bm = new Chess(x.fenBefore).moves({ verbose: true }).find((m) => uciOf(m) === x.bestUci);
    if (bm && (bm.captured || (x.before > 0.75 && x.drop > 0.25))) return bm.captured ? 'take' : 'win';
    if (reply && reply.san.includes('+')) return 'check';
    return 'tactic';
  }
  return 'pos';
}
