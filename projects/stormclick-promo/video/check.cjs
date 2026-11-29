// Самоперевірка ролика за критеріями з ../tz.md. Пише звіт у ../out/check.md і повертає код 1, якщо щось не так.
//   node check.cjs
// Перевіряє сцену (зони, розмір і час читання тексту, факти проти сайту, мову) і готовий mp4
// (параметри, чи він зібраний саме з цієї сцени, спалахи, контраст, звук).
// Кожна перевірка відмовляє, якщо їй нема чого міряти: «нічого не знайшов» – це «ні», а не «так».
const { chromium } = require('playwright');
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const root = path.join(__dirname, '..');
const repo = path.join(root, '..', '..');
const site = path.join(root, '..', 'stormclick-site', 'site');
const mp4 = path.join(root, 'out', 'stormclick-promo-a.mp4');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'promo-check-'));
const tlSrc = fs.readFileSync(path.join(__dirname, 'timeline.js'), 'utf8');
const TL = JSON.parse(tlSrc.slice(tlSrc.indexOf('= {') + 2, tlSrc.lastIndexOf('}') + 1));
const FPS = TL.fps, N = TL.frames, DUR = N / FPS, W = 1080, H = 1920;
// безпечна зона: 14% згори, 35% знизу, 6% ліворуч, 12% праворуч (колонка кнопок TikTok)
const SAFE = { l: W * 0.06, r: W * 0.88, t: H * 0.14, b: H * 0.65 };
const CALM = TL.calm, MATCH = TL.match;   // спокійні кадри для контрасту і кадри для звірки mp4 зі сценою
const { sceneHash } = require('./scenehash.cjs');

const rows = [];
const add = (n, name, ok, detail) => rows.push({ n, name, ok: !!ok, detail });
const run = (cmd, args, opt) => spawnSync(cmd, args, Object.assign({ encoding: 'utf8', maxBuffer: 1 << 29 }, opt));
const text = (r) => (r.stdout || '') + (r.stderr || '');
const nbsp = (s) => s.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };

(async () => {
  /* ================= сцена ================= */
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--font-render-hinting=none'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.join(__dirname, 'index.html') + '?render=1');
  await page.evaluate(() => window.ready);
  const fontOk = await page.evaluate(() => window.PROMO && window.PROMO.fontOk);
  add(0, 'Сцена відкривається без помилок, шрифт завантажено', !errors.length && fontOk, errors.length ? errors.join('; ') : fontOk ? 'помилок немає, Geologica на місці' : 'Geologica не завантажилась');

  const scene = await page.evaluate(({ SAFE, N, FPS }) => {
    const TEXT = '.logo, .label, #price, .chip, .ln, .row .n, .row .t, .row .p, .fine, #s3-h, .step b, .step span, #btn, .url';
    const nodes = Array.from(document.querySelectorAll(TEXT));
    const q = (s) => document.querySelector(s), all = (s) => Array.from(document.querySelectorAll(s));
    const tx = (n) => { const c = n.cloneNode(true); c.querySelectorAll('br').forEach((b) => b.replaceWith(' ')); return c.textContent.replace(/\s+/g, ' ').trim(); };   // перенос рядка – це пробіл
    const vis = (n) => { let o = 1; for (let e = n; e && e.id !== 'stage'; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden') return 0; o *= parseFloat(cs.opacity); } return o; };
    // групи тексту, які людина читає як одне ціле
    const groups = [['підпис гачка', [q('#s1-label')]], ['ціна гачка', [q('#price')]], ['термін гачка', [q('#s1-chip')]], ['заголовок табло', all('#s2 .ln')]]
      .concat(all('.row').map((r, i) => ['рядок табло ' + (i + 1), [r.querySelector('.n'), r.querySelector('.p'), r.querySelector('.t')]]))
      .concat([['примітка про ціни', [q('#s2-note')]], ['заголовок «Чому»', [q('#s3-h')]]])
      .concat(all('.step').map((s, i) => ['крок ' + (i + 1), [s.querySelector('b'), s.querySelector('span')]]))
      .concat([['заголовок заклику', all('#s4 .ln')], ['кнопка', [q('#btn')]], ['примітка заклику', [q('#s4-note')]], ['адреса', [q('#url')]]])
      .map(([name, ns]) => ({ name, ns, chars: ns.map(tx).join(' ').length, frames: 0, first: null }));
    const out = { worst: 0, worstAt: '', minFont: 1e9, minFontAt: '', heights: [], overflow: [] };
    const ink = window.PROMO.priceInk || 0;

    for (const s of all('.scene')) {      // сцена вміщається у відведене місце (за розкладкою, без трансформацій)
      const kids = Array.from(s.children), first = kids[0], last = kids[kids.length - 1], h = last.offsetTop + last.offsetHeight - first.offsetTop;
      out.heights.push(s.id + ' ' + h + '/' + s.clientHeight);
      if (first.offsetTop < 0 || last.offsetTop + last.offsetHeight > s.clientHeight) out.overflow.push(s.id + ': ' + h + ' > ' + s.clientHeight);
    }
    for (let f = 0; f < N; f++) {
      const t = f / FPS; window.seek(t);
      for (const n of nodes) {
        if (vis(n) < 0.05) continue;
        const scale = n.offsetHeight ? n.getBoundingClientRect().height / n.offsetHeight : 1;
        const fs = parseFloat(getComputedStyle(n).fontSize) * scale;       // розмір у кадрі, з масштабом сцени
        if (fs < out.minFont) { out.minFont = fs; out.minFontAt = (n.id || n.className || n.parentElement.className + ' ' + n.tagName.toLowerCase()) + ' @ ' + t.toFixed(2) + ' с'; }
        for (const sm of n.querySelectorAll('small')) { const f2 = parseFloat(getComputedStyle(sm).fontSize) * scale; if (f2 < out.minFont) { out.minFont = f2; out.minFontAt = 'small @ ' + t.toFixed(2) + ' с'; } }
        const range = document.createRange(); range.selectNodeContents(n);
        for (const r of range.getClientRects()) {
          if (r.width < 1) continue;
          const left = n.id === 'price' ? r.left + ink * scale : r.left;     // у ціни рахуємо від краю знака, не від поля літери
          const over = Math.max(SAFE.l - left, r.right - SAFE.r, SAFE.t - r.top, r.bottom - SAFE.b);
          if (over > out.worst) { out.worst = over; out.worstAt = (n.id || n.className) + ' @ ' + t.toFixed(2) + ' с'; }
        }
      }
      for (const g of groups) if (Math.min(...g.ns.map(vis)) >= 0.9) { g.frames++; if (g.first === null) g.first = t; }
    }
    out.groups = groups.map((g) => ({ name: g.name, chars: g.chars, sec: g.frames / FPS, first: g.first }));
    out.t = { label: tx(q('#s1-label')), price: tx(q('#price')), chip: tx(q('#s1-chip')), l1: tx(q('#s2-l1')), l2: tx(q('#s2-l2')),
      rows: all('.row').map((r) => ['.n', '.p', '.t'].map((s) => tx(r.querySelector(s)))), note2: tx(q('#s2-note')), h3: tx(q('#s3-h')),
      steps: all('.step').map((s) => [tx(s.querySelector('b')), tx(s.querySelector('span'))]), cta: all('#s4 .ln').map(tx).join(' '), btn: tx(q('#btn')), note4: tx(q('#s4-note')), url: tx(q('#url')) };
    out.texts = nodes.map(tx);
    return out;
  }, { SAFE, N, FPS });

  add(2, 'Текст у безпечній зоні', scene.worst <= 0.5, scene.worst <= 0.5 ? 'усі ' + N + ' кадрів: жоден рядок не виходить за 14% згори, 35% знизу, 6% ліворуч і 12% праворуч' : 'виліт ' + scene.worst.toFixed(1) + ' px: ' + scene.worstAt);
  add(2, 'Сцени вміщаються в зону', !scene.overflow.length, scene.overflow.length ? scene.overflow.join('; ') : 'висота вмісту / місце, px: ' + scene.heights.join(', '));

  /* ---- факти: кожен текст кадру проти джерел сайту ---- */
  const pricing = fs.readFileSync(path.join(site, 'src', 'pricing.js'), 'utf8');
  const i18n = fs.readFileSync(path.join(site, 'src', 'i18n.js'), 'utf8');
  const item = (id) => { const m = pricing.match(new RegExp("id: '" + id + "', uk: \\[(.*?)\\], en:")); return m ? Array.from(m[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)).map((x) => x[1].replace(/\\'/g, "'")) : null; };
  const key = (k) => { const m = i18n.match(new RegExp("'" + k.replace('.', '\\.') + "': '((?:[^'\\\\]|\\\\.)*)'")); return m ? m[1].replace(/\\'/g, "'").replace(/\\u00A0/g, ' ') : null; };
  const digits = (s) => nbsp(s).replace(/(\d) (?=\d)/g, '$1');      // «$1 000» і «$1000» – одна ціна
  const siteItem = item('site'), crm = item('crm'), T = scene.t, miss = [];
  let checked = 0;
  const eq = (what, got, want, cmp) => { checked++; if (want == null) miss.push(what + ': на сайті не знайдено'); else if (!(cmp || ((a, b) => nbsp(a) === nbsp(b)))(got, want)) miss.push(what + ': у кадрі «' + nbsp(got) + '», на сайті «' + want + '»'); };
  const sameNum = (a, b) => digits(a) === digits(b);
  if (!siteItem || !crm) miss.push('pricing.js: не знайдено послуги site або crm');
  else {
    eq('підпис гачка', T.label.toLowerCase(), key('f1.label'));
    eq('ціна гачка', T.price, siteItem[2], sameNum); eq('термін гачка', T.chip, siteItem[3]);
    eq('заголовок, рядок 1', T.l1, key('hero.title1')); eq('заголовок, рядок 2', T.l2, key('hero.title2'));
    eq('рядок 1, назва', T.rows[0][0], siteItem[0]); eq('рядок 1, ціна', T.rows[0][1], siteItem[2], sameNum); eq('рядок 1, термін', T.rows[0][2], siteItem[3]);
    eq('рядок 2, назва', T.rows[1][0], key('proof.bot')); eq('рядок 2, ціна', T.rows[1][1], key('s2.price'), sameNum); eq('рядок 2, термін', T.rows[1][2], key('s2.time'));
    eq('рядок 3, назва', T.rows[2][0], crm[0].replace('ваш', 'твій')); eq('рядок 3, ціна', T.rows[2][1], crm[2], sameNum); eq('рядок 3, термін', T.rows[2][2], crm[3]);
    ['flow.task', 'flow.ai', 'flow.human', 'flow.done'].forEach((k, i) => eq('крок ' + (i + 1), T.steps[i][0], key(k)));
    eq('кнопка', T.btn, key('cta.quote'));
    const note = key('proof.note') || '';
    if (!note.includes('Ціни орієнтовні') || !T.note2.includes('Ціни орієнтовні')) miss.push('примітка «Ціни орієнтовні» не збігається з сайтом');
    if (!note.includes('15 хвилин') || !T.note4.includes('15 хвилин') || !/безкоштовно/i.test(note) || !/безкоштовно/i.test(T.note4)) miss.push('«безкоштовно, 15 хвилин» не збігається з приміткою сайту');
    if (!fs.readFileSync(path.join(repo, 'agency', 'backlog.md'), 'utf8').includes(T.url)) miss.push('адреси ' + T.url + ' немає в agency/backlog.md');
    // тексти, яких на сайті немає дослівно, – проти copy.json (його міняють лише після «так» власника)
    const own = JSON.parse(fs.readFileSync(path.join(__dirname, 'copy.json'), 'utf8'));
    eq('заголовок «Чому»', T.h3, own['s3-h']); eq('заголовок заклику', T.cta, own.cta); eq('примітка про ціни', T.note2, own.note2); eq('примітка заклику', T.note4, own.note4);
    own.steps.forEach((w, i) => eq('підпис кроку ' + (i + 1), T.steps[i][1], w));
  }
  add(3, 'Ціни, терміни й назви як на сайті', !miss.length, miss.length ? miss.join('; ') : checked + ' текстів звірено: з pricing.js та i18n.js сайту і з copy.json (власні тексти ролика); ' + T.rows.map((r) => nbsp(r.join(' · '))).join(' | '));

  add(4, 'Найменший текст у кадрі ≥ 36 px', scene.minFont >= 36, scene.minFont.toFixed(1) + ' px (' + scene.minFontAt + '), з урахуванням масштабу сцени');

  /* ---- час на екрані і швидкість читання ---- */
  const g = (name) => scene.groups.find((x) => x.name === name);
  const price = g('ціна гачка'), url = g('адреса');
  add(6, 'Ціна в першу секунду, адреса ≥ 2,5 с', price.first !== null && price.first <= 1 && url.first !== null && url.sec >= 2.5,
    (price.first === null ? 'ціна не з\'являється' : 'ціна з ' + price.first.toFixed(2) + ' с') + '; ' + (url.first === null ? 'адреса не з\'являється' : 'адреса стоїть ' + url.sec.toFixed(2) + ' с'));
  const slow = scene.groups.map((x) => Object.assign(x, { cps: x.sec > 0 ? x.chars / x.sec : Infinity }));
  const fast = slow.filter((x) => x.cps > 20), top = slow.slice().sort((a, b) => b.cps - a.cps)[0];
  add(12, 'Кожен текст читається не швидше 20 знаків/с', !fast.length, fast.length ? fast.map((x) => x.name + ': ' + (x.sec ? x.cps.toFixed(0) + ' зн/с за ' + x.sec.toFixed(1) + ' с' : 'не з\'являється')).join('; ')
    : 'найшвидший – ' + top.name + ': ' + top.chars + ' знаків за ' + top.sec.toFixed(1) + ' с (' + top.cps.toFixed(0) + ' зн/с)');

  /* ---- мова: стоп-лист агенції, тире, звертання ---- */
  const allText = scene.texts.join(' \n ').toLowerCase();
  const tokens = allText.split(/[^a-zа-яіїєґ']+/).filter(Boolean);
  const stopMd = fs.readFileSync(path.join(repo, 'agency', 'stop-list.md'), 'utf8').split(/^## 5\./m)[0];     // розділи 1–4: штампи, порожні слова, канцелярит, кальки
  const phrases = new Set();
  for (const line of stopMd.split('\n')) {
    const m = line.match(/^\|([^|]+)\|[^|]+\|\s*$/);
    if (!m || /^[\s-]+$/.test(m[1]) || /Не так/.test(m[1])) continue;
    const cell = m[1], quoted = Array.from(cell.matchAll(/«([^»]+)»/g)).map((x) => x[1]);
    for (let p of quoted.length ? quoted : cell.split(',')) { p = p.replace(/\([^)]*\)/g, '').replace(/[….]+/g, '').toLowerCase().trim(); if (p.length >= 4) phrases.add(p); }
  }
  const hits = Array.from(phrases).filter((p) => (p.includes(' ') ? allText.includes(p) : p.length >= 7 ? tokens.some((w) => w.startsWith(p.slice(0, -2))) : tokens.includes(p)));
  const vy = tokens.filter((w) => /^(ви|вас|вам|вами|ваш|ваша|ваше|ваші|вашого|вашої|вашому|вашій|вашим|вашими|ваших|вашу)$/.test(w) || (w.length >= 5 && /(іть|їть|йте|ьте|жте|вте|ніть)$/.test(w)));
  const langOk = phrases.size > 20 && !allText.includes('—') && !hits.length && !vy.length;
  add(9, 'Тексти: «ти», коротке тире, без стоп-листа', langOk, phrases.size <= 20 ? 'стоп-лист не прочитався (' + phrases.size + ' фраз)'
    : [allText.includes('—') ? 'є довге тире' : '', hits.length ? 'зі стоп-листа: ' + hits.join(', ') : '', vy.length ? 'звертання на «ви»: ' + vy.join(', ') : ''].filter(Boolean).join('; ')
      || 'звірено з ' + phrases.size + ' фразами agency/stop-list.md; довгих тире і звертання на «ви» немає (пошук простий – мову ще дивиться рецензент)');

  /* ---- кадри сцени для звірки з mp4 і контрасту ---- */
  const shot = async (n, file) => { await page.evaluate((t) => window.seek(t), n / FPS); await page.screenshot({ path: file, type: 'png' }); };
  for (const n of MATCH) await shot(n, path.join(tmp, 's' + n + '.png'));
  // контраст: прямокутники й кольори тексту, потім той самий кадр без тексту – справжній фон під літерами
  const TEXTSEL = '.logo, .label, #price, .chip, .ln, .row .n, .row .t, .row .p, .row .p small, .fine, #s3-h, .step b, .step span, #btn, .url';
  const marks = [];
  for (const n of CALM) {
    marks.push(await page.evaluate(({ t, sel }) => {
      window.seek(t);
      const vis = (n) => { let o = 1; for (let e = n; e && e.id !== 'stage'; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden') return 0; o *= parseFloat(cs.opacity); } return o; };
      return Array.from(document.querySelectorAll(sel)).filter((n) => vis(n) >= 0.95).map((n) => { const r = n.getBoundingClientRect(); return { name: n.id || n.className || n.tagName, x: r.left, y: r.top, w: r.width, h: r.height, color: getComputedStyle(n).color.match(/[\d.]+/g).map(Number) }; });
    }, { t: n / FPS, sel: TEXTSEL }));
  }
  await page.addStyleTag({ content: '#stage *{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}#stage svg{visibility:hidden!important}' });
  let cmin = { cr: 99, at: '' }, measured = 0;
  for (let k = 0; k < CALM.length; k++) {
    const file = path.join(tmp, 'c' + k + '.png'); await shot(CALM[k], file);
    const raw = run('ffmpeg', ['-loglevel', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' }).stdout;
    if (!raw || raw.length !== W * H * 3) continue;
    for (const m of marks[k]) {
      const x0 = Math.max(0, Math.floor(m.x)), y0 = Math.max(0, Math.floor(m.y)), x1 = Math.min(W, Math.ceil(m.x + m.w)), y1 = Math.min(H, Math.ceil(m.y + m.h)), ls = [];
      for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const i = (y * W + x) * 3; ls.push(lum(raw[i], raw[i + 1], raw[i + 2])); }
      if (ls.length < 20) continue;
      ls.sort((a, b) => a - b);
      // гірший із двох випадків: текст проти найсвітлішого і проти найтемнішого фону під ним (95-й і 5-й перцентилі)
      const lt = lum(m.color[0], m.color[1], m.color[2]), ratio = (lb) => (Math.max(lt, lb) + 0.05) / (Math.min(lt, lb) + 0.05);
      const cr = Math.min(ratio(ls[Math.floor(ls.length * 0.95)]), ratio(ls[Math.floor(ls.length * 0.05)])); measured++;
      if (cr < cmin.cr) cmin = { cr, at: m.name + ', кадр ' + CALM[k] };
    }
  }
  add(5, 'Контраст тексту ≥ 4,5:1', measured >= 20 && cmin.cr >= 4.5, measured < 20 ? 'виміряно лише ' + measured + ' елементів' : 'найменший – ' + cmin.cr.toFixed(1) + ':1 (' + cmin.at + '); виміряно ' + measured + ' елементів у ' + CALM.length + ' спокійних кадрах, фон – зі знімка без тексту');
  const chromium_v = await browser.version();
  await browser.close();

  /* ================= файл ================= */
  if (!fs.existsSync(mp4)) { add(1, 'Файл mp4', false, 'немає – спершу node render.cjs'); return report(chromium_v); }
  let probe = null; try { probe = JSON.parse(run('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', mp4]).stdout); } catch (e) { /* нижче */ }
  if (!probe || !probe.streams) { add(1, 'Файл mp4', false, 'ffprobe не прочитав файл'); return report(chromium_v); }
  const v = probe.streams.find((s) => s.codec_type === 'video'), a = probe.streams.find((s) => s.codec_type === 'audio');
  const mb = probe.format.size / 1048576, dur = parseFloat(probe.format.duration), frames = parseInt(v.nb_read_frames, 10);
  add(1, 'Файл mp4', v.codec_name === 'h264' && v.width === W && v.height === H && v.r_frame_rate === FPS + '/1' && frames === N && a && a.codec_name === 'aac' && Math.abs(dur - DUR) < 0.05 && mb <= 30,
    v.width + '×' + v.height + ', ' + v.r_frame_rate.replace('/1', '') + ' кадрів/с, ' + frames + ' кадрів, ' + v.codec_name + (a ? ' + ' + a.codec_name : ', без звуку') + ', ' + dur.toFixed(2) + ' с, ' + mb.toFixed(1) + ' МБ');

  // mp4 зібрано саме з цієї сцени: свіжі кадри сцени проти кадрів файлу
  const ps = [];
  for (const n of MATCH) {
    const f = path.join(tmp, 'm' + n + '.png');
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-vf', 'select=eq(n\\,' + n + ')', '-frames:v', '1', f]);
    const m = text(run('ffmpeg', ['-hide_banner', '-i', path.join(tmp, 's' + n + '.png'), '-i', f, '-lavfi', 'psnr', '-f', 'null', '-'])).match(/average:([\d.]+|inf)/);
    ps.push(m ? (m[1] === 'inf' ? 99 : parseFloat(m[1])) : 0);
  }
  const tag = ((probe.format.tags || {}).comment || '').replace('scene:', ''), now = sceneHash(), same = tag === now && Math.min(...ps) >= 37;
  add(1, 'mp4 зібрано з поточної сцени', ps.length === MATCH.length && same, (tag === now ? 'відбиток вихідників збігається (' + now + ')' : 'відбиток у файлі ' + (tag || 'відсутній') + ', у вихідників ' + now) + '; збіг кадрів ' + MATCH.join(', ') + ': ' + ps.map((p) => p.toFixed(1)).join(' / ') + ' дБ (поріг 37)' + (same ? '' : ' – сцену змінено після рендеру, запусти node render.cjs'));

  // спалахи (WCAG 2.3.1): сітка 54×96 блоків у лінійній яскравості; спалах – блок посвітлішав щонайменше на 10% шкали
  const GW = 54, GH = 96, grid = run('ffmpeg', ['-loglevel', 'error', '-i', mp4, '-vf', 'scale=' + GW + ':' + GH + ':flags=area,format=gray', '-f', 'rawvideo', '-'], { encoding: 'buffer' }).stdout;
  if (!grid || grid.length !== N * GW * GH) add(8, 'Спалахів не більше 3 на секунду', false, 'не вдалося прочитати ' + N + ' кадрів із файлу');
  else {
    const L = (f, i) => Math.pow(Math.min(1, Math.max(0, (grid[f * GW * GH + i] - 16) / 219)), 2.4);
    const area = [0];
    for (let f = 1; f < N; f++) { let c = 0; for (let i = 0; i < GW * GH; i++) { let lo = Infinity; for (let b = 1; b <= 3 && f - b >= 0; b++) lo = Math.min(lo, L(f - b, i)); if (L(f, i) - lo >= 0.1) c++; } area.push(c / (GW * GH)); }
    const onsets = []; for (let f = 1; f < N; f++) if (area[f] >= 0.05 && area[f - 1] < 0.05) onsets.push(f);
    let perSec = 0; for (const f of onsets) perSec = Math.max(perSec, onsets.filter((x) => x >= f && x < f + FPS).length);
    add(8, 'Спалахів не більше 3 на секунду', perSec <= 3, 'спалахів площею від 5% кадру: ' + onsets.length + ' (' + onsets.map((f) => (f / FPS).toFixed(2) + ' с').join(', ') + '); найбільше за секунду – ' + perSec + '; найбільша площа – ' + (Math.max(...area) * 100).toFixed(0) + '% кадру');
  }

  // звук
  if (!a) add(10, 'Звук: гучність, піки, тиша наприкінці', false, 'доріжки немає');
  else {
    const eb = text(run('ffmpeg', ['-hide_banner', '-nostats', '-i', mp4, '-af', 'ebur128=peak=true', '-vn', '-f', 'null', '-']));
    const mi = eb.match(/I:\s+(-?[\d.]+) LUFS/g), mp = eb.match(/Peak:\s+(-?[\d.]+) dBFS/g);
    const tail = text(run('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(DUR - 0.3), '-i', mp4, '-af', 'volumedetect', '-vn', '-f', 'null', '-'])).match(/max_volume: (-?[\d.]+|-inf)/);
    if (!mi || !mp || !tail) add(10, 'Звук: гучність, піки, тиша наприкінці', false, 'ffmpeg не повернув вимірів');
    else {
      const I = parseFloat(mi.pop().replace(/[^-\d.]/g, '')), tp = parseFloat(mp.pop().replace(/[^-\d.]/g, '')), tm = tail[1] === '-inf' ? -120 : parseFloat(tail[1]);
      add(10, 'Звук: −16…−13 LUFS, пік ≤ −1 дБ, тиша наприкінці', I >= -16 && I <= -13 && tp <= -1 && tm <= -45, I.toFixed(1) + ' LUFS, справжній пік ' + tp.toFixed(1) + ' дБ, останні 0,3 с – ' + tm.toFixed(0) + ' дБ');
    }
  }
  report(chromium_v);

  function report(chromiumVersion) {
    rows.sort((p, q) => p.n - q.n);
    const ver = (cmd, args) => (text(run(cmd, args)).split('\n')[0] || '').trim();
    const md = ['# Самоперевірка ролика', '', 'Скрипт: `video/check.cjs`. Критерії – з `tz.md`.', '', '| № | Критерій | Результат | Подробиці |', '|---|---|---|---|',
      ...rows.map((r) => '| ' + (r.n || '–') + ' | ' + r.name + ' | ' + (r.ok ? 'так' : '**ні**') + ' | ' + r.detail.replace(/\|/g, '/') + ' |'), '',
      'Скрипт не перевіряє критерії 7 (блискавка не лежить на тексті) і 11 (рецензенти) – їх дивляться по кадрах. Як звучить доріжка, скрипт не чує: він міряє лише гучність, піки й тишу наприкінці.', '',
      'Середовище: Chromium ' + chromiumVersion + ', Playwright ' + require('playwright/package.json').version + ', ' + ver('ffmpeg', ['-version']).replace(/ Copyright.*/, '') + ', Node ' + process.version + ', ' + ver('python3', ['-c', 'import sys, numpy; print("Python", sys.version.split()[0], "numpy", numpy.__version__)']) + '.', ''].join('\n');
    fs.writeFileSync(path.join(root, 'out', 'check.md'), md);
    console.log(md);
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exitCode = rows.every((r) => r.ok) ? 0 : 1;
  }
})().catch((e) => { console.error(e); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(1); });
