// Знімки всіх розділів: телефон 390 і комп'ютер 1440, темна і світла тема.
//   node scripts/shots.mjs <backup.json> <тека для знімків> [url]
// Дані підставляються через «Відновити з файла» – так само, як це зробила б людина.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const [, , backupFile, outDir, base = 'http://localhost:4173'] = process.argv;
fs.mkdirSync(outDir, { recursive: true });
const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
const now = new Date();
backup.data.days = [1, 2, 3, 4, 5].map((i) => ({ date: key(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)), warmup: true, lesson: true }));
backup.data.days.push({ date: key(now), warmup: true });
backup.data.kv.find((k) => k.key === 'profile').value.fetchedAt = Date.now();
const seeded = path.join(outDir, '_seed.json');
fs.writeFileSync(seeded, JSON.stringify(backup));

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const problems = [];
for (const theme of ['dark', 'light']) {
  for (const vp of [{ n: 'm390', width: 390, height: 844, mobile: true }, { n: 'd1440', width: 1440, height: 900, mobile: false }]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.mobile, isMobile: vp.mobile, deviceScaleFactor: vp.mobile ? 2 : 1, serviceWorkers: 'block' });
    await ctx.addInitScript((t) => localStorage.setItem('theme', t), theme);
    await ctx.route('https://api.chess.com/**', (r) => r.abort());
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED/.test(m.text())) problems.push(`${theme}/${vp.n} console: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`${theme}/${vp.n} error: ${e.message}`));
    const shot = async (name, full = true) => {
      await page.waitForTimeout(250);
      await page.evaluate(() => document.querySelector('.toast')?.remove());
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 0) problems.push(`${theme}/${vp.n} ${name}: горизонтальна прокрутка +${over}px`);
      await page.screenshot({ path: path.join(outDir, `${name}-${vp.n}-${theme}.png`), fullPage: full });
    };
    const open = async (hash) => { await page.goto(`${base}/${hash}`); await page.waitForTimeout(300); };
    const sq = (s) => page.locator(`.stage [data-sq="${s}"]`);
    const tap = async (s) => { await sq(s).dispatchEvent('pointerdown', { button: 0, pointerId: 1, isPrimary: true, bubbles: true }); await sq(s).dispatchEvent('pointerup', { pointerId: 1, isPrimary: true, bubbles: true }); };
    const move = async (uci) => { await tap(uci.slice(0, 2)); await tap(uci.slice(2, 4)); };

    // порожні стани
    await open('#/'); await shot('01-today-empty');
    await open('#/games'); await shot('02-games-empty');
    await page.fill('#nick', 'я'); await page.click('[data-form="nick"] button'); await shot('03-games-nick-error', false);
    await page.fill('#nick', 'somebody'); await page.click('[data-form="nick"] button'); await page.waitForSelector('.note'); await shot('04-games-network-error', false);

    // дані з копії
    await open('#/settings');
    await page.setInputFiles('#imp', seeded);
    await page.click('dialog button[value="yes"]');
    await page.waitForSelector('.toast');
    await shot('05-settings');
    await open('#/'); await shot('06-today');
    await open('#/train'); await shot('07-train');
    await open('#/train/warmup'); await page.waitForSelector('.stage .board'); await shot('08-puzzle');
    const sol = async () => page.evaluate(async () => { const s = (await new Promise((res) => { const r = indexedDB.open('shlyah2100'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('session'); q.onsuccess = () => res(q.result); }; })); return s ? s.value.data : null; });
    // хибний хід: перший легальний, що не є розв'язком
    await page.click('[data-act="hint"]'); await shot('09-puzzle-hint', false);
    const first = await page.locator('.stage .sq.can').first().getAttribute('data-sq');
    await tap(first);
    const dst = page.locator('.stage .sq.dst').first();
    if (await dst.count()) { const d = await dst.getAttribute('data-sq'); await tap(d); await page.waitForTimeout(900); await shot('10-puzzle-wrong'); }
    const bundled = JSON.parse(fs.readFileSync(new URL('../src/data/puzzles.json', import.meta.url), 'utf8'));
    for (let i = 0; i < 30; i++) {
      if (await page.locator('[data-testid="summary"]').count()) break;
      const id = await page.locator('[data-testid="stage"]').getAttribute('data-puzzle');
      const pz = bundled.find((x) => x.id === id);
      if (i === 1 || !pz) { await page.click('[data-act="reveal"]'); if (i === 1) await shot('11-puzzle-solved'); }
      else { await tap(pz.sol.slice(0, 2)); await tap(pz.sol.slice(2, 4)); if (pz.sol[4]) await page.click(`[data-promo="${pz.sol[4]}"]`); await page.waitForSelector('[data-testid="solved"]'); if (i === 3) await shot('11b-puzzle-right'); }
      await page.click('[data-act="next"]');
      await page.waitForTimeout(80);
    }
    await shot('12-summary');
    await open('#/train/lesson'); await shot('13-lesson-intro');
    await page.click('[data-act="go"]'); await shot('14-lesson-reply');
    await page.click('[data-act="show"]'); await shot('15-lesson-reply-shown');
    await page.click('[data-act="fix"]'); await shot('16-lesson-fix');
    await open('#/train/opening/b-ng5'); await page.waitForSelector('.stage .board');
    await move('g8f6'); await page.waitForTimeout(900); await move('d7d5'); await page.waitForTimeout(900); await shot('17-opening');
    await move('f6d5'); await page.waitForTimeout(200); await shot('18-opening-wrong', false);
    await open('#/train/opening/b-liver'); await page.click('[data-act="step"]'); await page.click('[data-act="step"]'); await shot('19-opening-demo');
    await open('#/games'); await page.waitForSelector('[data-testid="diagnosis"]'); await shot('20-games');
    const gid = await page.locator('.gl a .pill.w').first().locator('xpath=..').getAttribute('data-game');
    await open(`#/games/${gid}`); await shot('21-game-start');
    await page.locator('.mvl button.bl').first().click(); await shot('22-game-blunder');
    await ctx.close();
  }
}
await browser.close();
console.log(problems.length ? 'ПРОБЛЕМИ:\n' + problems.join('\n') : 'Без помилок консолі й горизонтальної прокрутки.');
