// Перевіряє дебютні лінії рушієм (Stockfish 16, глибина DEPTH) і пише src/data/openings-eval.json.
// Для кожного ходу репертуару: наскільки він гірший за найкращий хід рушія в цій позиції.
// Тест tests/openings.test.ts звіряє цей файл із лініями: змінив лінію – перезапусти скрипт.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';
import { OPENINGS } from '../src/data/openings';
import { startSf, type Line } from './sf-node';

const DEPTH = 20;
const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../src/data/openings-eval.json');
const cp = (l: Line) => (l.t === 'mate' ? (l.v > 0 ? 10000 : -10000) : l.v);

const sf = await startSf(128);
const cache = new Map<string, Line[]>();
const search = async (fen: string) => {
  if (!cache.has(fen)) cache.set(fen, await sf.search(fen, [], DEPTH, 1));
  return cache.get(fen)!;
};
const out: Record<string, { moves: string; final: number; maxLoss: number; worst: string; evals: number[] }> = {};
for (const line of OPENINGS) {
  for (const ch of line.chapters) {
    const c = new Chess();
    let maxLoss = 0;
    let worst = '';
    const evals: number[] = [];
    for (let i = 0; i < ch.moves.length; i++) {
      const mover = c.turn();
      const before = (await search(c.fen()))[0];
      c.move(ch.moves[i].san);
      const after = (await search(c.fen()))[0];
      const white = cp(after) * (c.turn() === 'w' ? 1 : -1);
      evals.push(white);
      // втрата ходу з боку того, хто ходив: найкраща оцінка до ходу мінус оцінка після
      const loss = cp(before) - -cp(after);
      if (i >= ch.start && mover === line.side && !ch.demo && loss > maxLoss) {
        maxLoss = loss;
        worst = `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'}${ch.moves[i].san}`;
      }
    }
    const final = evals[evals.length - 1];
    out[ch.id] = { moves: ch.moves.map((x) => x.san).join(' '), final, maxLoss, worst, evals };
    console.log(ch.id.padEnd(10), 'кінець:', String(final).padStart(5), ' найбільша втрата ходу репертуару:', maxLoss, worst);
  }
}
fs.writeFileSync(OUT, JSON.stringify({ engine: 'Stockfish 16', depth: DEPTH, lines: out }, null, 1) + '\n');
process.exit(0);
