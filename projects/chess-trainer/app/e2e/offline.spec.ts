import { expect, test } from '@playwright/test';
import { tapMove } from './helpers';

// Тут service worker увімкнено: перевіряємо, що оболонка, шрифти й урок відкриваються без мережі.
test.use({ serviceWorkers: 'allow' });

test('без мережі: застосунок відкривається, дебют і урок працюють', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Почнімо з твоїх партій' })).toBeVisible();
  // чекаємо, поки service worker закешує оболонку і візьме сторінку під керування
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
  });
  const cached = await page.evaluate(async () => {
    const keys = await caches.keys();
    const shell = keys.find((k) => k.startsWith('shell-'))!;
    return (await (await caches.open(shell)).keys()).map((r) => new URL(r.url).pathname);
  });
  expect(cached).toContain('/');
  expect(cached).toContain('/theme.js');
  expect(cached.some((p) => /\/assets\/.+\.js$/.test(p))).toBe(true);
  expect(cached.some((p) => /cyrillic.*\.woff2$/.test(p))).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Почнімо з твоїх партій' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => document.fonts.check('600 20px "Geologica Variable"', 'Шлях'))).toBe(true);

  await page.goto('/#/train/opening/b-nc3');
  await expect(page.getByRole('heading', { name: 'Твій хід' })).toBeVisible();
  await tapMove(page, 'f6e4');
  await expect(page.locator('.log')).toBeVisible();

  // приклади уроку лежать окремим файлом – він теж має бути в кеші
  await page.goto('/#/train/lesson');
  await page.click('[data-act="go"]');
  await expect(page.getByTestId('stage').locator('.board')).toBeVisible();

  // без мережі завантаження партій показує зрозумілу помилку з повтором
  await page.goto('/#/games');
  await page.fill('#nick', 'tester');
  await page.click('[data-form="nick"] button[type="submit"]');
  await expect(page.getByRole('alert')).toContainText('Немає зв\'язку', { timeout: 30_000 });
  await expect(page.locator('[data-act="retry"]')).toBeVisible();
  expect(errors).toEqual([]);
});
