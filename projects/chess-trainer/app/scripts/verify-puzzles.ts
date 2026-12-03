// Перевіряє позиції з analysis/examples.json глибшим розбором і збирає набір задач.
//
//   npx tsx scripts/verify-puzzles.ts raw <shard> <nshards>   – порахувати сирі дані (можна кількома процесами)
//   npx tsx scripts/verify-puzzles.ts select                  – відібрати задачі й записати src/data/puzzles.json
//
// Для кожної позиції: два найкращі ходи (MultiPV 2) на глибині DEPTH і окремо хід, зіграний у партії.
// Критерії відбору – у src/core/puzzlegen.ts (ті самі діють для задач, знайдених у браузері).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { startSf, type Line } from './sf-node';
import { winProb } from '../src/core/evals';
import { MIN_GAP, buildPuzzle } from '../src/core/puzzlegen';
import type { Puzzle } from '../src/core/types';

export const DEPTH = 20;

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(here, '../../analysis/examples.json');
const CACHE = path.resolve(here, '.cache');
const OUT = path.resolve(here, '../src/data/puzzles.json');

interface Example { url: string; move: number; san: string; type: string; ph: string; drop: number; fen: string; best: string }
interface Raw { ex: Example; legal: number; top: Line[]; playedUci: string; reply: Line | null; afterFen: string }

const uciOf = (m: { from: string; to: string; promotion?: string }) => m.from + m.to + (m.promotion || '');

async function raw(shard: number, n: number) {
  const ex: Example[] = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const sf = await startSf(128);
  const out: Raw[] = [];
  for (let i = shard; i < ex.length; i += n) {
    const e = ex[i];
    const c = new Chess(e.fen);
    const legal = c.moves().length;
    const mv = c.move(e.san);
    const playedUci = uciOf(mv);
    const afterFen = c.fen();
    const top = await sf.search(e.fen, [], DEPTH, 2);
    const reply = c.isGameOver() ? null : (await sf.search(afterFen, [], DEPTH - 1, 1))[0];
    out.push({ ex: e, legal, top, playedUci, reply, afterFen });
    console.error(`${shard}: ${out.length}`);
  }
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(path.join(CACHE, `raw-${shard}.json`), JSON.stringify(out));
  process.exit(0);
}

const REASON: Record<string, string> = {
  'no-eval': 'немає оцінки', 'single-move': 'єдиний можливий хід', 'played-is-best': 'на глибині хід із партії виявився найкращим',
  'not-unique': 'другий хід майже такий самий сильний', 'played-ok': 'хід із партії на глибині не такий уже й поганий',
};

function select() {
  const all: Raw[] = fs.readdirSync(CACHE).filter((f) => /^raw-\d+\.json$/.test(f)).flatMap((f) => JSON.parse(fs.readFileSync(path.join(CACHE, f), 'utf8')));
  const why: Record<string, number> = {};
  const puzzles: Puzzle[] = [];
  const seen = new Set<string>();
  for (const r of all) {
    const e = r.ex;
    const turn = e.fen.split(' ')[1];
    const ply = (e.move - 1) * 2 + (turn === 'b' ? 1 : 0);
    const id = `${e.url.split('/').pop()}:${ply}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const res = buildPuzzle({ id, url: e.url, fen: e.fen, ply, playedSan: e.san, top: r.top, reply: r.reply, src: 'bundled' });
    if ('reject' in res) why[REASON[res.reject]] = (why[REASON[res.reject]] || 0) + 1;
    else puzzles.push(res.puzzle);
  }
  puzzles.sort((a, b) => a.id.localeCompare(b.id));
  fs.writeFileSync(OUT, JSON.stringify(puzzles).replace(/\},\{/g, '},\n{') + '\n');
  const byType: Record<string, number> = {};
  for (const p of puzzles) byType[p.type] = (byType[p.type] || 0) + 1;
  console.log(`Позицій: ${all.length}. У набір пройшло: ${puzzles.length}. Глибина ${DEPTH}, поріг ${MIN_GAP}.`);
  console.log('Відсіяно:', why);
  console.log('За типами:', byType);
  const wpMover = (l: Line) => winProb({ t: l.t, v: l.v, ms: 0 });
  const gaps = all.filter((r) => r.top[1]).map((r) => wpMover(r.top[0]) - wpMover(r.top[1]));
  for (const t of [0.05, 0.1, 0.15, 0.2, 0.3]) console.log(`розрив ≥ ${t}: ${gaps.filter((g) => g >= t).length}`);
}

const [, , cmd, a, b] = process.argv;
if (cmd === 'raw') raw(+(a || 0), +(b || 1));
else if (cmd === 'select') select();
else if (process.argv[1] && process.argv[1].endsWith('verify-puzzles.ts')) { console.error('Команда: raw <shard> <nshards> | select'); process.exit(1); }
