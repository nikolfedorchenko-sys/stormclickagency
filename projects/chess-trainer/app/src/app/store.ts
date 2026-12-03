// Стан застосунку в пам'яті + запис в IndexedDB. Екрани підписуються на зміни через onChange.
import { ApiError, type ApiErrorKind, syncPlayer, validNick } from '../core/chesscom';
import { dateKey, gamesBlockDone } from '../core/plan';
import { applyResult, type PuzzleResult } from '../core/session';
import type { DayRec, GameRec, Profile, Puzzle, PuzzleProgress } from '../core/types';
import bundled from '../data/puzzles.json';
import { clearStore, getAll, kvDel, kvGet, kvSet, markDay, putMany, putOne } from '../db/db';
import { analyzer } from '../engine/analyzer';

export interface SyncState {
  status: 'idle' | 'loading' | 'error';
  error?: ApiErrorKind;
  done: number;
  total: number;
  /** Скільки нових партій принесло останнє оновлення. */
  added?: number;
}

interface State {
  ready: boolean;
  profile: Profile | null;
  games: GameRec[];
  days: Map<string, DayRec>;
  progress: Map<string, PuzzleProgress>;
  own: Puzzle[];
  openings: Record<string, number>;
  lessonDone: number;
  sync: SyncState;
}

export const state: State = {
  ready: false, profile: null, games: [], days: new Map(), progress: new Map(), own: [], openings: {}, lessonDone: 0,
  sync: { status: 'idle', done: 0, total: 0 },
};

type Fn = () => void;
const subs = new Set<Fn>();

export function onChange(fn: Fn): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

function changed(): void {
  for (const fn of [...subs]) fn();
}

export const today = () => dateKey(new Date());
export const todayRec = (): DayRec | undefined => state.days.get(today());

/** Усі задачі: перевірений набір із репозиторію плюс знайдені в нових партіях. */
export function allPuzzles(): Puzzle[] {
  return [...(bundled as Puzzle[]), ...state.own];
}

export function findPuzzle(id: string): Puzzle | undefined {
  return allPuzzles().find((p) => p.id === id);
}

let wired = false;

export async function load(): Promise<void> {
  const [games, days, progress, own] = await Promise.all([getAll('games'), getAll('days'), getAll('progress'), getAll('puzzles')]);
  state.games = games.sort((a, b) => b.end - a.end);
  state.days = new Map(days.map((d) => [d.date, d]));
  state.progress = new Map(progress.map((p) => [p.id, p]));
  state.own = own;
  state.profile = (await kvGet<Profile>('profile')) ?? null;
  state.openings = (await kvGet<Record<string, number>>('openings')) ?? {};
  state.lessonDone = (await kvGet<number>('lessonDone')) ?? 0;
  state.ready = true;
  if (state.sync.status === 'error') state.sync = { status: 'idle', done: 0, total: 0 };
  if (wired) {
    changed();
    return;
  }
  wired = true;
  analyzer.on((_s, g, puzzles) => {
    if (g) {
      const i = state.games.findIndex((x) => x.id === g.id);
      if (i >= 0) state.games[i] = g;
      if (puzzles && puzzles.length) state.own = [...state.own.filter((p) => !puzzles.some((n) => n.id === p.id)), ...puzzles];
      void checkGamesBlock();
    }
    changed();
  });
  changed();
}

async function checkGamesBlock(): Promise<void> {
  const t = today();
  if (!state.days.get(t)?.games && gamesBlockDone(state.games, t)) await closeBlock('games');
}

export async function closeBlock(block: keyof Omit<DayRec, 'date'>): Promise<void> {
  const rec = await markDay(today(), block);
  state.days.set(rec.date, rec);
  changed();
}

export async function saveResults(results: PuzzleResult[]): Promise<void> {
  const now = Date.now();
  const upd = results.map((r) => applyResult(state.progress.get(r.id), r, now));
  for (const p of upd) state.progress.set(p.id, p);
  await putMany('progress', upd);
  changed();
}

export async function openingDone(chapter: string): Promise<void> {
  state.openings = { ...state.openings, [chapter]: (state.openings[chapter] || 0) + 1 };
  await kvSet('openings', state.openings);
  await closeBlock('opening');
}

export async function lessonFinished(): Promise<void> {
  state.lessonDone++;
  await kvSet('lessonDone', state.lessonDone);
  await closeBlock('lesson');
}

/** Завантажити партії гравця і запустити розбір нових. Помилки лишаються в state.sync. */
export async function sync(nick: string): Promise<boolean> {
  if (state.sync.status === 'loading') return false;
  if (!validNick(nick)) return false;
  const other = state.profile && state.profile.nick.toLowerCase() !== nick.trim().toLowerCase();
  state.sync = { status: 'loading', done: 0, total: 0 };
  changed();
  try {
    const res = await syncPlayer(nick, other ? null : state.profile, (u) => fetch(u), (done, total) => {
      state.sync = { status: 'loading', done, total };
      changed();
    });
    if (other) {
      await analyzer.stop();
      await clearStore('games');
      await clearStore('puzzles');
      state.games = [];
      state.own = [];
    }
    const known = new Map(state.games.map((g) => [g.id, g]));
    const fresh = res.games.filter((g) => !known.has(g.id));
    await putMany('games', fresh);
    state.games = [...state.games, ...fresh].sort((a, b) => b.end - a.end);
    state.profile = res.profile;
    await kvSet('profile', res.profile);
    state.sync = { status: 'idle', done: 0, total: 0, added: fresh.length };
    changed();
    void analyzer.start();
    void checkGamesBlock();
    return true;
  } catch (e) {
    state.sync = { status: 'error', error: e instanceof ApiError ? e.kind : 'unavailable', done: 0, total: 0 };
    changed();
    return false;
  }
}

/** Тихе оновлення на старті: якщо є нік і мережа, а дані старші за 15 хвилин. */
export async function autoSync(): Promise<void> {
  const p = state.profile;
  if (!p || !navigator.onLine || Date.now() - p.fetchedAt < 15 * 60 * 1000) {
    void analyzer.autoResume();
    return;
  }
  const ok = await sync(p.nick);
  if (!ok) {
    // немає зв'язку – не страшно: лишаємось на збережених даних, помилку покаже розділ «Партії»
    void analyzer.autoResume();
  }
}

export async function forgetPlayer(): Promise<void> {
  await analyzer.stop();
  await clearStore('games');
  await clearStore('puzzles');
  await kvDel('profile');
  state.games = [];
  state.own = [];
  state.profile = null;
  state.sync = { status: 'idle', done: 0, total: 0 };
  changed();
}

// ---- Незавершена сесія задач: щоб перезавантаження сторінки її не губило ----

export interface SessionSnapshot {
  date: string;
  kind: string;
  data: unknown;
}

export const saveSession = (s: SessionSnapshot) => kvSet('session', s);
export const loadSession = () => kvGet<SessionSnapshot>('session');
export const dropSession = () => kvDel('session');

export { putOne };
