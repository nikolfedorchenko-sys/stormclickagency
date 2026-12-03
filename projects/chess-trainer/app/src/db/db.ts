// Сховище в IndexedDB. Версія схеми – DB_VERSION; нові версії додають крок у migrate(), старі дані не чіпаємо.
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

export function openDb(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const rq = indexedDB.open(DB_NAME, DB_VERSION);
      rq.onupgradeneeded = (e) => migrate(rq.result, e.oldVersion);
      rq.onsuccess = () => {
        rq.result.onversionchange = () => rq.result.close();
        res(rq.result);
      };
      rq.onerror = () => rej(rq.error);
      rq.onblocked = () => rej(new Error('blocked'));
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

/** Перевіряє файл копії. Кидає BackupError з текстом для людини. */
export function validateBackup(x: any): Backup {
  if (!x || typeof x !== 'object' || x.app !== BACKUP_APP) throw new BackupError('Це не резервна копія «Шляху до 2100».');
  if (typeof x.schema !== 'number' || x.schema > DB_VERSION) throw new BackupError('Копію зроблено в новішій версії застосунку. Онови застосунок і спробуй ще раз.');
  if (!x.data || typeof x.data !== 'object') throw new BackupError('Файл копії пошкоджений: у ньому немає даних.');
  for (const s of STORES) {
    const rows = x.data[s];
    if (rows == null) { x.data[s] = []; continue; }
    if (!Array.isArray(rows)) throw new BackupError('Файл копії пошкоджений.');
    for (const r of rows) {
      if (!r || typeof r !== 'object' || typeof r[KEY[s]] !== 'string') throw new BackupError('Файл копії пошкоджений.');
    }
  }
  return x as Backup;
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
