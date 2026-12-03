import type { Color, Phase, PlyEval } from './types';

/** Шанс білих на перемогу (0…1) з оцінки рушія. Формула та сама, що в analysis/agg.js. */
export function winProb(e: Pick<PlyEval, 't' | 'v' | 'ms'>): number {
  if (e.t === 'mate') {
    if (e.v === 0) return e.ms > 0 ? 1 : 0;
    return e.v > 0 ? 1 : 0;
  }
  return 1 / (1 + Math.exp(-0.00368208 * e.v));
}

export function winProbFor(e: Pick<PlyEval, 't' | 'v' | 'ms'>, me: Color): number {
  const w = winProb(e);
  return me === 'w' ? w : 1 - w;
}

/** Груба помилка – падіння шансу на перемогу щонайменше на 20 відсоткових пунктів. */
export const BLUNDER_DROP = 0.2;
/** Суперник помилився, а я не покарав: мій шанс після відповіді впав на 15 пунктів. */
export const UNPUNISHED_DROP = 0.15;

const VAL: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function pieceValue(p: string): number {
  return VAL[p.toLowerCase()] ?? 0;
}

/** Фаза партії за матеріалом на дошці і номером півходу (нумерація з нуля). */
export function phaseOf(fen: string, ply: number): Phase {
  const board = fen.split(' ')[0];
  let m = 0;
  let q = 0;
  for (const ch of board) {
    const l = ch.toLowerCase();
    if ('nbrq'.includes(l)) {
      m += VAL[l];
      if (l === 'q') q++;
    }
  }
  if (ply < 20 && m >= 56) return 'op';
  if (m <= 26 || (q === 0 && m <= 32)) return 'end';
  return 'mid';
}
