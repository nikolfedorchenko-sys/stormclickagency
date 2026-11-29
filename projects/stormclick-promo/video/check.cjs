// Самоперевірка ролика за критеріями з ../tz.md. Пише звіт у ../out/check.md.
//   node check.cjs
// Перевіряє сцену (безпечна зона, розмір тексту, ціни, тексти) і готовий файл (параметри, спалахи, звук).
const { chromium } = require('playwright');
const { execFileSync, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const root = path.join(__dirname, '..');
const mp4 = path.join(root, 'out', 'stormclick-promo-a.mp4');
const SAFE = { l: 1080 * 0.06, r: 1080 * 0.94, t: 1920 * 0.14, b: 1920 * 0.65 };
const rows = [];
const add = (n, name, ok, detail) => rows.push({ n, name, ok, detail });
const sh = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 }); return (r.stdout || '') + (r.stderr || ''); };

(async () => {
  /* ---------- сцена ---------- */
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.goto('file://' + path.join(__dirname, 'index.html') + '?render=1');
  await page.evaluate(() => window.ready);
  const scene = await page.evaluate((SAFE) => {
    const TEXT = '.logo, .label, #price, .chip, .ln, .row .n, .row .t, .row .p, .fine, #s3-h, .step b, .step span, #btn, .url';
    const nodes = Array.from(document.querySelectorAll(TEXT));
    const visible = (n) => { let o = 1; for (let e = n; e && e.id !== 'stage'; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden') return 0; o *= parseFloat(cs.opacity); } return o; };
    const out = { worst: 0, worstAt: null, minFont: 1e9, minFontEl: '', urlFrom: null, priceFrom: null, overflow: [] };
    // розмір тексту
    for (const n of document.querySelectorAll(TEXT + ', .row .p small')) { const f = parseFloat(getComputedStyle(n).fontSize); if (f < out.minFont) { out.minFont = f; out.minFontEl = n.className || n.id || n.tagName; } }
    // сцени не переповнені (рахуємо за розкладкою, без трансформацій анімації)
    for (const s of document.querySelectorAll('.scene')) {
      const kids = Array.from(s.children), first = kids[0], last = kids[kids.length - 1];
      const h = last.offsetTop + last.offsetHeight - first.offsetTop;
      out.heights = (out.heights || []).concat(s.id + ' ' + h + '/' + s.clientHeight);
      if (first.offsetTop < 0 || last.offsetTop + last.offsetHeight > s.clientHeight) out.overflow.push(s.id + ': ' + h + ' > ' + s.clientHeight);
    }
    // кожен кадр: видимий текст – у безпечній зоні
    for (let f = 0; f < 450; f++) {
      const t = f / 30; window.seek(t);
      for (const n of nodes) {
        if (visible(n) < 0.05) continue;
        const range = document.createRange(); range.selectNodeContents(n);
        for (const r of range.getClientRects()) {
          if (r.width < 1) continue;
          const over = Math.max(SAFE.l - r.left, r.right - SAFE.r, SAFE.t - r.top, r.bottom - SAFE.b);
          if (over > out.worst) { out.worst = over; out.worstAt = (n.id || n.className) + ' @ ' + t.toFixed(2) + ' с'; }
        }
      }
      if (out.priceFrom === null && visible(document.querySelector('#price')) > 0.9) out.priceFrom = t;
      if (out.urlFrom === null && visible(document.querySelector('#url')) > 0.9) out.urlFrom = t;
    }
    // контраст у спокійних кадрах: колір тексту проти найсвітлішого фону під ним (95-й перцентиль).
    // Фон беремо з полотна неба; для скла, плашки й кнопки – з накладеною поверхнею.
    const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const sky = document.querySelector('#sky').getContext('2d');
    out.contrast = { min: 99, at: '' };
    for (const t of [1.4, 6.4, 10.5, 14.0]) {
      window.seek(t);
      for (const n of document.querySelectorAll(TEXT + ', .row .p small')) {
        if (visible(n) < 0.95) continue;
        const r = n.getBoundingClientRect(), x = Math.max(0, Math.floor(r.left)), y = Math.max(0, Math.floor(r.top));
        const w = Math.min(1080 - x, Math.ceil(r.width)), h = Math.min(1920 - y, Math.ceil(r.height));
        if (w < 2 || h < 2) continue;
        const tc = getComputedStyle(n).color.match(/[\d.]+/g).map(Number), lt = lum(tc[0], tc[1], tc[2]);
        let lb;
        if (n.closest('#btn')) lb = Math.min(lum(0xA4, 0xAC, 0xFF), lum(0x7C, 0x88, 0xFF));   // темний текст на кнопці: гірший випадок – темніший край
        else {
          const surf = n.closest('.glass') ? [34, 38, 66, 0.62] : n.closest('.chip') ? [14, 16, 24, 0.74] : null;
          const d = sky.getImageData(x, y, w, h).data, ls = [];
          for (let i = 0; i < d.length; i += 16) {
            let R = d[i], G = d[i + 1], B = d[i + 2];
            if (surf) { R = R * (1 - surf[3]) + surf[0] * surf[3]; G = G * (1 - surf[3]) + surf[1] * surf[3]; B = B * (1 - surf[3]) + surf[2] * surf[3]; }
            ls.push(lum(R, G, B));
          }
          ls.sort((p, q) => p - q); lb = ls[Math.floor(ls.length * 0.95)];
        }
        const cr = (Math.max(lt, lb) + 0.05) / (Math.min(lt, lb) + 0.05);
        if (cr < out.contrast.min) out.contrast = { min: cr, at: (n.id || n.className || n.tagName) + ' @ ' + t + ' с' };
      }
    }
    out.texts = nodes.map((n) => n.textContent.replace(/\s+/g, ' ').trim());
    out.rows = Array.from(document.querySelectorAll('.row')).map((r) => ['.n', '.p', '.t'].map((q) => r.querySelector(q).textContent.replace(/\s+/g, ' ').trim()));
    return out;
  }, SAFE);
  await browser.close();

  add(2, 'Текст у безпечній зоні', scene.worst <= 0.5, scene.worst <= 0.5 ? 'усі 450 кадрів, жоден рядок не виходить за 14% / 35% / 6%' : 'виліт ' + scene.worst.toFixed(1) + ' px: ' + scene.worstAt);
  add(2, 'Сцени вміщаються в зону', !scene.overflow.length, scene.overflow.length ? scene.overflow.join('; ') : 'висота вмісту / місце, px: ' + scene.heights.join(', '));

  // ціни й терміни – з прайсу сайту
  const pricing = fs.readFileSync(path.join(root, '..', 'stormclick-site', 'site', 'src', 'pricing.js'), 'utf8');
  const proofSrc = fs.readFileSync(path.join(root, '..', 'stormclick-site', 'site', 'index.html'), 'utf8');
  const norm = (s) => s.replace(/\u00a0/g, ' ');
  const want = [['$100', 'кілька годин'], ['від $150', 'від години'], ['від $1 000', '2–3 дні']];
  const priceOk = scene.rows.every((r, i) => norm(r[1]) === want[i][0] && r[2] === want[i][1]) &&
    pricing.includes("'$100', 'кілька годин'") && pricing.includes("'від $1 000', '2–3 дні'") && /від<\/small> \$150/.test(proofSrc) && proofSrc.includes('від години');
  add(3, 'Ціни й терміни як на сайті', priceOk, scene.rows.map((r) => norm(r.join(' · '))).join(' | '));

  add(4, 'Найменший текст ≥ 36 px', scene.minFont >= 36, scene.minFont + ' px (' + scene.minFontEl + ')');

  add(5, 'Контраст тексту ≥ 4,5:1', scene.contrast.min >= 4.5, 'найменший – ' + scene.contrast.min.toFixed(1) + ':1 (' + scene.contrast.at + ')');

  const urlHold = 15 - scene.urlFrom;
  add(6, 'Ціна в першу секунду, адреса ≥ 2,5 с', scene.priceFrom <= 1 && urlHold >= 2.5, 'ціна з ' + scene.priceFrom.toFixed(2) + ' с; адреса стоїть ' + urlHold.toFixed(2) + ' с');

  // тексти: тире, стоп-слова, звертання
  const all = scene.texts.join(' \n ');
  const stop = ['унікальн', 'якісн', 'індивідуальн', 'команда професіоналів', 'найкращ', 'лідер', 'гарантуємо', 'інноваційн', 'революційн'];
  const bad = stop.filter((w) => all.toLowerCase().includes(w));
  const vy = /(^|[^а-яіїєґ])(ви|вас|вам|ваш\S*|назвіть)([^а-яіїєґ]|$)/i.test(all);
  add(9, 'Тексти: «ти», коротке тире, без стоп-слів', !all.includes('—') && !bad.length && !vy, (all.includes('—') ? 'є довге тире; ' : '') + (bad.length ? 'стоп-слова: ' + bad.join(', ') + '; ' : '') + (vy ? 'є звертання на «ви»; ' : '') || 'довгих тире, стоп-слів і «ви» немає');

  /* ---------- файл ---------- */
  if (!fs.existsSync(mp4)) { add(1, 'Файл mp4', false, 'немає – спершу node render.cjs'); return report(); }
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', mp4], { encoding: 'utf8' }));
  const v = probe.streams.find((s) => s.codec_type === 'video'), a = probe.streams.find((s) => s.codec_type === 'audio');
  const mb = probe.format.size / 1048576, dur = parseFloat(probe.format.duration);
  const fileOk = v.codec_name === 'h264' && v.width === 1080 && v.height === 1920 && v.r_frame_rate === '30/1' && a && a.codec_name === 'aac' && Math.abs(dur - 15) < 0.05 && mb <= 30;
  add(1, 'Файл mp4', fileOk, v.width + '×' + v.height + ', ' + v.r_frame_rate.replace('/1', '') + ' кадрів/с, ' + v.codec_name + (a ? ' + ' + a.codec_name : ', без звуку') + ', ' + dur.toFixed(2) + ' с, ' + mb.toFixed(1) + ' МБ');

  // спалахи: середня яскравість кожного кадру; спалах – підйом і спад щонайменше на 10% шкали (WCAG 2.3.1)
  const stats = sh('ffmpeg', ['-hide_banner', '-nostats', '-i', mp4, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-an', '-f', 'null', '-']);
  const y = (stats.match(/YAVG=([\d.]+)/g) || []).map((s) => parseFloat(s.slice(5)) / 255);
  let flashes = [], dir = 0, ext = y[0];
  for (let i = 1; i < y.length; i++) {
    if (dir <= 0 && y[i] - ext >= 0.1) { flashes.push(i / 30); dir = 1; ext = y[i]; }
    else if (dir >= 0 && ext - y[i] >= 0.1) { dir = -1; ext = y[i]; }
    else if ((dir >= 0 && y[i] > ext) || (dir <= 0 && y[i] < ext)) ext = y[i];
  }
  let maxPerSec = 0;
  for (const f of flashes) maxPerSec = Math.max(maxPerSec, flashes.filter((g) => g >= f && g < f + 1).length);
  add(8, 'Спалахів не більше 3 на секунду', maxPerSec <= 3, 'найбільше за секунду: ' + maxPerSec + '; усього спалахів на весь кадр: ' + flashes.length + '; найяскравіший кадр – ' + (Math.max(...y) * 100).toFixed(0) + '% шкали');

  // звук
  if (a) {
    const eb = sh('ffmpeg', ['-hide_banner', '-nostats', '-i', mp4, '-af', 'ebur128=peak=true', '-vn', '-f', 'null', '-']);
    const I = parseFloat((eb.match(/I:\s+(-?[\d.]+) LUFS/g) || []).pop().replace(/[^-\d.]/g, ''));
    const tp = parseFloat((eb.match(/Peak:\s+(-?[\d.]+) dBFS/g) || []).pop().replace(/[^-\d.]/g, ''));
    const tail = sh('ffmpeg', ['-hide_banner', '-nostats', '-ss', '14.7', '-i', mp4, '-af', 'volumedetect', '-vn', '-f', 'null', '-']);
    const tailMax = parseFloat((tail.match(/max_volume: (-?[\d.]+|-inf)/) || [0, '-91'])[1]) || -91;
    add(10, 'Звук: гучність, піки, тиша наприкінці', I >= -16 && I <= -13 && tp <= -1 && tailMax <= -45, I.toFixed(1) + ' LUFS, справжній пік ' + tp.toFixed(1) + ' дБ, остання третина секунди – ' + tailMax.toFixed(0) + ' дБ');
  } else add(10, 'Звук', false, 'доріжки немає');

  report();
  function report() {
    rows.sort((p, q) => p.n - q.n);
    const md = ['# Самоперевірка ролика', '', 'Скрипт: `video/check.cjs`. Критерії – з `tz.md`.', '', '| № | Критерій | Результат | Подробиці |', '|---|---|---|---|',
      ...rows.map((r) => '| ' + r.n + ' | ' + r.name + ' | ' + (r.ok ? 'так' : '**ні**') + ' | ' + r.detail + ' |'), '',
      'Скрипт не перевіряє критерії 7 (блискавка не лежить на тексті) і 11 (рецензенти) – їх дивляться по кадрах. Як звучить доріжка, скрипт теж не чує: він міряє лише гучність, піки й тишу наприкінці.', ''].join('\n');
    fs.writeFileSync(path.join(root, 'out', 'check.md'), md);
    console.log(md);
    process.exitCode = rows.every((r) => r.ok) ? 0 : 1;
  }
})().catch((e) => { console.error(e); process.exit(1); });
