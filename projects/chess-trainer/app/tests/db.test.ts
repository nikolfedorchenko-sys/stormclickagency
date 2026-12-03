import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseGame } from '../src/core/chesscom';
import { scanGame } from '../src/core/scan';
import { BackupError, DB_NAME, DB_VERSION, closeDb, dbEvents, exportBackup, getAll, importBackup, kvGet, kvSet, markDay, openDb, putMany, putOne, validateBackup, wipeAll } from '../src/db/db';

const analysed = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/analysed-games.json'), 'utf8'));

async function seed() {
  const games = analysed.map((a: any) => {
    const g = parseGame(a.raw, 'tester')!;
    g.an = { evals: a.evals, depth: 10, engine: 'test', at: 1 };
    g.scan = scanGame(g, a.evals);
    return g;
  });
  await putMany('games', games);
  await kvSet('profile', { nick: 'tester', rating: 1177, best: 1180, tactics: 1656, fetchedAt: 5, archives: ['https://api.chess.com/pub/player/tester/games/2026/10'] });
  await kvSet('openings', { 'b-ng5': 2 });
  await putOne('progress', { id: 'p1', seen: 2, solved: 1, firstTry: 1, failed: 1, last: 7, due: true });
  await markDay('2026-12-02', 'warmup');
  await markDay('2026-12-02', 'lesson');
  return games;
}

describe('сховище і резервна копія', () => {
  beforeEach(async () => {
    await wipeAll();
  });
  it('дані переживають повторне відкриття бази', async () => {
    await seed();
    await closeDb();
    expect((await getAll('games')).length).toBe(8);
    expect((await getAll('days'))[0]).toEqual({ date: '2026-12-02', warmup: true, lesson: true });
    expect(await kvGet('openings')).toEqual({ 'b-ng5': 2 });
  });
  it('копія експортується й імпортується без втрат', async () => {
    await seed();
    const b = await exportBackup();
    expect(b.schema).toBe(DB_VERSION);
    const file = JSON.parse(JSON.stringify(b)); // як через файл
    await wipeAll();
    expect((await getAll('games')).length).toBe(0);
    await importBackup(file);
    const again = await exportBackup();
    expect(again.data).toEqual(b.data);
    expect(again.data.games[0].scan!.blunders.length).toBe(b.data.games[0].scan!.blunders.length);
  });
  it('імпорт замінює дані повністю', async () => {
    await seed();
    const b = await exportBackup();
    await putOne('days', { date: '2026-12-03', warmup: true });
    await importBackup(b);
    expect((await getAll('days')).map((d) => d.date)).toEqual(['2026-12-02']);
  });
  it('зламаний або чужий файл не чіпає дані', async () => {
    await seed();
    for (const bad of [null, {}, { app: 'інше' }, { app: 'shlyah-2100', schema: 99, data: {} }, { app: 'shlyah-2100', schema: 1 }, { app: 'shlyah-2100', schema: 1, data: { games: [{ noid: 1 }] } }, { app: 'shlyah-2100', schema: 1, data: { games: 'x' } }]) {
      expect(() => validateBackup(bad)).toThrow(BackupError);
      await expect(importBackup(bad)).rejects.toBeInstanceOf(BackupError);
    }
    expect((await getAll('games')).length).toBe(8);
  });
  it('підроблені поля копії відхиляються: адреса, номер, рейтинг, ходи, нік', async () => {
    const games = await seed();
    const good = JSON.parse(JSON.stringify(await exportBackup()));
    const withGame = (patch: Record<string, unknown>) => {
      const b = JSON.parse(JSON.stringify(good));
      Object.assign(b.data.games[0], patch);
      return b;
    };
    const xss = '"><img src=x onerror=alert(1)>';
    const bad = [
      withGame({ url: `https://www.chess.com/game/live/1"onmouseover="alert(1)` }),
      withGame({ url: 'javascript:alert(1)' }),
      withGame({ id: `1${xss}` }),
      withGame({ opR: xss }),
      withGame({ opR: '1200' }),
      withGame({ opp: xss }),
      withGame({ col: 'x' }),
      withGame({ moves: ['e4', xss] }),
      withGame({ eco: '<script>alert(1)</script>' }),
      withGame({ myRes: xss }),
    ];
    const kv = JSON.parse(JSON.stringify(good));
    kv.data.kv.find((r: any) => r.key === 'profile').value.nick = xss;
    bad.push(kv);
    const pz = JSON.parse(JSON.stringify(good));
    pz.data.puzzles = [{ id: xss }];
    bad.push(pz);
    const day = JSON.parse(JSON.stringify(good));
    day.data.days = [{ date: xss }];
    bad.push(day);
    for (const b of bad) {
      expect(() => validateBackup(b)).toThrow(BackupError);
      await expect(importBackup(b)).rejects.toBeInstanceOf(BackupError);
    }
    expect((await getAll('games')).length).toBe(games.length);
    // зайві поля й невідомі службові записи відкидаються, а не зберігаються
    const extra = JSON.parse(JSON.stringify(good));
    extra.data.games[0].html = xss;
    extra.data.kv.push({ key: 'session', value: { html: xss } }, { key: xss, value: 1 });
    const clean = validateBackup(extra);
    expect((clean.data.games[0] as any).html).toBeUndefined();
    expect(clean.data.kv.map((r) => r.key).sort()).toEqual(['openings', 'profile']);
    expect(JSON.stringify(clean)).not.toContain('onerror');
  });
  it('задачі з копії завжди позначаються як знайдені в браузері', () => {
    const p = { id: '123:8', fen: 'rnb1kb1r/ppppqp1p/6pn/4Q3/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 1 5', sol: 'e5h8', solSan: 'Qxh8', line: ['Qxh8'], played: 'Qxc7', playedUci: 'e5c7', refute: ['Qxe4+'], type: 'take', ph: 'op', url: 'https://www.chess.com/game/live/123', move: 5, gap: 0.3, src: 'bundled', wrong: { a2a3: ['<b>', 1] } };
    const b = validateBackup({ app: 'shlyah-2100', schema: 1, data: { puzzles: [p] } });
    expect(b.data.puzzles[0].src).toBe('own');
    expect(b.data.puzzles[0].wrong).toBeUndefined();
  });
  it('копія без частини сховищ читається', () => {
    expect(validateBackup({ app: 'shlyah-2100', schema: 1, exportedAt: 'x', data: { games: [] } }).data.days).toEqual([]);
  });
});

describe('оновлення схеми', () => {
  it('перехід на новішу версію бази не губить дані, стара вкладка дізнається про оновлення', async () => {
    await wipeAll();
    await seed();
    let outdated = 0;
    dbEvents.onOutdated = () => { outdated++; };
    // «нова вкладка» відкриває базу наступної версії, поки «стара» ще тримає з'єднання
    const next = await new Promise<IDBDatabase>((res, rej) => {
      const rq = indexedDB.open(DB_NAME, DB_VERSION + 1);
      rq.onupgradeneeded = () => { /* наступна версія схеми: сховищ не видаляємо */ };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
    expect(outdated).toBe(1);
    const count = (s: string) => new Promise<number>((res, rej) => {
      const rq = next.transaction(s).objectStore(s).count();
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
    expect(await count('games')).toBe(8);
    expect(await count('days')).toBe(1);
    expect(await count('kv')).toBe(2);
    next.close();
    // стара версія коду після цього не відкриє новішу базу – але й не зіпсує її
    await expect(openDb()).rejects.toBeTruthy();
    dbEvents.onOutdated = null;
    await new Promise<void>((res) => {
      const rq = indexedDB.deleteDatabase(DB_NAME);
      rq.onsuccess = rq.onerror = rq.onblocked = () => res();
    });
    expect((await getAll('games')).length).toBe(0);
  });
  it('якщо базу тримає інша вкладка, відкриття чекає, а не падає', async () => {
    await closeDb();
    const old = await new Promise<IDBDatabase>((res) => {
      const rq = indexedDB.open(DB_NAME, DB_VERSION);
      rq.onupgradeneeded = () => { for (const s of ['kv', 'games', 'puzzles', 'progress', 'days']) if (!rq.result.objectStoreNames.contains(s)) rq.result.createObjectStore(s, { keyPath: s === 'kv' ? 'key' : s === 'days' ? 'date' : 'id' }); };
      rq.onsuccess = () => res(rq.result);
    });
    // стара вкладка не закриває з'єднання одразу
    old.onversionchange = () => { setTimeout(() => old.close(), 30); };
    const db = await openDb(DB_VERSION + 2);
    expect(db.version).toBe(DB_VERSION + 2);
    await closeDb();
    await new Promise<void>((res) => {
      const rq = indexedDB.deleteDatabase(DB_NAME);
      rq.onsuccess = rq.onerror = rq.onblocked = () => res();
    });
  });
});
