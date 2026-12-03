import { Chess, type Move } from 'chess.js';
import { pieceValue } from './evals';
import { PIECE_ACC, lineHtml, sanHtml } from './notation';
import { plural } from './plan';
import type { Puzzle } from './types';

function plyOf(fen: string): number {
  const p = fen.split(' ');
  return (parseInt(p[5], 10) - 1) * 2 + (p[1] === 'b' ? 1 : 0);
}

/** Чи позиція з партії самого гравця (а не навчальний приклад). */
export const isMine = (p: Pick<Puzzle, 'src'>) => p.src !== 'neutral';

interface Capture {
  move: Move;
  /** Скільки матеріалу дає взяття: взята фігура мінус та, що б'є, якщо її можна забрати у відповідь. */
  gain: number;
  forFree: boolean;
}

/** Оцінка одного взяття. c – позиція, де цей хід можливий. */
export function captureGain(c: Chess, m: Move): Capture {
  c.move(m);
  const recapture = c.moves({ verbose: true }).some((r) => r.to === m.to && r.captured);
  c.undo();
  const gain = pieceValue(m.captured || '') + (m.promotion ? pieceValue(m.promotion) - 1 : 0) - (recapture ? pieceValue(m.piece) : 0);
  return { move: m, gain, forFree: !recapture };
}

/** Найвигідніше просте взяття для сторони, що ходить: фігура без захисту або дорожча за ту, що б'є. */
export function bestCapture(c: Chess): Capture | null {
  let best: Capture | null = null;
  for (const m of c.moves({ verbose: true })) {
    if (!m.captured) continue;
    const t = captureGain(c, m);
    if (t.gain > 0 && (!best || t.gain > best.gain)) best = t;
  }
  return best;
}

const sameCapture = (a: Move, b: Move) => a.from === b.from && a.to === b.to && a.captured === b.captured;

/**
 * Чистий виграш матеріалу суперником після мого ходу mv: його взяття мінус те, що щойно взяв я.
 * Взяття, яке було б можливе й після розв'язку задачі, причиною не вважаємо.
 * only – перевірити лише цю відповідь (SAN), а не шукати найвигіднішу.
 */
export function netLoss(p: Pick<Puzzle, 'fen' | 'sol'>, mv: Move, only?: string): Capture | null {
  const c = new Chess(p.fen);
  c.move(mv);
  const mine = pieceValue(mv.captured || '') + (mv.promotion ? pieceValue(mv.promotion) - 1 : 0);
  const afterSol = new Chess(p.fen);
  let solCaps: Move[] = [];
  try {
    afterSol.move({ from: p.sol.slice(0, 2), to: p.sol.slice(2, 4), promotion: p.sol[4] });
    solCaps = afterSol.moves({ verbose: true }).filter((m) => m.captured && captureGain(afterSol, m).gain > 0);
  } catch {
    solCaps = [];
  }
  let best: Capture | null = null;
  for (const m of c.moves({ verbose: true })) {
    if (!m.captured || (only && m.san !== only)) continue;
    if (solCaps.some((s) => sameCapture(s, m))) continue;
    const t = captureGain(c, m);
    const net = t.gain - mine;
    if (net > 0 && (!best || net > best.gain)) best = { move: m, gain: net, forFree: t.forFree && mine === 0 };
  }
  return best;
}

const takes = (t: Capture) => (t.forFree ? `забирає ${PIECE_ACC[t.move.captured!]}` : `виграє матеріал: бере ${PIECE_ACC[t.move.captured!]}`);

const mateIn = (n: number) => `мат за ${n} ${plural(n, 'хід', 'ходи', 'ходів')}`;

/** Пояснення за відповіддю рушія, порахованою наперед (вшитий набір і навчальні приклади). */
function fromEngine(p: Puzzle, mv: Move, w: [string, number, number?]): string {
  const [reply, wpc, mate] = w;
  const ply = plyOf(p.fen);
  const x = sanHtml(mv.san);
  const r = reply ? lineHtml([reply], ply + 1) : '';
  const wp = wpc / 100;
  const be = p.be ?? 1;
  if (mate) return r ? `Після ${x} суперник грає ${r}, і далі форсований ${mateIn(mate)}.` : `Після ${x} суперник ставить ${mateIn(mate)}.`;
  if (wp >= 0.75) return p.mate ? `${x} теж виграє, але тут є ${mateIn(p.mate)} – шукай його.` : `Після ${x} перевага лишається, але є хід значно сильніший.`;
  if (!r) return `${x} слабше: є хід значно сильніший.`;
  const loss = netLoss(p, mv, reply);
  if (loss) return `Після ${x} суперник грає ${r} і ${takes(loss)}.${wp >= 0.55 ? ' Перевага ще є, але вже менша.' : ''}`;
  if (wp >= 0.55) return `Після ${x} суперник грає ${r}, і від переваги лишається менше.`;
  if (wp >= 0.45) return be >= 0.7 ? `Після ${x} суперник грає ${r}, і перевага зникає.` : `Після ${x} суперник грає ${r} – позиція рівна, а можна було більше.`;
  if (wp >= 0.25) return `Після ${x} суперник грає ${r}, і перевага переходить до нього.`;
  return `Після ${x} суперник грає ${r}, і позиція стає важкою.`;
}

/**
 * Пояснення, чому хід у задачі не годиться.
 * Для вшитого набору відповіді на хибні ходи пораховано рушієм наперед (p.wrong).
 * Для задач, знайдених у браузері, рушія під рукою немає: дивимось мат в один хід і чистий виграш матеріалу,
 * а коли цього немає – формулюємо обережно, без тверджень про оцінку.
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
  if (uci === p.playedUci && p.refute.length) return `${isMine(p) ? 'Саме так ти зіграв у партії.' : 'Це і є той хід, що помиляється.'} ${refuteText(p)}`;
  for (const m of c.moves({ verbose: true })) {
    if (m.san.endsWith('#')) return `Після ${sanHtml(mv.san)} суперник ставить мат: ${lineHtml([m.san], ply + 1)}.`;
  }
  const w = p.wrong?.[uci];
  if (w) return fromEngine(p, mv, w);
  // у задачі на мат причина одна – мат пропущено; про матеріал не говоримо, бо оцінки ходу в нас немає
  if (p.mate) return `${sanHtml(mv.san)} – не те: тут є форсований ${mateIn(p.mate)}. Шукай шахи.`;
  const t = netLoss(p, mv);
  if (t) return `Після ${sanHtml(mv.san)} суперник може зіграти ${lineHtml([t.move.san], ply + 1)} – і ${takes(t)}.`;
  const sol = new Chess(p.fen).moves({ verbose: true }).find((m) => m.from + m.to + (m.promotion || '') === p.sol);
  if (sol && sol.captured) return `${sanHtml(mv.san)} проходить повз взяття: у позиції є хід сильніший.`;
  if (sol && sol.san.includes('+')) return `${sanHtml(mv.san)} – не те. Перевір шахи: один із них сильніший.`;
  return `${sanHtml(mv.san)} – не найсильніший хід. Перевір шахи, взяття і загрози суперника.`;
}

/** Що відбувається після ходу з партії: чим відповідає суперник і чого це коштує – за оцінкою рушія (p.pe). */
export function refuteText(p: Puzzle): string {
  const ply = plyOf(p.fen);
  if (!p.refute.length) return '';
  const c = new Chess(p.fen);
  const pm = c.move(p.played);
  const r = c.move(p.refute[0]);
  const line = lineHtml(p.refute.slice(0, 1), ply + 1);
  if (r.san.endsWith('#')) return `Суперник відповідає ${line} – мат.`;
  if (p.oppMate) return `Суперник відповідає ${line}, і далі форсований ${mateIn(p.oppMate)}.`;
  if (p.type === 'mate' && p.pe === undefined) return `Суперник відповідає ${line}, і далі форсований мат.`;
  const loss = netLoss(p, pm, r.san);
  const lead = loss ? `Суперник відповідає ${line} і ${takes(loss)}.` : '';
  const pe = p.pe;
  if (pe !== undefined && pe >= 0.75) {
    const tail = p.mate ? `Позиція лишилась виграною, але тут був ${mateIn(p.mate)}.` : 'Позиція лишилась виграною, але найсильніший хід давав значно більше.';
    return `${lead || `Найсильніша відповідь суперника – ${line}.`} ${tail}`;
  }
  if (lead) return lead;
  if (pe === undefined) return `Найсильніша відповідь суперника – ${line}.`;
  if (pe >= 0.55 && p.mate) return `Найсильніша відповідь суперника – ${line}. Перевага лишилась, але тут був ${mateIn(p.mate)}.`;
  if (pe >= 0.55) return `Найсильніша відповідь суперника – ${line}: від переваги лишається менше.`;
  if (pe >= 0.45) return (p.be ?? 1) >= 0.7 ? `Найсильніша відповідь суперника – ${line}: перевага зникає.` : `Найсильніша відповідь суперника – ${line}: позиція рівна, а можна було більше.`;
  if (pe >= 0.25) return `Найсильніша відповідь суперника – ${line}: перевага переходить до нього.`;
  return `Найсильніша відповідь суперника – ${line}: позиція стає важкою.`;
}

/** Підказка до задачі – що шукати. Розв'язок не видає. */
export function taskText(p: Puzzle): { title: string; text: string } {
  if (p.mate) return { title: 'Знайди мат', text: p.mate === 1 ? 'Тут є мат в один хід.' : `Тут є форсований ${mateIn(p.mate)}.` };
  const c = new Chess(p.fen);
  const sol = c.moves({ verbose: true }).find((m) => m.from + m.to + (m.promotion || '') === p.sol);
  if (sol && sol.captured) {
    const g = captureGain(c, sol);
    if (g.gain > 0) return { title: 'Знайди здобич', text: g.forFree ? 'У суперника щось під боєм. Знайди, що можна забрати безкарно.' : 'У суперника щось під боєм. Знайди вигідне взяття.' };
    return { title: 'Знайди найсильніший хід', text: 'Тут є сильне взяття. Порахуй, що лишиться на дошці після розмінів.' };
  }
  switch (p.type) {
    case 'hung':
    case 'loose':
      return { title: 'Знайди безпечний хід', text: 'Один із природних ходів тут щось віддає. Знайди найсильніший – після якого в тебе нічого не висить.' };
    case 'mate':
      return { title: 'Не пропусти мат', text: 'Один із природних ходів тут пускає суперника до короля. Знайди найсильніший хід, після якого мату немає.' };
    case 'take':
    case 'win':
      return { title: 'Знайди найсильніший хід', text: 'Позиція дає більше, ніж здається. Один хід явно сильніший за решту.' };
    default:
      return { title: 'Знайди найсильніший хід', text: 'Один хід тут явно сильніший за решту. Перевір шахи, взяття і загрози.' };
  }
}
