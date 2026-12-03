import { Chess } from 'chess.js';
import type { BlunderType, Puzzle, PuzzleProgress } from './types';

/** Чи розв'язує хід задачу. Якщо в позиції є мат – зараховуємо будь-який хід, що матує одразу. */
export function checkMove(p: Pick<Puzzle, 'fen' | 'sol'>, uci: string): boolean {
  if (uci === p.sol) return true;
  try {
    const c = new Chess(p.fen);
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return c.isCheckmate();
  } catch {
    return false;
  }
}

/**
 * Добір задач на сесію: спершу ті, що чекають на повтор, далі нові, далі давно не бачені.
 * Усередині групи порядок задає seed – щоб день у день набір був різний, а в тестах – передбачуваний.
 */
export function pickSession(puzzles: Puzzle[], progress: Map<string, PuzzleProgress>, n: number, seed = 1): Puzzle[] {
  const rnd = (id: string) => {
    let h = seed >>> 0;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 2654435761) >>> 0;
    return h;
  };
  const rank = (p: Puzzle) => {
    const pr = progress.get(p.id);
    if (pr && pr.due) return 0;
    if (!pr || pr.seen === 0) return 1;
    return 2;
  };
  return [...puzzles]
    .sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (ra === 2) return (progress.get(a.id)!.last - progress.get(b.id)!.last) || a.id.localeCompare(b.id);
      return rnd(a.id) - rnd(b.id) || a.id.localeCompare(b.id);
    })
    .slice(0, n);
}

/** Зівок: фігура під боєм, фігура без захисту або пропущений мат в один-два ходи. */
export function isZevok(p: Pick<Puzzle, 'type' | 'oppMate'>): boolean {
  return p.type === 'hung' || p.type === 'loose' || (p.type === 'mate' && !!p.oppMate && p.oppMate <= 2);
}

export interface Warmup {
  list: Puzzle[];
  /** Усі задачі розминки – зівки. false – зівків не вистачило, добрали іншими. */
  pure: boolean;
}

/** Розминка: спершу зівки; якщо їх менше, ніж треба, добираємо рештою задач. */
export function pickWarmup(puzzles: Puzzle[], progress: Map<string, PuzzleProgress>, n: number, seed = 1): Warmup {
  const z = pickSession(puzzles.filter(isZevok), progress, n, seed);
  if (z.length >= n) return { list: z, pure: true };
  const rest = pickSession(puzzles.filter((p) => !isZevok(p)), progress, n - z.length, seed);
  return { list: [...z, ...rest], pure: rest.length === 0 };
}

/** Як чесно назвати розминку за наявними задачами: скільки їх буде і чи всі вони зівки. */
export function warmupInfo(puzzles: Pick<Puzzle, 'type' | 'oppMate'>[], n: number): { count: number; pure: boolean } {
  const z = puzzles.filter(isZevok).length;
  return { count: Math.min(n, puzzles.length), pure: z >= Math.min(n, puzzles.length) };
}

export interface PuzzleResult {
  id: string;
  type: BlunderType;
  wrong: number;
  hinted: boolean;
  revealed: boolean;
  solved: boolean;
  firstTry: boolean;
}

export interface SessionSummary {
  total: number;
  firstTry: number;
  /** Типи задач, які не далися з першої спроби. */
  missedTypes: { type: BlunderType; n: number }[];
  results: PuzzleResult[];
}

export interface SessionSnap {
  ids: string[];
  total: number;
  pos: number;
  requeued: string[];
  res: PuzzleResult[];
  solvedNow: boolean;
  helpedNow: boolean;
  revealedNow?: boolean;
}

/** Сесія задач: черга, спроби, повернення задачі в чергу після підказки чи показу ходу. */
export class Session {
  readonly total: number;
  private queue: Puzzle[];
  private pos = 0;
  private requeued = new Set<string>();
  private res = new Map<string, PuzzleResult>();
  /** Чи поточна поява задачі вже розв'язана. */
  private solvedNow = false;
  private helpedNow = false;
  private revealedNow = false;

  constructor(puzzles: Puzzle[]) {
    this.queue = [...puzzles];
    this.total = puzzles.length;
    for (const p of puzzles) this.res.set(p.id, { id: p.id, type: p.type, wrong: 0, hinted: false, revealed: false, solved: false, firstTry: false });
  }

  /** Задачі сесії без повторів – у порядку показу. */
  get puzzles(): Puzzle[] {
    return this.queue.slice(0, this.total);
  }
  get current(): Puzzle | null {
    return this.queue[this.pos] ?? null;
  }
  /** Номер задачі в сесії (з одиниці) серед унікальних; повтори мають номер своєї задачі. */
  get number(): number {
    const cur = this.current;
    if (!cur) return this.total;
    return this.queue.findIndex((p) => p.id === cur.id) + 1;
  }
  get isRepeat(): boolean {
    return this.pos >= this.total;
  }
  get finished(): boolean {
    return this.pos >= this.queue.length;
  }
  get answered(): boolean {
    return this.solvedNow;
  }
  /** Розв'язок поточної задачі показано кнопкою, а не знайдено. */
  get shown(): boolean {
    return this.revealedNow;
  }
  /** Поточна задача ще раз з'явиться наприкінці сесії. */
  get willRepeat(): boolean {
    const p = this.current;
    return !!p && this.helpedNow && !this.requeued.has(p.id);
  }
  /** Стан кожної з задач сесії – для смужки прогресу. */
  marks(): ('ok' | 'miss' | 'cur' | 'todo')[] {
    const cur = this.current;
    return this.queue.slice(0, this.total).map((p) => {
      const r = this.res.get(p.id)!;
      if (cur && p.id === cur.id && !this.solvedNow) return 'cur';
      if (r.solved) return r.firstTry ? 'ok' : 'miss';
      if (r.revealed) return 'miss';
      return 'todo';
    });
  }

  private result(): PuzzleResult {
    return this.res.get(this.current!.id)!;
  }

  answer(uci: string): 'correct' | 'wrong' {
    const p = this.current;
    if (!p || this.solvedNow) return 'wrong';
    const r = this.result();
    if (checkMove(p, uci)) {
      this.solvedNow = true;
      if (!r.solved && r.wrong === 0 && !r.hinted && !r.revealed) r.firstTry = true;
      r.solved = true;
      return 'correct';
    }
    r.wrong++;
    return 'wrong';
  }

  hint(): string | null {
    const p = this.current;
    if (!p) return null;
    this.result().hinted = true;
    this.helpedNow = true;
    return p.sol.slice(0, 2);
  }

  reveal(): string | null {
    const p = this.current;
    if (!p) return null;
    this.result().revealed = true;
    this.helpedNow = true;
    this.solvedNow = true;
    this.revealedNow = true;
    return p.sol;
  }

  /** Перейти далі. Задача, де була підказка чи показ ходу, один раз вертається в кінець черги. */
  next(): void {
    const p = this.current;
    if (!p) return;
    if (this.helpedNow && !this.requeued.has(p.id)) {
      this.requeued.add(p.id);
      this.queue.push(p);
    }
    this.pos++;
    this.solvedNow = false;
    this.helpedNow = false;
    this.revealedNow = false;
  }

  /** Знімок сесії – щоб продовжити після перезавантаження сторінки. */
  snapshot(): SessionSnap {
    return { ids: this.queue.map((p) => p.id), total: this.total, pos: this.pos, requeued: [...this.requeued], res: [...this.res.values()], solvedNow: this.solvedNow, helpedNow: this.helpedNow, revealedNow: this.revealedNow };
  }

  static restore(s: SessionSnap, find: (id: string) => Puzzle | undefined): Session | null {
    const queue = s.ids.map(find);
    if (!queue.length || queue.some((p) => !p)) return null;
    const x = new Session((queue as Puzzle[]).slice(0, s.total));
    x.queue = queue as Puzzle[];
    x.pos = Math.min(s.pos, x.queue.length);
    x.requeued = new Set(s.requeued);
    x.res = new Map(s.res.map((r) => [r.id, r]));
    x.solvedNow = s.solvedNow;
    x.helpedNow = s.helpedNow;
    x.revealedNow = !!s.revealedNow;
    return x;
  }

  summary(): SessionSummary {
    const results = [...this.res.values()];
    const missed = new Map<BlunderType, number>();
    for (const r of results) if (!r.firstTry) missed.set(r.type, (missed.get(r.type) || 0) + 1);
    return {
      total: this.total,
      firstTry: results.filter((r) => r.firstTry).length,
      missedTypes: [...missed.entries()].map(([type, n]) => ({ type, n })).sort((a, b) => b.n - a.n),
      results,
    };
  }
}

/** Оновлення прогресу задачі після сесії. */
export function applyResult(prev: PuzzleProgress | undefined, r: PuzzleResult, now: number): PuzzleProgress {
  const p: PuzzleProgress = prev ? { ...prev } : { id: r.id, seen: 0, solved: 0, firstTry: 0, failed: 0, last: 0, due: false };
  p.seen++;
  p.last = now;
  if (r.solved) p.solved++;
  if (r.firstTry) {
    p.firstTry++;
    p.due = false;
  } else {
    p.failed++;
    p.due = true;
  }
  return p;
}
