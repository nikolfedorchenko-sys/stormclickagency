// Сховище в IndexedDB. Версія схеми – DB_VERSION; нові версії додають крок у migrate(), старі дані не чіпаємо.
import { GAME_URL, validNick } from '../core/chesscom';
import type { DayRec, GameRec, Puzzle, PuzzleProgress } from '../core/types';

export const DB_NAME = 'shlyah2100';
export const DB_VERSION = 1;
export const STORES = ['kv', 'games', 'puzzles', 'progress', 'days'] as const;
export type StoreName = (typeof STORES)[number];

interface Schema {
  kv: { key: string; value: unknown };
  games: GameRec;
  puzzles: Puzzle;
  progress: PuzzleProgress;
  days: DayRec;
}

const KEY: Record<StoreName, string> = { kv: 'key', games: 'id', puzzles: 'id', progress: 'id', days: 'date' };

function migrate(db: IDBDatabase, from: number): void {
  if (from < 1) {
    for (const s of STORES) db.createObjectStore(s, { keyPath: KEY[s] });
  }
  // Версія 2 і далі: додавай кроки тут, не видаляючи сховищ.
}

let dbp: Promise<IDBDatabase> | null = null;

/** Викликається, коли інша вкладка відкрила новішу версію бази: це з'єднання закрито, сторінку треба оновити. */
export const dbEvents: { onOutdated: (() => void) | null } = { onOutdated: null };

/**
 * version – лише для тестів оновлення схеми; застосунок завжди відкриває DB_VERSION.
 * Якщо стара вкладка ще тримає базу, запит чекає (onblocked – не помилка): вона закриє з'єднання сама за onversionchange.
 */
export function openDb(version: number = DB_VERSION): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const rq = indexedDB.open(DB_NAME, version);
      rq.onupgradeneeded = (e) => migrate(rq.result, e.oldVersion);
      rq.onsuccess = () => {
        const db = rq.result;
        db.onversionchange = () => {
          db.close();
          dbp = null;
          dbEvents.onOutdated?.();
        };
        res(db);
      };
      rq.onerror = () => rej(rq.error);
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}

/** Для тестів: закрити з'єднання, щоб відкрити базу наново. */
export async function closeDb(): Promise<void> {
  if (dbp) (await dbp).close();
  dbp = null;
}

const wrap = <T>(rq: IDBRequest<T>) => new Promise<T>((res, rej) => {
  rq.onsuccess = () => res(rq.result);
  rq.onerror = () => rej(rq.error);
});

const txDone = (tx: IDBTransaction) => new Promise<void>((res, rej) => {
  tx.oncomplete = () => res();
  tx.onerror = () => rej(tx.error);
  tx.onabort = () => rej(tx.error || new Error('abort'));
});

export async function getAll<S extends StoreName>(store: S): Promise<Schema[S][]> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).getAll());
}

export async function getOne<S extends StoreName>(store: S, key: string): Promise<Schema[S] | undefined> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).get(key));
}

export async function putMany<S extends StoreName>(store: S, items: Schema[S][]): Promise<void> {
  if (!items.length) return;
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  for (const it of items) tx.objectStore(store).put(it);
  return txDone(tx);
}

export const putOne = <S extends StoreName>(store: S, item: Schema[S]) => putMany(store, [item]);

export async function clearStore(store: StoreName): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).clear();
  return txDone(tx);
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const r = await getOne('kv', key);
  return r ? (r.value as T) : undefined;
}

export function kvSet(key: string, value: unknown): Promise<void> {
  return putOne('kv', { key, value });
}

export async function kvDel(key: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').delete(key);
  return txDone(tx);
}

/** Позначити блок плану закритим за вказаний день. */
export async function markDay(date: string, block: keyof Omit<DayRec, 'date'>): Promise<DayRec> {
  const cur = (await getOne('days', date)) || { date };
  if (!cur[block]) {
    cur[block] = true;
    await putOne('days', cur);
  }
  return cur;
}

// ---- Резервна копія ----

export const BACKUP_APP = 'shlyah-2100';

export interface Backup {
  app: typeof BACKUP_APP;
  schema: number;
  exportedAt: string;
  data: { [S in StoreName]: Schema[S][] };
}

export async function exportBackup(): Promise<Backup> {
  const data = {} as Backup['data'];
  for (const s of STORES) (data as any)[s] = await getAll(s);
  return { app: BACKUP_APP, schema: DB_VERSION, exportedAt: new Date().toISOString(), data };
}

export class BackupError extends Error {}

// Файл копії – чужі дані: його можна підробити. Кожне поле перевіряємо за типом і формою, зайві поля відкидаємо,
// бо ці значення потім потрапляють у розмітку й посилання.
const BAD = 'Файл копії пошкоджений.';
const SAN = /^[A-Za-z0-9+#=\-]{2,10}$/;
const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const FEN = /^[pnbrqkPNBRQK1-8/]{15,80} [wb] (?:-|[KQkq]{1,4}) (?:-|[a-h][36]) \d{1,3} \d{1,4}$/;
const PZ_ID = /^\d{1,20}:\d{1,4}$/;
const ANY_ID = /^[\w:-]{1,40}$/;
const RES = /^[a-z0-9]{1,24}$/;
const ARCHIVE = /^https:\/\/api\.chess\.com\/pub\/player\/[\w-]{3,25}\/games\/\d{4}\/\d{2}$/;
const TYPES = ['hung', 'loose', 'mate', 'take', 'win', 'check', 'tactic', 'pos'];
const PHASES = ['op', 'mid', 'end'];

const fail = (): never => { throw new BackupError(BAD); };
const obj = (x: any): any => (x && typeof x === 'object' && !Array.isArray(x) ? x : fail());
const num = (x: any): number => (typeof x === 'number' && Number.isFinite(x) ? x : fail());
const numOrNull = (x: any): number | null => (x == null ? null : num(x));
const str = (x: any, re: RegExp): string => (typeof x === 'string' && re.test(x) ? x : fail());
const oneOf = <T extends string>(x: any, list: readonly string[]): T => (list.includes(x) ? x : fail());
const arr = <T>(x: any, max: number, each: (v: any) => T): T[] => (Array.isArray(x) && x.length <= max ? x.map(each) : fail());
const bool = (x: any): true | undefined => (x === true ? true : undefined);

function cleanGame(r: any): GameRec {
  obj(r);
  const g: GameRec = {
    id: str(r.id, /^\d{1,20}$/),
    url: str(r.url, GAME_URL),
    end: num(r.end),
    col: oneOf(r.col, ['w', 'b']),
    myRes: str(r.myRes, RES),
    opRes: str(r.opRes, RES),
    myR: num(r.myR),
    opR: num(r.opR),
    opp: str(r.opp, /^[\w-]{1,40}$/),
    tc: str(r.tc, /^[\d+/]{1,20}$/),
    eco: r.eco == null ? null : str(r.eco, /^[\w'.,() -]{1,160}$/),
    moves: arr(r.moves, 1200, (m) => str(m, SAN)),
    clk: arr(r.clk, 1200, numOrNull),
  };
  if (r.an != null) {
    const a = obj(r.an);
    g.an = {
      evals: arr(a.evals, 1201, (e) => ({ t: oneOf<'cp' | 'mate'>(obj(e).t, ['cp', 'mate']), v: num(e.v), ms: num(e.ms), best: e.best == null ? null : str(e.best, UCI) })),
      depth: num(a.depth),
      engine: str(a.engine, /^[\w .-]{1,40}$/),
      at: num(a.at),
    };
  }
  if (r.scan != null) {
    const c = obj(r.scan);
    g.scan = {
      v: num(c.v),
      out: oneOf(c.out, ['win', 'loss', 'draw']),
      blunders: arr(c.blunders, 600, (b) => ({
        ply: num(obj(b).ply), san: str(b.san, SAN), uci: str(b.uci, UCI), type: oneOf(b.type, TYPES), ph: oneOf(b.ph, PHASES),
        drop: num(b.drop), fen: str(b.fen, FEN), best: b.best == null ? null : str(b.best, UCI),
      })),
      myMoves: num(c.myMoves),
      oppBlunders: num(c.oppBlunders),
      unpunished: num(c.unpunished),
      maxAdv: num(c.maxAdv),
      after10: num(c.after10),
      clockLeft: numOrNull(c.clockLeft),
      wp: arr(c.wp, 1201, num),
    };
  }
  return g;
}

function cleanPuzzle(r: any): Puzzle {
  obj(r);
  const p: Puzzle = {
    id: str(r.id, PZ_ID),
    fen: str(r.fen, FEN),
    sol: str(r.sol, UCI),
    solSan: str(r.solSan, SAN),
    line: arr(r.line, 40, (m) => str(m, SAN)),
    played: str(r.played, SAN),
    playedUci: str(r.playedUci, UCI),
    refute: arr(r.refute, 40, (m) => str(m, SAN)),
    type: oneOf(r.type, TYPES),
    ph: oneOf(r.ph, PHASES),
    url: str(r.url, GAME_URL),
    move: num(r.move),
    gap: num(r.gap),
    src: 'own', // у сховищі лежать лише задачі, знайдені в браузері
  };
  if (r.mate != null) p.mate = num(r.mate);
  if (r.be != null) p.be = num(r.be);
  if (r.pe != null) p.pe = num(r.pe);
  if (r.oppMate != null) p.oppMate = num(r.oppMate);
  return p;
}

function cleanProgress(r: any): PuzzleProgress {
  obj(r);
  return { id: str(r.id, ANY_ID), seen: num(r.seen), solved: num(r.solved), firstTry: num(r.firstTry), failed: num(r.failed), last: num(r.last), due: r.due === true };
}

function cleanDay(r: any): DayRec {
  obj(r);
  const d: DayRec = { date: str(r.date, /^\d{4}-\d{2}-\d{2}$/) };
  for (const k of ['warmup', 'lesson', 'opening', 'games'] as const) if (bool(r[k])) d[k] = true;
  return d;
}

/** Зі службових записів беремо лише відомі; незавершену сесію задач не переносимо – вона прив'язана до дня. */
function cleanKv(r: any): { key: string; value: unknown } | null {
  obj(r);
  if (typeof r.key !== 'string') fail();
  const v = r.value;
  if (r.key === 'profile') {
    obj(v);
    if (typeof v.nick !== 'string' || !validNick(v.nick)) fail();
    return { key: 'profile', value: { nick: v.nick, rating: numOrNull(v.rating), best: numOrNull(v.best), tactics: numOrNull(v.tactics), fetchedAt: num(v.fetchedAt), archives: arr(v.archives, 1000, (a) => str(a, ARCHIVE)) } };
  }
  if (r.key === 'openings') {
    obj(v);
    const out: Record<string, number> = {};
    for (const k of Object.keys(v)) out[str(k, /^[\w-]{1,30}$/)] = num(v[k]);
    return { key: 'openings', value: out };
  }
  if (r.key === 'lessonDone') return { key: 'lessonDone', value: num(v) };
  return null;
}

/** Копії старих схем доводимо до поточної. Нова версія схеми додає сюди крок. */
function upgradeBackup(x: any): void {
  // schema 1 – поточна; для 2 і далі: if (x.schema < 2) { ...; x.schema = 2; }
  void x;
}

/** Перевіряє файл копії і повертає очищені дані. Кидає BackupError з текстом для людини. */
export function validateBackup(x: any): Backup {
  if (!x || typeof x !== 'object' || x.app !== BACKUP_APP) throw new BackupError('Це не резервна копія «Шляху до 2100».');
  if (typeof x.schema !== 'number' || x.schema > DB_VERSION) throw new BackupError('Копію зроблено в новішій версії застосунку. Онови застосунок і спробуй ще раз.');
  if (!x.data || typeof x.data !== 'object') throw new BackupError('Файл копії пошкоджений: у ньому немає даних.');
  upgradeBackup(x);
  const rows = (s: StoreName): any[] => {
    const v = x.data[s];
    if (v == null) return [];
    if (!Array.isArray(v) || v.length > 100000) throw new BackupError(BAD);
    return v;
  };
  const data: Backup['data'] = {
    kv: rows('kv').map(cleanKv).filter((r): r is { key: string; value: unknown } => !!r),
    games: rows('games').map(cleanGame),
    puzzles: rows('puzzles').map(cleanPuzzle),
    progress: rows('progress').map(cleanProgress),
    days: rows('days').map(cleanDay),
  };
  return { app: BACKUP_APP, schema: DB_VERSION, exportedAt: typeof x.exportedAt === 'string' ? x.exportedAt.slice(0, 40) : '', data };
}

/** Замінює всі дані вмістом копії – однією транзакцією: або все, або нічого. */
export async function importBackup(raw: unknown): Promise<void> {
  const b = validateBackup(raw);
  const db = await openDb();
  const tx = db.transaction([...STORES], 'readwrite');
  for (const s of STORES) {
    const st = tx.objectStore(s);
    st.clear();
    for (const r of b.data[s]) st.put(r);
  }
  return txDone(tx);
}

export async function wipeAll(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([...STORES], 'readwrite');
  for (const s of STORES) tx.objectStore(s).clear();
  return txDone(tx);
}
