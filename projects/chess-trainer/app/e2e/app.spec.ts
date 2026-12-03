import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { dragMove, firstRun, mockChessCom, noOverflow, puzzles, tapMove } from './helpers';

test('перший запуск: нік → партії → розбір → діагноз; усе на місці після перезавантаження', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Почнімо з твоїх партій' })).toBeVisible();
  await noOverflow(page);

  // порожнє поле і кирилиця – зрозуміла помилка, без запиту в мережу
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page.locator('#nick-err')).toContainText('Введи нік');
  await page.fill('#nick', 'микола');
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page.locator('#nick-err')).toContainText('латинських');

  await firstRun(page);
  await expect(page.getByTestId('analysis')).toHaveCount(0);
  await expect(page.locator('.gl a')).toHaveCount(3);
  await expect(page.locator('.gl .pill', { hasText: 'не розібрано' })).toHaveCount(0);
  await expect(page.locator('[data-testid="diagnosis"], .empty')).toHaveCount(1);
  await noOverflow(page);

  await page.goto('/#/');
  await expect(page.getByTestId('rating')).toHaveText('1177');
  await expect(page.locator('.rate .goal')).toHaveText('ще 23 до 1200');
  await expect(page.getByRole('heading', { name: 'Почнімо з твоїх партій' })).toHaveCount(0);

  // перезавантаження: партії й розбір не зникають і не рахуються вдруге
  await page.reload();
  await expect(page.getByTestId('rating')).toHaveText('1177');
  await page.goto('/#/games');
  await expect(page.getByTestId('progress-label')).toContainText('Розібрано 3 із 3');
  await expect(page.getByTestId('analysis')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('стани помилок: нік не знайдено, немає мережі, Chess.com лежить', async ({ page }) => {
  await mockChessCom(page);
  await page.goto('/#/games');
  await page.fill('#nick', 'nobody_here');
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page.getByRole('alert')).toContainText('Такого ніку немає');
  await expect(page.locator('#nick')).toBeVisible();

  await page.unroute('https://api.chess.com/**');
  await page.route('https://api.chess.com/**', (r) => r.abort());
  await page.fill('#nick', 'tester');
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page.getByRole('alert')).toContainText('Немає зв\'язку');

  await page.unroute('https://api.chess.com/**');
  await page.route('https://api.chess.com/**', (r) => r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: 'x' }));
  await page.fill('#nick', 'tester');
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page.getByRole('alert')).toContainText('Chess.com зараз не відповідає');
});

test('рушій не запустився: зрозумілий стан і повтор', async ({ page }) => {
  await page.route('**/engine/sf-lite.js', (r) => r.fulfill({ status: 500, body: '' }));
  await mockChessCom(page);
  await page.goto('/#/games');
  await page.fill('#nick', 'tester');
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page.getByTestId('analysis')).toHaveAttribute('data-status', 'error', { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Рушій не запустився' })).toBeVisible();
  await expect(page.locator('.gl a')).toHaveCount(3);
  await page.unroute('**/engine/sf-lite.js');
  await page.click('[data-act="resume"]');
  await expect(page.getByTestId('progress-label')).toContainText('Розібрано 3 із 3', { timeout: 90_000 });
});

test('сесія з 10 задач: від першої до підсумку, день і прогрес зберігаються', async ({ page }) => {
  await page.goto('/#/train/warmup');
  const stage = page.getByTestId('stage');
  await expect(stage.locator('.board')).toBeVisible();
  const seen: string[] = [];
  const current = async () => puzzles.find((p) => p.id === seen[seen.length - 1])!;
  for (let i = 0; i < 12; i++) {
    if (await page.getByTestId('summary').count()) break;
    const id = (await stage.getAttribute('data-puzzle'))!;
    seen.push(id);
    const p = await current();
    await noOverflow(page);
    if (i === 0) {
      // хибний хід (той, що в партії) – пояснення і повтор
      await tapMove(page, p.playedUci);
      await expect(page.getByTestId('wrong')).toContainText('Саме так ти зіграв');
      await page.waitForTimeout(900);
      await tapMove(page, p.sol);
    } else if (i === 1) {
      // підказка підсвічує фігуру; «Показати хід» повертає задачу в чергу
      await page.click('[data-act="hint"]');
      await expect(stage.locator(`[data-sq="${p.sol.slice(0, 2)}"]`)).toHaveClass(/mk/);
      await page.click('[data-act="reveal"]');
      await expect(page.getByTestId('solved')).toContainText('Розв\'язок');
      await expect(page.getByTestId('solved')).toContainText('повернеться');
    } else if (i === 2 && page.viewportSize()!.width > 600) {
      await dragMove(page, p.sol);
    } else {
      await tapMove(page, p.sol);
    }
    await expect(page.getByTestId('solved')).toBeVisible();
    await expect(page.getByTestId('solved')).toContainText('У партії ти зіграв');
    if (i === 3) {
      // перезавантаження посеред сесії – продовжуємо з того самого місця
      await page.reload();
      await expect(page.getByTestId('solved')).toBeVisible();
      expect(await stage.getAttribute('data-puzzle')).toBe(id);
    }
    await page.getByTestId('next').click();
  }
  await expect(page.getByTestId('summary')).toBeVisible();
  await expect(page.getByTestId('summary')).toContainText('8 із 10 – з першої спроби');
  expect(new Set(seen).size).toBe(10);
  expect(seen.length).toBe(11); // одна задача повернулась після «Показати хід»

  await page.goto('/#/');
  await expect(page.locator('[data-block="warmup"]')).toHaveClass(/done/);
  await expect(page.locator('.ring .c b')).toHaveText('15');
  await page.reload();
  await expect(page.locator('[data-block="warmup"]')).toHaveClass(/done/);
  await page.goto('/#/train');
  await expect(page.locator('.hub')).toContainText('На повтор чекає 2');
});

test('урок і дебют закривають день; серія рахується', async ({ page }) => {
  await page.goto('/#/train/opening/b-nc3');
  for (const uci of ['f6e4', 'd7d5', 'd5e4', 'f8d6']) {
    await expect(page.getByRole('heading', { name: 'Твій хід' })).toBeVisible();
    await tapMove(page, uci);
  }
  await expect(page.getByTestId('opening-done')).toBeVisible();
  // хибний хід у дебюті
  await page.goto('/#/train/opening/b-ng5');
  await expect(page.getByRole('heading', { name: 'Твій хід' })).toBeVisible();
  await tapMove(page, 'h7h6');
  await expect(page.getByRole('alert')).toContainText('інший хід');
  await tapMove(page, 'g8f6');
  await expect(page.locator('.log')).toContainText('Розвиваєш коня');

  await page.goto('/#/train/lesson');
  await page.click('[data-act="go"]');
  for (let i = 0; i < 7; i++) {
    await page.click('[data-act="show"]');
    await page.click('[data-act="fix"]');
    await page.click('[data-act="show"]');
    await page.click('[data-act="next"]');
  }
  await expect(page.getByTestId('lesson-done')).toBeVisible();
  await page.goto('/#/');
  await expect(page.locator('[data-block="lesson"]')).toHaveClass(/done/);
  await expect(page.locator('[data-block="opening"]')).toHaveClass(/done/);
  await expect(page.locator('.strk .num')).toHaveText('0 днів'); // без розминки день не зараховано
});

test('партія відкривається на дошці: гортання, список ходів, графік', async ({ page }) => {
  await firstRun(page);
  await page.locator('.gl a').last().click();
  await expect(page).toHaveURL(/#\/games\/\d+/);
  const board = page.locator('.stage .board');
  await expect(board).toBeVisible();
  await expect(page.locator('.graph svg')).toBeVisible();
  await expect(page.locator('[data-nav="prev"]')).toBeDisabled();
  await page.click('[data-nav="next"]');
  await expect(page.locator('.mvl button.on')).toHaveCount(1);
  await expect(board.locator('.sq.lm')).toHaveCount(2);
  await page.click('[data-nav="last"]');
  await expect(page.locator('[data-nav="next"]')).toBeDisabled();
  await page.locator('.mvl button').first().click();
  await expect(page).toHaveURL(/ply=1$/);
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/ply=2$/);
  await noOverflow(page);
  await page.reload();
  await expect(page.locator('.mvl button.on')).toHaveCount(1);
});

test('резервна копія: зберегти, стерти партії, відновити', async ({ page }) => {
  await firstRun(page);
  await page.goto('/#/settings');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="export"]')]);
  const file = await dl.path();
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(backup.app).toBe('shlyah-2100');
  expect(backup.data.games).toHaveLength(3);
  expect(backup.data.games.every((g: any) => g.scan && g.an)).toBe(true);

  await page.click('[data-act="forget"]');
  await page.click('dialog button[value="yes"]');
  await expect(page.getByRole('heading', { name: 'Партій поки немає' })).toBeVisible();

  await page.goto('/#/settings');
  await page.setInputFiles('#imp', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"other"}') });
  await expect(page.getByRole('alert')).toContainText('не резервна копія');
  await page.setInputFiles('#imp', file);
  await page.click('dialog button[value="yes"]');
  await expect(page.locator('.toast')).toContainText('відновлено');
  await page.goto('/#/games');
  await expect(page.getByTestId('progress-label')).toContainText('Розібрано 3 із 3');
  await expect(page.locator('.gl a')).toHaveCount(3);
});

test('тема перемикається і запам\'ятовується; основна – темна', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.click('[data-act="theme"]');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
