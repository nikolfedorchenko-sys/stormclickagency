import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { Chess } from 'chess.js';

const __dirname = import.meta.dirname;
const fx = (f: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '../tests/fixtures', f), 'utf8'));
export const month = fx('api-month.json');
/** Партії з грубими помилками – для перевірки діагнозу. */
export const blunderGames: unknown[] = fx('analysed-games.json').filter((a: any) => a.expect.blunders.length).slice(0, 3).map((a: any) => a.raw);
export interface Pz { id: string; sol: string; playedUci: string; played: string; fen: string; refute: string[]; alt?: string[] }
/** Перевірений набір задач. У тестах він грає роль задач, які застосунок сам знайшов у партіях гравця tester. */
export const puzzles: Pz[] = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/data/puzzles.json'), 'utf8'));
export const neutral: Pz[] = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/data/lesson-neutral.json'), 'utf8'));

/** Задача з перетворенням пішака – у наборі такої немає. */
export const promoPuzzle = { id: '999:10', fen: '6k1/4P3/6K1/8/8/8/8/8 w - - 0 1', sol: 'e7e8q', solSan: 'e8=Q#', line: ['e8=Q#'], played: 'Kf6', playedUci: 'g6f6', refute: ['Kh7'], type: 'win', ph: 'end', url: 'https://www.chess.com/game/live/999', move: 6, gap: 0.5, mate: 1, src: 'own' };

/** Хід суперника, що карає помилку з прикладу уроку (UCI). */
export function refuteUci(p: Pz): string {
  const c = new Chess(p.fen);
  c.move(p.played);
  const m = c.move(p.refute[0]);
  return m.from + m.to + (m.promotion || '');
}

/** Гравець tester із власними задачами – через справжнє відновлення з копії в «Налаштуваннях». */
export async function seedOwn(page: Page, extra: unknown[] = []): Promise<void> {
  await mockChessCom(page);
  const backup = {
    app: 'shlyah-2100', schema: 1, exportedAt: new Date().toISOString(),
    data: {
      kv: [{ key: 'profile', value: { nick: 'tester', rating: 1177, best: 1180, tactics: 1656, fetchedAt: Date.now(), archives: [] } }],
      games: [], puzzles: [...puzzles, ...extra], progress: [], days: [],
    },
  };
  await page.goto('/#/settings');
  await expect(page.locator('[data-act="export"]')).toBeVisible();
  // сторінка може перемалюватись одразу після запуску – тоді вибір файла повторюємо
  await expect(async () => {
    await page.setInputFiles('#imp', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await expect(page.locator('dialog button[value="yes"]')).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await page.click('dialog button[value="yes"]');
  await expect(page.locator('.toast')).toContainText('відновлено');
}

/** Підміняє API Chess.com: гравець tester із трьома короткими рапід-партіями. */
export async function mockChessCom(page: Page, opts: { calls?: string[]; games?: unknown[] } = {}): Promise<void> {
  await page.route('https://api.chess.com/**', async (route) => {
    const url = route.request().url();
    opts.calls?.push(url);
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (!url.includes('/player/tester/')) return json({ code: 0, message: 'not found' }, 404);
    if (url.endsWith('/stats')) return json({ chess_rapid: { last: { rating: 1177 }, best: { rating: 1180 } }, tactics: { highest: { rating: 1656 } } });
    if (url.endsWith('/games/archives')) return json({ archives: ['https://api.chess.com/pub/player/tester/games/2026/11'] });
    if (url.endsWith('/games/2026/11')) return json(opts.games ? { games: opts.games } : month);
    return json({}, 404);
  });
}

export async function noOverflow(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

/** Хід двома дотиками (на телефоні) або двома клацаннями. */
export async function tapMove(page: Page, uci: string): Promise<void> {
  for (const s of [uci.slice(0, 2), uci.slice(2, 4)]) {
    const el = page.locator(`.stage [data-sq="${s}"]`);
    if (page.viewportSize()!.width < 600) await el.tap();
    else await el.click();
  }
  if (uci[4]) await page.locator(`[data-promo="${uci[4]}"]`).click();
}

/** Хід перетягуванням пальцем – справжні події дотику через протокол браузера. */
export async function touchDrag(page: Page, uci: string): Promise<void> {
  const a = (await page.locator(`.stage [data-sq="${uci.slice(0, 2)}"]`).boundingBox())!;
  const b = (await page.locator(`.stage [data-sq="${uci.slice(2, 4)}"]`).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const pt = (x: number, y: number) => [{ x: Math.round(x), y: Math.round(y), id: 1 }];
  const ax = a.x + a.width / 2, ay = a.y + a.height / 2, bx = b.x + b.width / 2, by = b.y + b.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(ax, ay) });
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(ax + ((bx - ax) * i) / 6, ay + ((by - ay) * i) / 6) });
  await expect(page.locator('.ghost')).toHaveCount(1); // фігура їде за пальцем
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  if (uci[4]) await page.locator(`[data-promo="${uci[4]}"]`).click();
}

/** Хід перетягуванням мишею. */
export async function dragMove(page: Page, uci: string): Promise<void> {
  const a = (await page.locator(`.stage [data-sq="${uci.slice(0, 2)}"]`).boundingBox())!;
  const b = (await page.locator(`.stage [data-sq="${uci.slice(2, 4)}"]`).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 2 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
  await page.mouse.up();
  if (uci[4]) await page.locator(`[data-promo="${uci[4]}"]`).click();
}

export async function firstRun(page: Page): Promise<void> {
  await mockChessCom(page);
  await page.goto('/');
  await page.fill('#nick', 'tester');
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page).toHaveURL(/#\/games$/);
  await expect(page.getByTestId('progress-label')).toContainText('Розібрано 3 із 3', { timeout: 90_000 });
}
