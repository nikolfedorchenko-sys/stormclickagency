// Навчальні приклади до уроку «Перевірка перед ходом» для тих, у кого ще немає власних розібраних партій.
// Це відомі дебютні пастки й типові зівки: природний хід одразу віддає матеріал простим взяттям.
// Кожен приклад перевіряється Stockfish 16: хід справді грубо помиляється, відповідь справді виграє матеріал.
//
//   npx tsx scripts/verify-lesson.ts   – перевірити й записати src/data/lesson-neutral.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { classifyBlunder } from '../src/core/classify';
import { phaseOf, winProb } from '../src/core/evals';
import { lessonExamples } from '../src/core/lesson';
import type { Color, Puzzle } from '../src/core/types';
import { startSf, type Line } from './sf-node';
import { wrongMoves } from './verify-puzzles';

const DEPTH = 18;
/** Хід зараховуємо нарівні з найкращим, якщо він гірший не більше ніж на стільки (шанс на перемогу). */
const ALT_GAP = 0.1;
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/data/lesson-neutral.json');

interface Cand { id: string; moves: string; bad: string; intro: string }

const CANDS: Cand[] = [
  { id: 'n-ng5', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 d6', bad: 'Ng5', intro: 'Італійська партія. Білі хочуть напасти на f7 і стрибають конем уперед.' },
  { id: 'n-g6', moves: 'e4 e5 Qh5', bad: 'g6', intro: 'Білі рано вивели ферзя. Чорні женуть його пішаком.' },
  { id: 'n-h6', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5', bad: 'h6', intro: 'Захист двох коней. Чорні проганяють коня пішаком.' },
  { id: 'n-nxd5', moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5', bad: 'Nxd5', intro: 'Ферзевий гамбіт. Кінь f6 зв\'язаний, і білі беруть пішака d5.' },
  { id: 'n-nxb5', moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 Re1 Nd6 Nxe5', bad: 'Nxb5', intro: 'Іспанська партія. Слон b5 під боєм, і чорні його забирають.' },
  { id: 'n-kf8', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+ Bd2 Nxe4 Bxb4 Nxb4 Bxf7+ Kxf7 Qb3+', bad: 'Kf8', intro: 'Італійська партія. Чорним шах, і король просто відходить.' },
  { id: 'n-nh4', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 d6 d4 exd4 cxd4 Bb6', bad: 'Nh4', intro: 'Італійська партія. Білі переводять коня на край дошки.' },
  { id: 'n-qg4', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 d3 d6 Nc3', bad: 'Qg5', intro: 'Італійська партія. Чорні виводять ферзя для атаки.' },
];

const wpm = (l: Line) => winProb({ t: l.t, v: l.v, ms: 0 });
const uciOf = (m: { from: string; to: string; promotion?: string }) => m.from + m.to + (m.promotion || '');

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

const sf = await startSf(128);
const out: (Puzzle & { intro: string })[] = [];
for (const cd of CANDS) {
  const c = new Chess();
  for (const s of cd.moves.split(' ')) c.move(s);
  const fen = c.fen();
  const ply = c.history().length;
  const turn = c.turn() as Color;
  const [best] = await sf.search(fen, [], DEPTH, 1);
  const mv = c.move(cd.bad);
  const afterFen = c.fen();
  const [reply] = await sf.search(afterFen, [], DEPTH, 1);
  const wb = wpm(best);
  const wPlayed = 1 - wpm(reply);
  const wrong = await wrongMoves(sf, fen, best.pv[0]);
  const alt = Object.entries(wrong).filter(([, w]) => wb - w[1] / 100 < ALT_GAP).map(([u]) => u);
  for (const u of alt) delete wrong[u];
  const sgn = turn === 'w' ? -1 : 1;
  const type = classifyBlunder({
    fenBefore: fen, fenAfter: afterFen, playedUci: uciOf(mv), bestUci: best.pv[0],
    after: { t: reply.t, v: reply.v * sgn, best: reply.pv[0] ?? null }, me: turn, before: wb, drop: wb - wPlayed,
  });
  const line = sanLine(fen, best.pv, 4);
  const p: Puzzle & { intro: string } = {
    id: cd.id, fen, sol: best.pv[0], solSan: line[0], line, played: cd.bad, playedUci: uciOf(mv),
    refute: sanLine(afterFen, reply.pv, 3), type, ph: phaseOf(fen, ply), url: '', move: Math.floor(ply / 2) + 1,
    gap: 0, src: 'neutral', be: +wb.toFixed(2), pe: +wPlayed.toFixed(2),
    ...(reply.t === 'mate' && reply.v > 0 ? { oppMate: reply.v } : {}), alt, wrong, intro: cd.intro,
  };
  const fits = lessonExamples([{ ...p, gap: 1 }], 1).length === 1;
  console.log(`${cd.id}: ${cd.bad} → ${p.refute.join(' ')} | до ${p.be} після ${p.pe} | тип ${type} | найкраще ${p.solSan}, нарівні ще ${alt.length} | ${fits && wb - wPlayed >= 0.2 ? 'ПІДХОДИТЬ' : 'ні'}`);
  if (fits && wb - wPlayed >= 0.2) out.push(p);
}
fs.writeFileSync(OUT, JSON.stringify(out).replace(/\},\{"id"/g, '},\n{"id"') + '\n');
console.log(`Записано прикладів: ${out.length}`);
process.exit(0);
