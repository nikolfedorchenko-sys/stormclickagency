// Розбір партій у фоні: черга (спершу найновіші), прогрес, пауза, продовження після перезавантаження.
// Кожна розібрана партія одразу зберігається, тож перерваний розбір втрачає щонайбільше одну партію.
import { Chess } from 'chess.js';
import { buildPuzzle } from '../core/puzzlegen';
import { SCAN_V, replay, scanGame } from '../core/scan';
import type { GameRec, PlyEval, Puzzle } from '../core/types';
import { getAll, kvGet, kvSet, putMany, putOne } from '../db/db';
import { ENGINE_NAME, Engine } from './engine';

export const ANALYSIS_DEPTH = 12;
/** Глибина перевірки помилки перед тим, як зробити з неї задачу (два найкращі ходи). */
export const PUZZLE_DEPTH = 16;

export type AnalyzerStatus = 'idle' | 'starting' | 'running' | 'paused' | 'error';

export interface AnalyzerState {
  status: AnalyzerStatus;
  /** Скільки партій розібрано в цьому запуску і скільки було в черзі на старті. */
  done: number;
  total: number;
  currentId: string | null;
  /** Частка поточної партії, 0…1. */
  part: number;
}

type Listener = (s: AnalyzerState, finishedGame?: GameRec, puzzles?: Puzzle[]) => void;

function terminalEval(c: Chess): PlyEval | null {
  if (c.isCheckmate()) return { t: 'mate', v: 0, ms: c.turn() === 'w' ? -1 : 1, best: null };
  if (c.isDraw() || c.isStalemate()) return { t: 'cp', v: 0, ms: 0, best: null };
  return null;
}

class Analyzer {
  state: AnalyzerState = { status: 'idle', done: 0, total: 0, currentId: null, part: 0 };
  private listeners = new Set<Listener>();
  private engine: Engine | null = null;
  private queue: GameRec[] = [];
  private runId = 0;
  private first: string | null = null;
  /** Оцінки дебютних позицій повторюються з партії в партію – рахуємо їх один раз. */
  private cache = new Map<string, PlyEval>();
  /** Позиції, для яких задача вже є у вшитому наборі, – їх не перераховуємо. */
  skipIds = new Set<string>();

  on(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private set(p: Partial<AnalyzerState>, g?: GameRec, puzzles?: Puzzle[]): void {
    this.state = { ...this.state, ...p };
    for (const l of this.listeners) l(this.state, g, puzzles);
  }

  /** Після запуску застосунку: продовжити розбір, якщо він не стоїть на паузі. */
  async autoResume(): Promise<void> {
    if (await kvGet<boolean>('analysisPaused')) {
      const left = (await getAll('games')).filter((g) => !g.scan || g.scan.v !== SCAN_V).length;
      if (left) this.set({ status: 'paused', done: 0, total: left });
      return;
    }
    await this.start();
  }

  /** Поставити партію першою в черзі. */
  prioritize(id: string): void {
    this.first = id;
    const i = this.queue.findIndex((g) => g.id === id);
    if (i > 0) this.queue.unshift(...this.queue.splice(i, 1));
  }

  /** Зупинити розбір без позначки «пауза» – коли міняється гравець або дані. */
  async stop(): Promise<void> {
    this.runId++;
    this.engine?.quit();
    this.engine = null;
    this.queue = [];
    this.set({ status: 'idle', done: 0, total: 0, currentId: null, part: 0 });
  }

  async pause(): Promise<void> {
    this.runId++;
    this.engine?.quit();
    this.engine = null;
    await kvSet('analysisPaused', true);
    this.set({ status: 'paused', total: this.state.total - this.state.done, done: 0, currentId: null, part: 0 });
  }

  private async pending(): Promise<GameRec[]> {
    return (await getAll('games')).filter((g) => !g.scan || g.scan.v !== SCAN_V).sort((a, b) => b.end - a.end);
  }

  /**
   * Запустити або продовжити розбір. Якщо він уже йде – лише дочитує чергу: нові партії стають у неї на ходу.
   */
  async start(): Promise<void> {
    await kvSet('analysisPaused', false);
    if (this.state.status === 'running' || this.state.status === 'starting') {
      const cur = this.state.currentId;
      const have = new Set(this.queue.map((g) => g.id));
      const add = (await this.pending()).filter((g) => g.id !== cur && !have.has(g.id));
      if (add.length) {
        this.queue = [...this.queue, ...add].sort((a, b) => b.end - a.end);
        if (this.first) this.prioritize(this.first);
        this.set({ total: this.state.total + add.length });
      }
      return;
    }
    const run = ++this.runId;
    this.queue = await this.pending();
    if (this.first) this.prioritize(this.first);
    if (!this.queue.length) {
      this.set({ status: 'idle', done: 0, total: 0, currentId: null, part: 0 });
      return;
    }
    this.set({ status: 'starting', done: 0, total: this.queue.length, currentId: null, part: 0 });
    try {
      this.engine = await Engine.start();
      if (run !== this.runId) {
        this.engine.quit();
        return;
      }
      this.set({ status: 'running' });
      const tried = new Set<string>();
      while (run === this.runId) {
        if (!this.queue.length) {
          // поки йшов розбір, могли з'явитись нові партії – дочитуємо, щоб нічого не лишилось «у черзі» назавжди
          const more = (await this.pending()).filter((g) => !tried.has(g.id));
          if (run !== this.runId) return;
          if (!more.length) break;
          this.queue = more;
          this.set({ total: this.state.total + more.length });
        }
        const g = this.queue.shift()!;
        tried.add(g.id);
        this.set({ currentId: g.id, part: 0 });
        const puzzles = await this.analyse(g, run);
        if (run !== this.runId) return;
        await putOne('games', g);
        await putMany('puzzles', puzzles);
        this.set({ done: this.state.done + 1, part: 0 }, g, puzzles);
      }
      if (run !== this.runId) return;
      this.engine?.quit();
      this.engine = null;
      this.set({ status: 'idle', currentId: null });
    } catch {
      if (run !== this.runId) return;
      this.engine?.quit();
      this.engine = null;
      this.set({ status: 'error', currentId: null, part: 0 });
    }
  }

  private async evalFen(fen: string, c: Chess, ply: number): Promise<PlyEval> {
    const term = terminalEval(c);
    if (term) return term;
    const key = ply < 16 ? fen.split(' ').slice(0, 4).join(' ') : '';
    const hit = key && this.cache.get(key);
    if (hit) return hit;
    const [l] = await this.engine!.search(fen, ANALYSIS_DEPTH);
    const sgn = c.turn() === 'w' ? 1 : -1;
    const e: PlyEval = l ? { t: l.t, v: l.v * sgn, ms: 0, best: l.pv[0] ?? null } : { t: 'cp', v: 0, ms: 0, best: null };
    if (key) this.cache.set(key, e);
    return e;
  }

  /** Оцінює всі позиції партії, записує розбір у g і повертає задачі з її грубих помилок. */
  private async analyse(g: GameRec, run: number): Promise<Puzzle[]> {
    const { fens } = replay(g.moves);
    const evals: PlyEval[] = [];
    for (let i = 0; i < fens.length; i++) {
      if (run !== this.runId) return [];
      evals.push(await this.evalFen(fens[i], new Chess(fens[i]), i));
      if (i % 8 === 7) this.set({ part: (i + 1) / fens.length });
    }
    const scan = scanGame(g, evals);
    const puzzles: Puzzle[] = [];
    for (const b of scan.blunders) {
      if (run !== this.runId) return [];
      const id = `${g.id}:${b.ply}`;
      if (this.skipIds.has(id)) continue;
      const top = await this.engine!.search(b.fen, PUZZLE_DEPTH, 2);
      const after = new Chess(fens[b.ply + 1]);
      const reply = after.isGameOver() ? null : (await this.engine!.search(fens[b.ply + 1], PUZZLE_DEPTH - 1, 1))[0] ?? null;
      const res = buildPuzzle({ id, url: g.url, fen: b.fen, ply: b.ply, playedSan: b.san, top, reply, src: 'own' });
      if ('puzzle' in res) puzzles.push(res.puzzle);
    }
    g.an = { evals, depth: ANALYSIS_DEPTH, engine: ENGINE_NAME, at: Date.now() };
    g.scan = scan;
    return puzzles;
  }
}

export const analyzer = new Analyzer();
