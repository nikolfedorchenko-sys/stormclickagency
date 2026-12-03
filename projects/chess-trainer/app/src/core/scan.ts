import { Chess } from 'chess.js';
import { classifyBlunder } from './classify';
import { BLUNDER_DROP, UNPUNISHED_DROP, phaseOf, winProbFor } from './evals';
import type { Blunder, BlunderType, Color, GameRec, GameScan, Outcome, Phase, PlyEval } from './types';

export const SCAN_V = 1;

export function outcomeOf(g: Pick<GameRec, 'myRes' | 'opRes'>): Outcome {
  return g.myRes === 'win' ? 'win' : g.opRes === 'win' ? 'loss' : 'draw';
}

export interface Replay {
  fens: string[];
  ucis: string[];
}

/** Відтворює партію: позиція перед кожним півходом і після останнього. */
export function replay(moves: string[]): Replay {
  const c = new Chess();
  const fens = [c.fen()];
  const ucis: string[] = [];
  for (const san of moves) {
    const m = c.move(san);
    ucis.push(m.from + m.to + (m.promotion || ''));
    fens.push(c.fen());
  }
  return { fens, ucis };
}

/** Розбір однієї партії за оцінками рушія. Порядок і пороги – як в analysis/agg.js. */
export function scanGame(g: Pick<GameRec, 'col' | 'myRes' | 'opRes' | 'moves' | 'clk'>, evals: PlyEval[]): GameScan {
  const me: Color = g.col;
  const { fens, ucis } = replay(g.moves);
  const wp = evals.map((e) => winProbFor(e, me));
  const blunders: Blunder[] = [];
  let myMoves = 0;
  let oppBlunders = 0;
  let unpunished = 0;
  let maxAdv = 0;
  for (let i = 0; i < evals.length - 1; i++) {
    const mover: Color = i % 2 === 0 ? 'w' : 'b';
    const before = wp[i];
    const after = wp[i + 1];
    if (mover === me) {
      myMoves++;
      const drop = before - after;
      if (before > maxAdv) maxAdv = before;
      if (drop >= BLUNDER_DROP) {
        const type = classifyBlunder({
          fenBefore: fens[i], fenAfter: fens[i + 1], playedUci: ucis[i], bestUci: evals[i].best,
          after: evals[i + 1], me, before, drop,
        });
        blunders.push({ ply: i, san: g.moves[i], uci: ucis[i], type, ph: phaseOf(fens[i], i), drop: +drop.toFixed(2), fen: fens[i], best: evals[i].best });
      }
    } else if (-(before - after) >= BLUNDER_DROP) {
      oppBlunders++;
      if (i + 2 < evals.length && after - wp[i + 2] >= UNPUNISHED_DROP) unpunished++;
    }
  }
  let clockLeft: number | null = null;
  for (let i = g.clk.length - 1; i >= 0; i--) {
    const mover: Color = i % 2 === 0 ? 'w' : 'b';
    if (mover === me && g.clk[i] != null) {
      clockLeft = g.clk[i];
      break;
    }
  }
  return {
    v: SCAN_V, out: outcomeOf(g), blunders, myMoves, oppBlunders, unpunished, maxAdv,
    after10: wp[Math.min(20, wp.length - 1)], clockLeft, wp: wp.map((x) => +x.toFixed(3)),
  };
}

export interface Diagnosis {
  games: number;
  analysed: number;
  wins: number;
  losses: number;
  draws: number;
  blunders: number;
  perGame: number;
  byType: Record<BlunderType, number>;
  /** Групи, як у брифі. */
  groups: { attack: number; mate: number; tactic: number; missed: number; pos: number };
  byPhase: Record<Phase, number>;
  oppBlunders: number;
  unpunished: number;
  /** Партії, де відомий годинник; з них – де лишилось понад половину часу. */
  clockGames: number;
  clockRich: number;
  timeouts: number;
  after10: Record<Color, { n: number; bad: number }>;
  wonPos: { total: number; conv: number };
}

const baseTime = (tc: string) => parseInt(tc, 10) || 600;

/** Діагноз за всіма партіями: результати – за всіма, решта – лише за розібраними. */
export function diagnose(games: Pick<GameRec, 'myRes' | 'opRes' | 'col' | 'tc' | 'scan'>[]): Diagnosis {
  const d: Diagnosis = {
    games: games.length, analysed: 0, wins: 0, losses: 0, draws: 0, blunders: 0, perGame: 0,
    byType: { hung: 0, loose: 0, mate: 0, take: 0, win: 0, check: 0, tactic: 0, pos: 0 },
    groups: { attack: 0, mate: 0, tactic: 0, missed: 0, pos: 0 },
    byPhase: { op: 0, mid: 0, end: 0 },
    oppBlunders: 0, unpunished: 0, clockGames: 0, clockRich: 0, timeouts: 0,
    after10: { w: { n: 0, bad: 0 }, b: { n: 0, bad: 0 } }, wonPos: { total: 0, conv: 0 },
  };
  for (const g of games) {
    const out = outcomeOf(g);
    if (out === 'win') d.wins++;
    else if (out === 'loss') d.losses++;
    else d.draws++;
    if (g.myRes === 'timeout') d.timeouts++;
    const s = g.scan;
    if (!s) continue;
    d.analysed++;
    for (const b of s.blunders) {
      d.blunders++;
      d.byType[b.type]++;
      d.byPhase[b.ph]++;
    }
    d.oppBlunders += s.oppBlunders;
    d.unpunished += s.unpunished;
    if (s.clockLeft != null) {
      d.clockGames++;
      if (s.clockLeft > baseTime(g.tc) / 2) d.clockRich++;
    }
    d.after10[g.col].n++;
    if (s.after10 < 0.35) d.after10[g.col].bad++;
    if (s.maxAdv >= 0.85) {
      d.wonPos.total++;
      if (out === 'win') d.wonPos.conv++;
    }
  }
  const t = d.byType;
  d.groups = { attack: t.hung + t.loose, mate: t.mate, tactic: t.check + t.tactic, missed: t.take + t.win, pos: t.pos };
  d.perGame = d.analysed ? d.blunders / d.analysed : 0;
  return d;
}
