import fs from 'node:fs';
import { type Page, expect, test } from '@playwright/test';
import { Chess } from 'chess.js';
import { blunderGames, dragMove, firstRun, mockChessCom, month, neutral, noOverflow, promoPuzzle, puzzles, refuteUci, seedOwn, tapMove, touchDrag } from './helpers';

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
  // у цих трьох партіях грубих помилок немає – чесний порожній стан; діагноз із помилками перевіряє окремий тест
  await expect(page.getByRole('heading', { name: 'Грубих помилок поки не знайдено' })).toBeVisible();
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

test('діагноз із грубими помилками: цифри, типи, партія з позначеною помилкою', async ({ page }) => {
  await mockChessCom(page, { games: blunderGames });
  await page.goto('/');
  await page.fill('#nick', 'tester');
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page.getByTestId('progress-label')).toContainText('Розібрано 3 із 3', { timeout: 110_000 });
  const dg = page.getByTestId('diagnosis');
  await expect(dg).toBeVisible();
  await expect(dg).toContainText('Головна помилка');
  await expect(dg).toContainText('Грубі помилки за типами');
  await expect(dg).toContainText('Помилки з однозначним розв\'язком стають задачами');
  const total = Number((await dg.locator('.typ').locator('xpath=preceding-sibling::span[1]').innerText()).replace(/\D+/g, ''));
  expect(total).toBeGreaterThanOrEqual(3);
  const perType = await dg.locator('.typ li b').allInnerTexts();
  expect(perType.map(Number).reduce((a, b) => a + b, 0)).toBe(total);
  await noOverflow(page);
  // партія з помилкою: позначка в списку, картка «Груба помилка» на дошці
  const row = page.locator('.gl a', { has: page.locator('.pill.w') }).first();
  await expect(row.locator('.pill.w')).toContainText(/помилк/);
  await row.click();
  await expect(page.locator('.graph svg')).toBeVisible();
  await page.locator('.mvl button.bl').first().click();
  await expect(page.getByTestId('blunder')).toContainText('Груба помилка');
  await expect(page.getByTestId('blunder')).toContainText('Шанс на перемогу впав');
  await noOverflow(page);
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
  await expect(page.getByRole('alert')).toContainText('Немає зв\'язку', { timeout: 20_000 });
  await expect(page.locator('[data-act="retry"]')).toBeVisible();

  await page.unroute('https://api.chess.com/**');
  await page.route('https://api.chess.com/**', (r) => r.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: 'x' }));
  await page.fill('#nick', 'tester');
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page.getByRole('alert')).toContainText('Chess.com зараз не відповідає', { timeout: 20_000 });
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
  await seedOwn(page);
  await page.goto('/#/train');
  await expect(page.locator('.hub')).toContainText('10 задач на зівки');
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
    } else if (i === 2) {
      // перетягування: мишею на великому екрані, пальцем на телефоні
      if (page.viewportSize()!.width > 600) await dragMove(page, p.sol);
      else await touchDrag(page, p.sol);
    } else {
      await tapMove(page, p.sol);
    }
    await expect(page.getByTestId('solved')).toBeVisible();
    await expect(page.getByTestId('solved')).toContainText('У партії ти зіграв');
    // дія після розв'язку – над нижньою панеллю, без прокрутки
    await expect(page.getByTestId('next')).toBeInViewport({ ratio: 1 });
    if (page.viewportSize()!.width < 600) {
      const nb = (await page.getByTestId('next').boundingBox())!;
      const dock = (await page.locator('.dock').boundingBox())!;
      expect(nb.y + nb.height).toBeLessThanOrEqual(dock.y);
      await expect(stage.locator('.board')).toBeInViewport({ ratio: 0.95 });
    }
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

/** Проходить урок ходами: за суперника карає помилку, потім знаходить правильний хід. Один приклад – кнопкою «Показати хід». */
async function solveLesson(page: Page, count: number, pool: typeof puzzles): Promise<string[]> {
  await page.goto('/#/train/lesson');
  await page.click('[data-act="go"]');
  const stage = page.getByTestId('stage');
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    await expect(page.getByRole('heading', { name: `Приклад ${i + 1} із ${count}` })).toBeVisible();
    const id = (await stage.getAttribute('data-example'))!;
    ids.push(id);
    const p = pool.find((x) => x.id === id)!;
    await expect(stage).toHaveAttribute('data-phase', 'reply');
    if (i === 1) {
      await page.click('[data-act="show"]');
    } else {
      if (i === 0) {
        // тихий хід за суперника не карає помилку
        await tapMove(page, wrongReply(p));
        await expect(page.getByRole('alert')).toBeVisible();
        await page.waitForTimeout(900);
      }
      await tapMove(page, refuteUci(p));
    }
    await expect(page.getByTestId('lesson-ok')).toBeVisible();
    const next = page.getByTestId('lesson-next');
    await expect(next).toBeInViewport({ ratio: 1 });
    if (page.viewportSize()!.width < 600) {
      const nb = (await next.boundingBox())!;
      const dock = (await page.locator('.dock').boundingBox())!;
      expect(nb.y + nb.height).toBeLessThanOrEqual(dock.y);
    }
    await next.click();
    await expect(stage).toHaveAttribute('data-phase', 'fix');
    if (i === 1) await page.click('[data-act="show"]');
    else await tapMove(page, p.sol);
    await expect(page.getByTestId('lesson-ok')).toBeVisible();
    await noOverflow(page);
    await page.getByTestId('lesson-next').click();
  }
  return ids;
}

/** Тихий хід суперника, який точно нічого не карає. */
function wrongReply(p: (typeof puzzles)[number]): string {
  const c = new Chess(p.fen);
  c.move(p.played);
  const best = c.moves({ verbose: true }).find((m) => m.san === p.refute[0])!;
  const m = c.moves({ verbose: true }).find((x) => !x.captured && !x.san.includes('+') && !x.san.includes('#') && x.san !== p.refute[0] && x.to !== best.to && x.piece === 'p')
    || c.moves({ verbose: true }).find((x) => !x.captured && !x.san.includes('+') && !x.san.includes('#') && x.san !== p.refute[0])!;
  return m.from + m.to + (m.promotion || '');
}

test('урок і дебют закривають день; серія рахується', async ({ page }) => {
  await seedOwn(page);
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

  await solveLesson(page, 6, [...puzzles, ...neutral]);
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

test('без ніку: чужих задач немає, урок – на навчальних прикладах, тексти нейтральні', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Почнімо з твоїх партій' })).toBeVisible();
  await expect(page.locator('.blk s')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('на зівки');
  await page.goto('/#/train');
  await expect(page.locator('.hub')).toContainText('Задачі збираються з твоїх власних партій');
  await expect(page.locator('a[href="#/train/warmup"]')).toHaveCount(0);
  await page.goto('/#/train/warmup');
  await expect(page.getByTestId('no-puzzles')).toBeVisible();
  await page.goto(`/#/train/puzzle/${encodeURIComponent(puzzles[0].id)}`);
  await expect(page.getByRole('heading', { name: 'Цієї задачі вже немає' })).toBeVisible();

  await page.goto('/#/train/lesson');
  await expect(page.locator('.sum')).toContainText('з відомих дебютних пасток');
  const ids = await solveLesson(page, 6, neutral);
  expect(ids.every((id) => neutral.some((n) => n.id === id))).toBe(true);
  await expect(page.getByTestId('lesson-done')).toBeVisible();
  await page.goto('/#/');
  await expect(page.locator('[data-block="lesson"]')).toHaveClass(/done/);
});

test('урок на навчальних прикладах не каже «ти зіграв»', async ({ page }) => {
  await page.goto('/#/train/lesson');
  await page.click('[data-act="go"]');
  await expect(page.getByTestId('stage')).toHaveAttribute('data-phase', 'reply');
  await expect(page.locator('.pz')).not.toContainText('ти зіграв');
  await page.click('[data-act="show"]');
  await expect(page.locator('.pz')).not.toContainText('ти зіграв');
  await expect(page.locator('.pz')).not.toContainText('Це було видно');
});

test('перетворення пішака: вибір фігури і мат', async ({ page }) => {
  await seedOwn(page, [promoPuzzle]);
  await page.goto(`/#/train/puzzle/${encodeURIComponent(promoPuzzle.id)}`);
  const stage = page.getByTestId('stage');
  await expect(stage.locator('.board')).toBeVisible();
  await tapMove(page, 'e7e8');
  const dlg = page.getByRole('dialog', { name: 'На яку фігуру перетворити пішака' });
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-promo]')).toHaveCount(4);
  await dlg.locator('[data-promo="q"]').click();
  await expect(page.getByTestId('solved')).toContainText('Правильно');
  await page.getByTestId('next').click();
  // одиночна задача: після неї – назад, а не «ще 10 задач»
  await expect(page.getByTestId('summary')).toBeVisible();
  await expect(page.getByTestId('summary').locator('[data-act="again"]')).toHaveCount(0);
  await expect(page.getByTestId('summary').getByRole('link', { name: 'До занять' })).toBeVisible();
});

test('збій місяця посеред завантаження: отримане лишається, повтор продовжує', async ({ page }) => {
  const A = 'https://api.chess.com/pub/player/tester/games/2026/';
  let broken = true;
  const calls: string[] = [];
  await page.route('https://api.chess.com/**', async (route) => {
    const url = route.request().url();
    calls.push(url);
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (url.endsWith('/stats')) return json({ chess_rapid: { last: { rating: 1177 }, best: { rating: 1180 } } });
    if (url.endsWith('/games/archives')) return json({ archives: ['08', '09', '10', '11'].map((m) => A + m) });
    if (url.endsWith('/2026/11')) return json({ games: [month.games[0]] });
    if (url.endsWith('/2026/10')) return json({ games: [month.games[1]] });
    if (url.endsWith('/2026/09')) return broken ? json({ message: 'slow down' }, 429) : json({ games: [] });
    if (url.endsWith('/2026/08')) return json({ games: [month.games[2]] });
    return json({}, 404);
  });
  await page.goto('/');
  await page.fill('#nick', 'tester');
  await page.click('[data-form="nick"] button[type="submit"]');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Chess.com просить зачекати', { timeout: 30_000 });
  await expect(alert).toContainText('продовжу з того місяця');
  await expect(page.locator('.gl a')).toHaveCount(2);
  await expect(page.locator('.usr')).toContainText('завантаження не завершено');
  expect(calls.filter((c) => c.endsWith('/2026/09')).length).toBe(3);
  expect(calls.some((c) => c.endsWith('/2026/08'))).toBe(false);
  // перезавантаження сторінки нічого не губить
  await page.reload();
  await expect(page.locator('.gl a')).toHaveCount(2);

  broken = false;
  calls.length = 0;
  await page.click('[data-act="refresh"]');
  await expect(page.locator('.gl a')).toHaveCount(3, { timeout: 30_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(calls.some((c) => c.endsWith('/2026/10'))).toBe(false); // завантажений місяць удруге не качаємо
  await expect(page.locator('.usr')).toContainText('оновлено');
});

test('Chess.com просить зачекати на першому екрані: текст і повтор', async ({ page }) => {
  let ok = false;
  await mockChessCom(page);
  await page.route('https://api.chess.com/**/stats', (r) => (ok ? r.fallback() : r.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, body: 'x' })));
  await page.goto('/');
  await page.fill('#nick', 'tester');
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page.getByRole('alert')).toContainText('Chess.com просить зачекати');
  ok = true;
  await page.click('[data-act="retry"]');
  await expect(page).toHaveURL(/#\/games$/);
  await expect(page.locator('.gl a')).toHaveCount(3);
});

test('чужі дані не виконуються: підроблена адреса партії, підроблена копія, вбудований скрипт', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const evil = JSON.parse(JSON.stringify(month));
  evil.games[0].url = 'https://www.chess.com/game/live/1"onmouseover="window.__x=1" x="';
  evil.games[1].url = 'javascript:window.__x=2';
  await mockChessCom(page);
  await page.route('https://api.chess.com/**/games/2026/11', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(evil) }));
  await page.goto('/');
  await page.fill('#nick', 'tester');
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page).toHaveURL(/#\/games$/);
  // партії з підробленою адресою відкинуто цілком
  await expect(page.locator('.gl a')).toHaveCount(1);
  expect(await page.locator('[onmouseover]').count()).toBe(0);
  expect(await page.locator('a[href^="javascript:"]').count()).toBe(0);

  // копія з розміткою в рейтингу суперника
  await expect(page.getByTestId('progress-label')).toContainText('Розібрано 1 із 1', { timeout: 90_000 });
  await page.goto('/#/settings');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="export"]')]);
  const backup = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  backup.data.games[0].opR = '<img src=x onerror="window.__x=3">';
  await page.setInputFiles('#imp', { name: 'evil.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.getByRole('alert')).toContainText('пошкоджений');
  backup.data.games[0].opR = 1200;
  backup.data.games[0].url = 'https://www.chess.com/game/live/1"onmouseover="window.__x=4';
  await page.setInputFiles('#imp', { name: 'evil2.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.getByRole('alert')).toContainText('пошкоджений');
  await page.goto('/#/games');
  await expect(page.locator('.gl a')).toHaveCount(1);

  // політика безпеки сторінки не дає виконатись вбудованому обробнику, навіть якщо розмітка десь прослизне
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<img src="/nope.png" onerror="window.__x=5">');
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).__x)).toBeUndefined();
  expect(errors).toEqual([]);
});
