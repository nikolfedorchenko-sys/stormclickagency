import { Chess, type Move } from 'chess.js';
import { pieceValue } from './evals';
import { PIECE_ACC, lineHtml, sanHtml } from './notation';
import type { Puzzle } from './types';

function plyOf(fen: string): number {
  const p = fen.split(' ');
  return (parseInt(p[5], 10) - 1) * 2 + (p[1] === 'b' ? 1 : 0);
}

interface Threat {
  move: Move;
  gain: number;
  forFree: boolean;
}

/** Найвигідніше просте взяття для сторони, що ходить: фігура без захисту або дорожча за ту, що б'є. */
export function bestCapture(c: Chess): Threat | null {
  let best: Threat | null = null;
  for (const m of c.moves({ verbose: true })) {
    if (!m.captured) continue;
    c.move(m);
    const recapture = c.moves({ verbose: true }).some((r) => r.to === m.to && r.captured);
    c.undo();
    const gain = pieceValue(m.captured) + (m.promotion ? pieceValue(m.promotion) - 1 : 0) - (recapture ? pieceValue(m.piece) : 0);
    if (gain > 0 && (!best || gain > best.gain)) best = { move: m, gain, forFree: !recapture };
  }
  return best;
}

/**
 * Пояснення, чому хід у задачі не годиться. Без рушія: дивимось, що суперник може зробити одразу –
 * мат в один хід або виграш матеріалу простим взяттям. Якщо нічого такого немає – кажемо, що саме проходить повз.
 */
export function explainWrong(p: Puzzle, uci: string): string {
  const c = new Chess(p.fen);
  const ply = plyOf(p.fen);
  let mv: Move;
  try {
    mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return 'Такого ходу в позиції немає.';
  }
  if (uci === p.playedUci && p.refute.length) return `Саме так ти зіграв у партії. ${refuteText(p)}`;
  for (const m of c.moves({ verbose: true })) {
    if (m.san.endsWith('#')) return `Після ${sanHtml(mv.san)} суперник ставить мат: ${lineHtml([m.san], ply + 1)}.`;
  }
  const t = bestCapture(c);
  if (t) {
    const what = PIECE_ACC[t.move.captured!];
    const how = t.forFree ? `забирає ${what}` : `виграє ${what} за ${PIECE_ACC[t.move.piece]}`;
    return `Після ${sanHtml(mv.san)} суперник грає ${lineHtml([t.move.san], ply + 1)} і ${how}.`;
  }
  if (p.mate) return `${sanHtml(mv.san)} нічого не зіває, але тут є форсований мат. Шукай шахи.`;
  const sol = new Chess(p.fen).moves({ verbose: true }).find((m) => m.from + m.to + (m.promotion || '') === p.sol);
  if (sol && sol.captured) return `${sanHtml(mv.san)} проходить повз здобич: у позиції є вигідне взяття.`;
  if (sol && sol.san.includes('+')) return `${sanHtml(mv.san)} – не те. Перевір шахи: один із них сильніший.`;
  return `${sanHtml(mv.san)} одразу нічого не зіває, але й не розв'язує позицію. Є сильніший хід.`;
}

/** Що сталося в партії після зіграного ходу: чим суперник покарав. */
export function refuteText(p: Puzzle): string {
  const ply = plyOf(p.fen);
  if (!p.refute.length) return '';
  const c = new Chess(p.fen);
  c.move(p.played);
  const r = c.move(p.refute[0]);
  const line = lineHtml(p.refute.slice(0, 1), ply + 1);
  if (r.san.endsWith('#')) return `Суперник відповідає ${line} – мат.`;
  if (p.type === 'mate') return `Суперник відповідає ${line}, і далі форсований мат.`;
  if (r.captured) {
    c.undo();
    const t = c.moves({ verbose: true }).find((m) => m.san === r.san)!;
    c.move(t);
    const recapture = c.moves({ verbose: true }).some((x) => x.to === t.to && x.captured);
    const gain = pieceValue(r.captured) - (recapture ? pieceValue(r.piece) : 0);
    if (gain > 0) return `Суперник відповідає ${line} і ${recapture ? 'виграє' : 'забирає'} ${PIECE_ACC[r.captured]}${recapture ? ` за ${PIECE_ACC[r.piece]}` : ''}.`;
    return `Суперник відповідає ${line}, і після розмінів ти лишаєшся в гіршій позиції.`;
  }
  if (p.type === 'take' || p.type === 'win') return `Найсильніша відповідь суперника – ${line}: твоя перевага зникає.`;
  return `Найсильніша відповідь суперника – ${line}: твоя позиція різко гіршає.`;
}

/** Підказка до задачі – що шукати. Розв'язок не видає. */
export function taskText(p: Puzzle): { title: string; text: string } {
  if (p.mate) return { title: 'Знайди мат', text: p.mate === 1 ? 'Тут є мат в один хід.' : `Тут є форсований мат за ${p.mate} ходи.`.replace(/за ([5-9]) ходи/, 'за $1 ходів') };
  const sol = new Chess(p.fen).moves({ verbose: true }).find((m) => m.from + m.to + (m.promotion || '') === p.sol);
  if (sol && sol.captured) return { title: 'Знайди здобич', text: 'У суперника щось під боєм. Знайди, що можна забрати безкарно.' };
  switch (p.type) {
    case 'hung':
    case 'loose':
      return { title: 'Знайди безпечний хід', text: 'Більшість ходів тут щось віддає. Знайди той, після якого в тебе нічого не висить.' };
    case 'mate':
      return { title: 'Знайди захист', text: 'Суперник погрожує матом. Один хід тримає позицію.' };
    case 'take':
    case 'win':
      return { title: 'Знайди найсильніший хід', text: 'Позиція дає більше, ніж здається. Один хід явно сильніший за решту.' };
    default:
      return { title: 'Знайди найсильніший хід', text: 'Суперник готує удар. Один хід явно сильніший за решту.' };
  }
}
