import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';

const __dirname = import.meta.dirname;
const fx = (f: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '../tests/fixtures', f), 'utf8'));
export const month = fx('api-month.json');
export const puzzles: { id: string; sol: string; playedUci: string; fen: string }[] = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/data/puzzles.json'), 'utf8'));

/** Підміняє API Chess.com: гравець tester із трьома короткими рапід-партіями. */
export async function mockChessCom(page: Page, opts: { calls?: string[] } = {}): Promise<void> {
  await page.route('https://api.chess.com/**', async (route) => {
    const url = route.request().url();
    opts.calls?.push(url);
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (!url.includes('/player/tester/')) return json({ code: 0, message: 'not found' }, 404);
    if (url.endsWith('/stats')) return json({ chess_rapid: { last: { rating: 1177 }, best: { rating: 1180 } }, tactics: { highest: { rating: 1656 } } });
    if (url.endsWith('/games/archives')) return json({ archives: ['https://api.chess.com/pub/player/tester/games/2026/11'] });
    if (url.endsWith('/games/2026/11')) return json(month);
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
