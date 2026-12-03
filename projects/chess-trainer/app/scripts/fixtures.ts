// Службовий скрипт: з сирих відповідей API Chess.com і готового розбору (analysis/analyze.js) робить
//   1) повну резервну копію застосунку – для скриншотів і ручної перевірки (не для репозиторію);
//   2) невеликі вирізки в tests/fixtures – для автотестів.
//
//   npx tsx scripts/fixtures.ts <тека з g_*.json і stats.json> <тека з out_*.json> <нік> <куди покласти backup.json>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGame } from '../src/core/chesscom';
import { diagnose, scanGame } from '../src/core/scan';
import type { GameRec, PlyEval } from '../src/core/types';

const [, , dataDir, anDir, nick, outFile] = process.argv;
const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.resolve(here, '../tests/fixtures');

const months = fs.readdirSync(dataDir).filter((f) => /^g_.*\.json$/.test(f)).sort();
const rawGames: any[] = months.flatMap((f) => JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8')).games || []);
const analysed: any[] = fs.readdirSync(anDir).filter((f) => /^out_\d+\.json$/.test(f)).flatMap((f) => JSON.parse(fs.readFileSync(path.join(anDir, f), 'utf8')));
const byUrl = new Map(analysed.map((a) => [a.url, a]));

const games: GameRec[] = [];
for (const raw of rawGames) {
  const g = parseGame(raw, nick);
  if (!g) continue;
  const a = byUrl.get(g.url);
  if (a) {
    const evals: PlyEval[] = a.plies.map((p: any) => ({ t: p.t, v: p.v, ms: p.mateSide, best: p.best }));
    g.an = { evals, depth: 10, engine: 'Stockfish 16', at: 0 };
    g.scan = scanGame(g, evals);
  }
  games.push(g);
}
const d = diagnose(games);
console.log(JSON.stringify(d, null, 1));

if (outFile) {
  const stats = JSON.parse(fs.readFileSync(path.join(dataDir, 'stats.json'), 'utf8'));
  const backup = {
    app: 'shlyah-2100', schema: 1, exportedAt: new Date().toISOString(),
    data: {
      kv: [{ key: 'profile', value: { nick, rating: stats.chess_rapid.last.rating, best: stats.chess_rapid.best.rating, tactics: stats.tactics.highest.rating, fetchedAt: Date.now(), archives: [] } }, { key: 'analysisPaused', value: false }],
      games, puzzles: [], progress: [], days: [],
    },
  };
  fs.writeFileSync(outFile, JSON.stringify(backup));
  console.log('backup →', outFile, (fs.statSync(outFile).size / 1024).toFixed(0), 'КБ');
}

// Вирізки для тестів: 8 партій із розбором (нік замінено) і місячний архів із трьох коротких партій.
fs.mkdirSync(FIX, { recursive: true });
const anon = (s: string) => s.replace(new RegExp(nick, 'gi'), 'tester');
const pick = games.filter((g) => g.scan).sort((a, b) => a.moves.length - b.moves.length);
const withBl = pick.filter((g) => g.scan!.blunders.length >= 2).slice(0, 5);
const clean = pick.filter((g) => g.scan!.blunders.length === 0).slice(0, 3);
const slice = [...withBl, ...clean].map((g) => ({
  raw: JSON.parse(anon(JSON.stringify((({ url, pgn, time_control, end_time, time_class, rules, white, black }) => ({ url, pgn, time_control, end_time, time_class, rules, white: { username: white.username, rating: white.rating, result: white.result }, black: { username: black.username, rating: black.rating, result: black.result } }))(rawGames.find((r) => r.url === g.url))))),
  evals: g.an!.evals,
  expect: { blunders: g.scan!.blunders.map((b) => ({ ply: b.ply, san: b.san, type: b.type, ph: b.ph, drop: b.drop })), oppBlunders: g.scan!.oppBlunders, unpunished: g.scan!.unpunished, out: g.scan!.out },
}));
fs.writeFileSync(path.join(FIX, 'analysed-games.json'), JSON.stringify(slice));
const short = slice.slice().sort((a, b) => a.evals.length - b.evals.length).slice(0, 3).map((s) => s.raw);
fs.writeFileSync(path.join(FIX, 'api-month.json'), JSON.stringify({ games: short }));
console.log('fixtures:', slice.length, 'партій,', (fs.statSync(path.join(FIX, 'analysed-games.json')).size / 1024).toFixed(0), 'КБ; місяць:', short.map((s: any) => s.pgn.split('\n\n')[1].split(' ').length).join(','));
