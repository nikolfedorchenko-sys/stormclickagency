import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseGame } from '../src/core/chesscom';
import { scanGame } from '../src/core/scan';
import { BackupError, DB_VERSION, closeDb, exportBackup, getAll, importBackup, kvGet, kvSet, markDay, putMany, putOne, validateBackup, wipeAll } from '../src/db/db';

const analysed = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/analysed-games.json'), 'utf8'));

async function seed() {
  const games = analysed.map((a: any) => {
    const g = parseGame(a.raw, 'tester')!;
    g.an = { evals: a.evals, depth: 10, engine: 'test', at: 1 };
    g.scan = scanGame(g, a.evals);
    return g;
  });
  await putMany('games', games);
  await kvSet('profile', { nick: 'tester', rating: 1177, best: 1180, tactics: 1656, fetchedAt: 5, archives: ['a'] });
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
  it('копія без частини сховищ читається', () => {
    expect(validateBackup({ app: 'shlyah-2100', schema: 1, exportedAt: 'x', data: { games: [] } }).data.days).toEqual([]);
  });
});
