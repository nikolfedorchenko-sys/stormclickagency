// Знімки всіх розділів і станів: телефон 360 і 390, планшет 768, комп'ютер 1440; темна і світла тема.
// Назви з «v» – знімок вікна (видно, що лишається над нижньою панеллю), решта – уся сторінка.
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
// задача з перетворенням пішака – у наборі такої немає
backup.data.puzzles.push({ id: '999:10', fen: '6k1/4P3/6K1/8/8/8/8/8 w - - 0 1', sol: 'e7e8q', solSan: 'e8=Q#', line: ['e8=Q#'], played: 'Kf6', playedUci: 'g6f6', refute: ['Kh7'], type: 'win', ph: 'end', url: 'https://www.chess.com/game/live/999', move: 6, gap: 0.5, mate: 1, src: 'own' });
const fixtures = JSON.parse(fs.readFileSync(new URL('../tests/fixtures/analysed-games.json', import.meta.url), 'utf8')).map((a) => a.raw);
const seeded = path.join(outDir, '_seed.json');
fs.writeFileSync(seeded, JSON.stringify(backup));

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const problems = [];
for (const theme of ['dark', 'light']) {
  for (const vp of [{ n: 'm360', width: 360, height: 740, mobile: true }, { n: 'm390', width: 390, height: 844, mobile: true }, { n: 't768', width: 768, height: 1024, mobile: true }, { n: 'd1440', width: 1440, height: 900, mobile: false }]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.mobile, isMobile: vp.mobile, deviceScaleFactor: vp.mobile ? 2 : 1, serviceWorkers: 'block' });
    await ctx.addInitScript((t) => localStorage.setItem('theme', t), theme);
    // відповідь «Chess.com» міняємо по ходу сценарію
    const A = 'https://api.chess.com/pub/player/tester/games/2026/';
    const J = (r, body, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    let api = (r) => r.abort();
    const tester = (older) => (r) => {
      const u = r.request().url();
      if (u.endsWith('/stats')) return J(r, { chess_rapid: { last: { rating: 1177 }, best: { rating: 1180 } }, tactics: { highest: { rating: 1656 } } });
      if (u.endsWith('/games/archives')) return J(r, { archives: [A + '10', A + '11'] });
      if (u.endsWith('/2026/11')) return J(r, { games: fixtures.slice(0, 5) });
      if (u.endsWith('/2026/10')) return older === 429 ? J(r, {}, 429) : J(r, { games: fixtures.slice(5) });
      return J(r, {}, 404);
    };
    await ctx.route('https://api.chess.com/**', (r) => api(r));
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
    const submit = async (nick) => { await page.fill('#nick', nick); await page.click('[data-form="nick"] button'); };
    await submit('somebody'); await page.waitForSelector('.note', { timeout: 30000 }); await shot('04-games-network-error', false);
    api = (r) => J(r, {}, 404);
    await submit('nobody_here'); await page.waitForSelector('.note >> text=Такого ніку немає'); await shot('04b-nick-notfound', false);
    api = (r) => J(r, {}, 503);
    await submit('somebody'); await page.waitForSelector('.note >> text=не відповідає', { timeout: 30000 }); await shot('04c-api-unavailable', false);
    api = (r) => J(r, {}, 403);
    await submit('somebody'); await page.waitForSelector('.note >> text=просить зачекати'); await shot('04d-api-limited', false);

    // без ніку: чужих задач немає, урок – на навчальних прикладах
    await open('#/train'); await shot('04e-train-no-nick');
    await open('#/train/warmup'); await page.waitForSelector('[data-testid="no-puzzles"]'); await shot('04f-no-puzzles', false);
    await open('#/train/lesson'); await page.waitForSelector('[data-act="go"]'); await shot('04g-lesson-neutral-intro');
    await page.click('[data-act="go"]'); await page.waitForSelector('.stage .board'); await shot('04h-lesson-neutral-reply');
    await page.click('[data-act="show"]'); await shot('04i-lesson-neutral-shown-v', false);

    // рушій не запустився → повтор → розбір іде
    await ctx.route('**/engine/sf-lite.js', (r) => r.fulfill({ status: 500, body: '' }));
    api = tester();
    await open('#/games'); await submit('tester');
    await page.waitForSelector('[data-testid="analysis"][data-status="error"]', { timeout: 60000 }); await shot('04j-engine-failed');
    await ctx.unroute('**/engine/sf-lite.js');
    await page.click('[data-act="resume"]');
    await page.waitForSelector('[data-testid="analysis"][data-status="running"]', { timeout: 60000 });
    await page.screenshot({ path: path.join(outDir, `04k-analysis-progress-v-${vp.n}-${theme}.png`) });
    await shot('04k-analysis-progress');
    await page.click('[data-act="pause"]'); await page.waitForSelector('[data-testid="analysis"][data-status="paused"]', { timeout: 30000 }); await shot('04l-analysis-paused', false);
    // збій місяця посеред завантаження
    await open('#/settings'); await page.click('[data-act="forget"]'); await page.click('dialog button[value="yes"]'); await page.waitForTimeout(400);
    api = tester(429);
    await open('#/games'); await submit('tester');
    await page.waitForSelector('.note >> text=просить зачекати', { timeout: 30000 }); await shot('04m-partial-load', false);
    api = (r) => r.abort();

    // дані з копії
    await open('#/settings');
    await page.setInputFiles('#imp', seeded);
    await page.click('dialog button[value="yes"]');
    await page.waitForSelector('.toast');
    await shot('05-settings');
    await open('#/'); await shot('06-today');
    await open('#/train'); await shot('07-train');
    await open('#/train/warmup'); await page.waitForSelector('.stage .board'); await shot('08-puzzle'); await shot('08v-puzzle', false);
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
      if (i === 1 || !pz) { await page.click('[data-act="reveal"]'); if (i === 1) { await shot('11-puzzle-solved'); await shot('11v-puzzle-solved', false); } }
      else { await tap(pz.sol.slice(0, 2)); await tap(pz.sol.slice(2, 4)); if (pz.sol[4]) await page.click(`[data-promo="${pz.sol[4]}"]`); await page.waitForSelector('[data-testid="solved"]'); if (i === 3) { await shot('11b-puzzle-right'); await shot('11bv-puzzle-right', false); } }
      await page.click('[data-act="next"]');
      await page.waitForTimeout(80);
    }
    await shot('12-summary');
    await open('#/train/lesson'); await shot('13-lesson-intro');
    await page.click('[data-act="go"]'); await shot('14-lesson-reply');
    await page.click('[data-act="show"]'); await shot('15-lesson-reply-shown'); await shot('15v-lesson-reply-shown', false);
    await page.click('[data-act="fix"]'); await shot('16-lesson-fix');
    await page.click('[data-act="show"]'); await shot('16v-lesson-fix-shown', false);
    await open(`#/train/puzzle/${encodeURIComponent('999:10')}`); await page.waitForSelector('.stage .board');
    await move('e7e8'); await page.waitForSelector('.promo'); await shot('16b-promotion', false);
    await open('#/train/opening/b-ng5'); await page.waitForSelector('.stage .board');
    await move('g8f6'); await page.waitForTimeout(900); await move('d7d5'); await page.waitForTimeout(900); await shot('17-opening'); await shot('17v-opening', false);
    await move('f6d5'); await page.waitForTimeout(200); await shot('18-opening-wrong', false);
    await open('#/train/opening/b-liver'); await page.click('[data-act="step"]'); await page.click('[data-act="step"]'); await shot('19-opening-demo');
    await open('#/games'); await page.waitForSelector('[data-testid="diagnosis"]'); await shot('20-games');
    const gid = await page.locator('.gl a .pill.w').first().locator('xpath=..').getAttribute('data-game');
    await open(`#/games/${gid}`); await shot('21-game-start');
    await page.locator('.mvl button.bl').first().click(); await shot('22-game-blunder');
    // інша вкладка відкрила новішу версію бази – смуга «оновити»
    await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('shlyah2100', 2); r.onsuccess = () => { r.result.close(); res(null); }; r.onerror = () => res(null); }));
    await page.waitForSelector('.upd'); await shot('23-update-bar', false);
    await ctx.close();
  }
}
await browser.close();
console.log(problems.length ? 'ПРОБЛЕМИ:\n' + problems.join('\n') : 'Без помилок консолі й горизонтальної прокрутки.');
