/* Storm Click – промо-ролик, напрям A «Табло».
   Увесь кадр – функція часу: window.seek(t) малює стан на секунді t (0…15). Жодних CSS-анімацій
   і таймерів, тому рендер кадр за кадром (render.cjs) щоразу дає той самий файл.
   Гроза – за сценою першого екрана сайту (projects/stormclick-site/site/src/storm.js):
   хмари на value noise, удар зі спалахами, що згасають, підсвітка хмар. */
(() => {
'use strict';

const W = 1080, H = 1920, DUR = 15, FPS = 30;
const RENDER = new URLSearchParams(location.search).has('render');
const q = (s) => document.querySelector(s);
const qa = (s) => Array.from(document.querySelectorAll(s));
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const E = {
  outCubic: (x) => 1 - Math.pow(1 - x, 3),
  inCubic: (x) => x * x * x,
  outExpo: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  outBack: (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); },
};
const pr = (t, t0, d, e) => (e || E.outCubic)(clamp((t - t0) / d));
const F = (n) => n / FPS;

/* ---------- Розклад, секунди. Удари стоять рівно на кадрах ---------- */
const T = {
  hook: F(10),                        // 0,33 – удар у ціну
  s1out: 1.98, s2: 2.2,
  rows: [F(87), F(120), F(153)],      // 2,9 · 4,0 · 5,1 – рядки табло
  note: 5.75,
  s2out: 6.76, s3: 7.0,
  steps: [7.6, 8.3, 9.0, 9.7],        // кроки «Чому так дешево»
  s3out: 10.76, s4: 11.0,
  cta: F(351),                        // 11,7 – удар у кнопку
  far: F(407),                        // 13,57 – далекий відблиск, щоб фінал не завмирав
};

/* ---------- Параметри грози (як на сайті) ---------- */
const TAU = 0.065;       // згасання спалаху, с
const TAIL = 0.65;       // догоряння каналу після останнього спалаху, с
const SKY_MAX = 0.62;    // максимум підсвітки хмар – не сліпить
const DRIFT = 12;        // рух хмар, px/с
const CS = 4, MARGIN = 200;

function mulberry(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function hash(ix, iy) { let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y) {
  let s = 0, amp = 0.5, f = 1;
  for (let o = 0; o < 4; o++) { s += amp * vnoise(x * f + o * 17.3, y * f - o * 9.1); f *= 2.03; amp *= 0.5; const t = x; x = x * 0.8 - y * 0.6; y = t * 0.6 + y * 0.8; }
  return s / 0.94;
}
function sstep(a, b, x) { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); }

/* ---------- Полотна ---------- */
const stage = q('#stage'), safe = q('.safe');
const sky = q('#sky'), sx = sky.getContext('2d');
const fx = q('#fx'), fxc = fx.getContext('2d');
function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

/* Хмари: темний шар (завжди) і підсвічений (для спалаху). Рахуються в 1/4 роздільності. */
const cw = Math.ceil((W + MARGIN) / CS), ch = Math.ceil(H / CS);
let cloudDark, cloudLit;
function buildClouds() {
  cloudDark = mk(cw, ch); cloudLit = mk(cw, ch);
  const dctx = cloudDark.getContext('2d'), lctx = cloudLit.getContext('2d');
  const di = dctx.createImageData(cw, ch), li = lctx.createImageData(cw, ch), dd = di.data, ld = li.data;
  const sc = 340, dens = 1.65, tone = 1.22;   // щільність і тон – як на телефонній версії сайту
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const px = x * CS, py = y * CS, v = py / H;
      // щільна гряда вгорі, рідко за текстом, друга гряда внизу – під інтерфейсом застосунку
      const mask = Math.max(sstep(0.56, 0.02, v), 0.78 * sstep(0.6, 0.96, v), 0.2);
      const n = fbm(px / sc, py / (sc * 0.62));
      const d = Math.min(1, sstep(0.38, 0.78, n * 0.85 + mask * 0.42) * mask * dens);
      if (d <= 0.003) continue;
      const n2 = fbm((px - 26) / sc, (py - 40) / (sc * 0.62));
      const sh = clamp((n - n2) * 6 + 0.5);    // «верх» хмари світліший
      const i = (y * cw + x) * 4;
      dd[i] = (16 + 20 * sh) * tone; dd[i + 1] = (18 + 22 * sh) * tone; dd[i + 2] = (36 + 38 * sh) * tone; dd[i + 3] = 255 * d * 0.92;
      ld[i] = 150 + 80 * sh; ld[i + 1] = 158 + 74 * sh; ld[i + 2] = 255; ld[i + 3] = 255 * Math.min(1, d * (0.45 + 0.75 * sh));
    }
  }
  dctx.putImageData(di, 0, 0); lctx.putImageData(li, 0, 0);
}
const litC = mk(W / CS, H / CS), litX = litC.getContext('2d');

/* Зерно: ховає смуги на темних градієнтах після стиснення в соцмережах */
let grain;
function buildGrain() {
  grain = mk(256, 256);
  const g = grain.getContext('2d'), im = g.createImageData(256, 256), d = im.data, r = mulberry(77);
  for (let i = 0; i < d.length; i += 4) { const lightPx = r() < 0.5; d[i] = d[i + 1] = d[i + 2] = lightPx ? 255 : 0; d[i + 3] = r() * (lightPx ? 5 : 11); }
  g.putImageData(im, 0, 0);
}

/* ---------- Геометрія ---------- */
// положення елемента в координатах кадру; трансформації анімації не враховуються
function box(el) { let x = 0, y = 0, e = el; while (e && e !== stage) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; } return { x, y, w: el.offsetWidth, h: el.offsetHeight }; }
function pt(el, ax, ay) { const b = box(typeof el === 'string' ? q(el) : el); return [b.x + b.w * ax, b.y + b.h * ay]; }

function mkPath(r, a, b, rough, levels) {
  let pts = [a, b], disp = Math.hypot(b[0] - a[0], b[1] - a[1]) * rough;
  for (let i = 0; i < levels; i++) {
    const n = [pts[0]];
    for (let j = 1; j < pts.length; j++) {
      const p = pts[j - 1], e = pts[j], nx = -(e[1] - p[1]), ny = e[0] - p[0], len = Math.hypot(nx, ny) || 1;
      const d = (r() - 0.5) * disp * (r() < 0.15 ? 1.7 : 1);
      n.push([(p[0] + e[0]) / 2 + nx / len * d, (p[1] + e[1]) / 2 + ny / len * d], e);
    }
    pts = n; disp *= 0.52;
  }
  return pts;
}
function mkBolt(def) {
  const r = mulberry(def.seed), a = def.from, b = def.to;
  const main = mkPath(r, a, b, def.rough == null ? 0.12 : def.rough, 7);
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), dir = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const n = def.branches == null ? 3 : def.branches, span = def.span || [0.12, 0.65], br = [];
  for (let i = 0; i < n; i++) {
    const p = main[Math.floor(main.length * (span[0] + (span[1] - span[0]) * (i + r()) / n))];
    const side = def.side || (r() < 0.5 ? -1 : 1);
    const ang = clamp(dir + side * (0.45 + r() * 0.55), 0.3, Math.PI - 0.3);   // гілки завжди йдуть униз
    const len = L * (0.14 + r() * 0.2) * (def.lenK || 1);
    const pts = mkPath(r, p, [p[0] + Math.cos(ang) * len, p[1] + Math.sin(ang) * len], 0.2, 5);
    br.push({ pts, w: 0.5 + r() * 0.2, a: 0.85 });
    if (r() < 0.5) {
      const p2 = pts[Math.floor(pts.length * (0.3 + r() * 0.4))], a2 = clamp(ang - side * (0.4 + r() * 0.5), 0.3, Math.PI - 0.3), l2 = len * (0.35 + r() * 0.3);
      br.push({ pts: mkPath(r, p2, [p2[0] + Math.cos(a2) * l2, p2[1] + Math.sin(a2) * l2], 0.2, 4), w: 0.32, a: 0.6 });
    }
  }
  return { main, br, k: def.k || 2.6, fadeTop: def.fadeTop == null ? 150 : def.fadeTop, y0: a[1] };
}
function line(c, pts, width, color, blur, glow, gs) {
  c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.lineWidth = width; c.strokeStyle = color; c.shadowBlur = blur ? blur * gs : 0; c.shadowColor = glow || 'transparent'; c.stroke();
}
function taper(gc, c, pts, w, a, k, gs) {   // гілки тоншають і гаснуть до кінця
  const n = 3, len = pts.length;
  for (let s = 0; s < n; s++) {
    const seg = pts.slice(Math.floor(s * (len - 1) / n), Math.floor((s + 1) * (len - 1) / n) + 1);
    if (seg.length < 2) continue;
    const f = 1 - s / n * 0.75;
    line(gc, seg, 7 * w * k, 'rgba(124,136,255,' + (0.14 * a * f) + ')', 18 * k, 'rgba(169,139,255,.8)', gs);
    line(c, seg, 2.6 * w * k, 'rgba(190,197,255,' + (0.35 * a * f) + ')', 0, null, 1);
    line(c, seg, Math.max(1.2, 1.7 * w * k * f), 'rgba(255,255,255,' + (0.9 * a * f) + ')', 0, null, 1);
  }
}
// удар малюється один раз у два полотна: ядро (повна роздільність) і світіння (1/4)
const GS = 0.25;
function renderBolts(defs) {
  const core = mk(W, H), glow = mk(W * GS, H * GS), c = core.getContext('2d'), gc = glow.getContext('2d');
  gc.setTransform(GS, 0, 0, GS, 0, 0);
  [c, gc].forEach((x) => { x.lineJoin = 'round'; x.lineCap = 'round'; x.globalCompositeOperation = 'lighter'; });
  let yTop = Infinity, yBot = -Infinity;
  defs.forEach((def) => {
    const b = mkBolt(def), k = b.k;
    const layer = mk(W, H), lc = layer.getContext('2d'), glayer = mk(W * GS, H * GS), lg = glayer.getContext('2d');
    lg.setTransform(GS, 0, 0, GS, 0, 0);
    [lc, lg].forEach((x) => { x.lineJoin = 'round'; x.lineCap = 'round'; x.globalCompositeOperation = 'lighter'; });
    line(lg, b.main, 18 * k, 'rgba(124,136,255,.07)', 44 * k, 'rgba(124,136,255,.8)', GS);
    line(lg, b.main, 7 * k, 'rgba(124,136,255,.22)', 22 * k, 'rgba(169,139,255,1)', GS);
    line(lg, b.main, 3.5 * k, 'rgba(200,206,255,.6)', 8 * k, 'rgba(154,163,255,1)', GS);
    b.br.forEach((x) => taper(lg, lc, x.pts, x.w, x.a, k, GS));
    line(lc, b.main, 4 * k, 'rgba(170,178,255,.28)', 0, null, 1);
    line(lc, b.main, 2.6 * k, 'rgba(214,219,255,.55)', 0, null, 1);
    line(lc, b.main, 1.8 * k, '#FFFFFF', 0, null, 1);
    // верх каналу виходить з хмари, а не обрізаний
    if (b.fadeTop > 0) [lc, lg].forEach((x) => {
      x.shadowBlur = 0; x.globalCompositeOperation = 'destination-in';
      const g = x.createLinearGradient(0, b.y0, 0, b.y0 + b.fadeTop);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
    });
    c.drawImage(layer, 0, 0); gc.setTransform(1, 0, 0, 1, 0, 0); gc.drawImage(glayer, 0, 0); gc.setTransform(GS, 0, 0, GS, 0, 0);
    b.main.forEach((p) => { yTop = Math.min(yTop, p[1]); yBot = Math.max(yBot, p[1]); });
    b.br.forEach((x) => x.pts.forEach((p) => { yBot = Math.max(yBot, p[1]); }));
  });
  return { core, glow, yTop, yBot };
}

/* ---------- Удари ---------- */
let STRIKES = [], priceC = [540, 780];
function buildStrikes() {
  priceC = pt('#price', 0.5, 0.52);
  const price = pt('#price', 0.95, 0.14), btn = pt('#btn', 0.9, 0.03);
  const rowBolt = (i, x0, seed) => ({
    id: 'row' + i, t: T.rows[i], lead: 0.07, pulses: [[0, 1], [0.17, 0.45]], power: 0.5, lit: [1000, 130], litR: 520,
    hit: pt('#row' + (i + 1), 1.0, 0.5), hitR: 190,
    bolts: [{ from: [x0, -60], to: pt('#row' + (i + 1), 1.012, 0.5), seed, k: 1.8, branches: 2, rough: 0.07, span: [0.08, 0.42], side: -1, lenK: 0.6 }],
  });
  STRIKES = [
    { id: 'hook', t: T.hook, lead: 0.09, pulses: [[0, 1], [0.2, 0.55], [0.4, 0.3]], power: 1, lit: [930, 150], litR: 780, hit: price, hitR: 330,
      bolts: [
        { from: [990, -60], to: price, seed: 11, k: 2.7, branches: 3, span: [0.1, 0.55] },
        // канал іде за цифрами (полотно під текстом) і виходить униз – до землі під інтерфейсом застосунку
        { from: price, to: [500, 1990], seed: 4, k: 2.1, branches: 2, rough: 0.1, span: [0.35, 0.8], fadeTop: 0 },
      ] },
    rowBolt(0, 1012, 23), rowBolt(1, 968, 37), rowBolt(2, 1026, 41),
    { id: 'cta', t: T.cta, lead: 0.09, pulses: [[0, 1], [0.2, 0.5]], power: 1, lit: [900, 150], litR: 780, hit: btn, hitR: 330,
      bolts: [{ from: [1004, -60], to: btn, seed: 31, k: 2.7, branches: 2, rough: 0.1, span: [0.1, 0.5], side: -1 }] },
    { id: 'far', t: T.far, lead: 0, pulses: [[0, 0.7], [0.13, 0.4]], power: 0.45, lit: [230, 190], litR: 640, bolts: [] },
  ];
  STRIKES.forEach((s) => {
    s.last = s.pulses[s.pulses.length - 1][0];
    if (s.bolts.length) s.img = renderBolts(s.bolts);
  });
}
// стан удару на секунді t: a – яскравість каналу, sky – підсвітка хмар, grow – наскільки проріс «лідер»
function inten(s, t) {
  const dt = t - s.t;
  if (dt < -s.lead || dt > s.last + TAIL) return null;
  if (dt < 0) return { grow: 1 + dt / s.lead, a: 0.55, sky: 0.1 };
  let a = 0;
  for (const [o, amp] of s.pulses) if (dt >= o) a = Math.max(a, amp * Math.exp(-(dt - o) / TAU));
  const tail = dt > s.last ? clamp(1 - (dt - s.last) / TAIL) : 1;
  return { grow: 1, a: Math.max(a, 0.1 * tail), sky: a };
}
const I = {};   // яскравість кожного удару в поточному кадрі – для елементів розмітки

/* ---------- Небо ---------- */
function radial(c, x, y, r, stops, sy) {
  c.save(); c.translate(x, y); c.scale(1, sy || 1);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
  stops.forEach((s) => g.addColorStop(s[0], s[1]));
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill(); c.restore();
}
function drawSky(t) {
  const c = sx, off = -MARGIN + t * DRIFT, frame = Math.round(t * FPS);
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  c.fillStyle = '#05060B'; c.fillRect(0, 0, W, H);
  // сяйво шторму (на сайті – --glow-storm) і далекий відблиск на обрії
  radial(c, 760, 430, 1100, [[0, 'rgba(124,136,255,.11)'], [0.55, 'rgba(169,139,255,.04)'], [1, 'rgba(5,6,11,0)']]);
  radial(c, 520, 1990, 900, [[0, 'rgba(124,136,255,.2)'], [0.5, 'rgba(124,136,255,.06)'], [1, 'rgba(124,136,255,0)']], 0.45);
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
  c.drawImage(cloudDark, off, 0, cw * CS, ch * CS);

  for (const s of STRIKES) {
    const st = inten(s, t);
    I[s.id] = st ? st.sky : 0;
    if (!st) continue;
    if (st.sky > 0.004) {
      // підсвічені хмари навколо початку удару
      litX.globalCompositeOperation = 'source-over'; litX.clearRect(0, 0, litC.width, litC.height);
      litX.drawImage(cloudLit, off / CS, 0);
      litX.globalCompositeOperation = 'destination-in';
      radial(litX, s.lit[0] / CS, s.lit[1] / CS, s.litR / CS, [[0, 'rgba(0,0,0,1)'], [0.5, 'rgba(0,0,0,.55)'], [1, 'rgba(0,0,0,0)']]);
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = st.sky * SKY_MAX * s.power;
      c.drawImage(litC, 0, 0, W, H);
      c.globalAlpha = 1;
      radial(c, s.lit[0], s.lit[1], s.litR * 0.5, [[0, 'rgba(210,214,255,' + 0.3 * st.sky * s.power + ')'], [1, 'rgba(154,163,255,0)']]);
      if (s.hit) radial(c, s.hit[0], s.hit[1], s.hitR, [[0, 'rgba(200,206,255,' + 0.5 * st.sky + ')'], [0.4, 'rgba(124,136,255,' + 0.2 * st.sky + ')'], [1, 'rgba(124,136,255,0)']]);
    }
    if (s.img) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = clamp(st.a) * (st.grow < 1 ? st.grow * 0.5 : 1);
      c.drawImage(s.img.glow, 0, 0, W, H);
      if (st.grow < 1) { c.beginPath(); c.rect(0, 0, W, s.img.yTop + (s.img.yBot - s.img.yTop) * st.grow); c.clip(); }
      c.globalAlpha = clamp(st.a);
      c.drawImage(s.img.core, 0, 0);
      c.restore();
    }
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  }

  // ореол ціни (сцена 1): спалахує з ударом, тримається, гасне разом зі сценою
  if (t >= T.hook && t < T.s2) {
    const a = (0.2 + 0.34 * I.hook) * (1 - pr(t, T.s1out, T.s2 - T.s1out, E.inCubic));
    c.globalCompositeOperation = 'lighter';
    radial(c, priceC[0], priceC[1], 640, [[0, 'rgba(124,136,255,' + a + ')'], [0.45, 'rgba(150,140,255,' + a * 0.42 + ')'], [1, 'rgba(124,136,255,0)']], 0.6);
    c.globalCompositeOperation = 'source-over';
  }

  // низ кадру темніший – під підпис і кнопки застосунку
  const v = c.createLinearGradient(0, 1300, 0, H);
  v.addColorStop(0, 'rgba(5,6,11,0)'); v.addColorStop(1, 'rgba(5,6,11,.5)');
  c.fillStyle = v; c.fillRect(0, 1300, W, H - 1300);
  // зерно, щокадру зі зсувом
  const gx = (frame * 73) % 256, gy = (frame * 151) % 256;
  c.save(); c.translate(-gx, -gy); c.fillStyle = c.createPattern(grain, 'repeat'); c.fillRect(0, 0, W + 256, H + 256); c.restore();
}

/* ---------- Іскра між кроками (поверх розмітки) ---------- */
let dots = [];
function spark(a, b, k, seed) {
  const tip = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  if (Math.hypot(tip[0] - a[0], tip[1] - a[1]) < 6) return;
  const pts = mkPath(mulberry(seed), a, tip, 0.16, 4), c = fxc;
  c.lineJoin = 'round'; c.lineCap = 'round';
  line(c, pts, 16, 'rgba(124,136,255,.3)', 30, 'rgba(124,136,255,.9)', 1);
  line(c, pts, 7, 'rgba(200,206,255,.75)', 12, 'rgba(154,163,255,1)', 1);
  line(c, pts, 3.4, '#FFFFFF', 0, null, 1);
  c.shadowBlur = 0;
  radial(c, tip[0], tip[1], 46, [[0, 'rgba(255,255,255,.95)'], [0.3, 'rgba(200,206,255,.6)'], [1, 'rgba(124,136,255,0)']]);
}
function drawFx(t) {
  fxc.setTransform(1, 0, 0, 1, 0, 0); fxc.clearRect(0, 0, W, H);
  if (t < T.s3 || t >= T.s3out) return;
  const frame = Math.round(t * FPS), TR = 0.24;   // іскра біжить до кроку 0,24 с
  for (let i = 0; i < dots.length; i++) {
    const t1 = T.steps[i], from = i === 0 ? [dots[0][0], dots[0][1] - 96] : dots[i - 1];
    if (t >= t1 - TR && t < t1 + 0.07) spark(from, dots[i], E.inCubic(clamp((t - (t1 - TR)) / TR)) * 0.985 + 0.015, 500 + frame);
  }
}

/* ---------- Розмітка ---------- */
let el = {};
function rise(node, t, t0, d, dist) {
  const k = pr(t, t0, d || 0.45, E.outExpo);
  node.style.opacity = k.toFixed(3);
  node.style.transform = 'translate3d(0,' + ((1 - k) * (dist == null ? 60 : dist)).toFixed(2) + 'px,0)';
}
const SCENES = [
  { id: 's1', from: 0, to: T.s2, out: T.s1out },
  { id: 's2', from: T.s2, to: T.s3, out: T.s2out },
  { id: 's3', from: T.s3, to: T.s4, out: T.s3out },
  { id: 's4', from: T.s4, to: DUR + 1, out: null },
];
function dom(t) {
  // сцени: повільний наїзд, вихід угору
  for (const sc of SCENES) {
    const node = el[sc.id], on = t >= sc.from && t < sc.to;
    node.style.visibility = on ? 'visible' : 'hidden';
    if (!on) continue;
    const kx = sc.out == null ? 0 : pr(t, sc.out, sc.to - sc.out, E.inCubic);
    const push = 0.982 + 0.018 * clamp((t - sc.from) / (Math.min(sc.to, DUR) - sc.from));   // наїзд закінчується на 1 – текст не виходить за зону
    node.style.opacity = (1 - kx).toFixed(3);
    node.style.transform = 'translate3d(0,' + (-70 * kx).toFixed(2) + 'px,0) scale(' + push.toFixed(5) + ')';
  }

  // 1. Гачок
  rise(el.label, t, -0.2, 0.5);
  const dh = t - T.hook;
  el.price.style.opacity = dh < 0 ? 0 : 1;
  el.price.style.transform = 'scale(' + (1.16 - 0.16 * E.outExpo(clamp(dh / 0.5))).toFixed(4) + ')';
  el.price.style.setProperty('--g', (1 + 0.9 * I.hook).toFixed(3));
  rise(el.chip, t, 0.62, 0.45, 40);

  // 2. Табло
  rise(el.l1, t, T.s2 + 0.02); rise(el.l2, t, T.s2 + 0.12); rise(el.table, t, T.s2 + 0.22, 0.5, 70);
  el.rows.forEach((row, i) => {
    const d = t - T.rows[i], on = d >= 0;
    row.style.setProperty('--on', on ? 1 : 0.16);
    row.style.setProperty('--hl', (on ? Math.min(1, I['row' + i] + 0.3 * Math.exp(-d / 1.0)) : 0).toFixed(3));
    el.prices[i].style.transform = 'scale(' + (on ? 1.22 - 0.22 * E.outExpo(clamp(d / 0.4)) : 1).toFixed(4) + ')';
  });
  rise(el.note2, t, T.note);

  // 3. Чому так дешево
  rise(el.h3, t, T.s3 + 0.02);
  el.steps.forEach((st, i) => {
    const kin = pr(t, T.s3 + 0.2 + i * 0.07, 0.45, E.outExpo), d = t - T.steps[i], on = d >= 0;
    st.style.opacity = (kin * (on ? 1 : 0.42)).toFixed(3);
    st.style.transform = 'translate3d(0,' + ((1 - kin) * 50).toFixed(2) + 'px,0)';
    st.style.setProperty('--hl', (on ? Math.exp(-d / 0.4) : 0).toFixed(3));
    st.classList.toggle('on', on);
  });

  // 4. Заклик
  rise(el.c1, t, T.s4 + 0.02); rise(el.c2, t, T.s4 + 0.1); rise(el.c3, t, T.s4 + 0.18);
  const dc = t - T.cta;
  const press = dc >= 0 ? 1 - 0.08 * Math.exp(-dc / 0.12) * Math.cos(dc * 20) : 1;   // удар втискає кнопку, вона пружинить назад
  el.btn.style.opacity = pr(t, T.s4 + 0.3, 0.16).toFixed(3);
  el.btn.style.transform = 'scale(' + ((0.82 + 0.18 * pr(t, T.s4 + 0.3, 0.4, E.outBack)) * press).toFixed(4) + ')';
  el.btn.style.setProperty('--g', (1 + 1.4 * I.cta).toFixed(3));
  if (dc >= 0 && dc < 0.8) {
    const k = E.outCubic(dc / 0.8);
    el.ring.style.opacity = (0.75 * (1 - k)).toFixed(3);
    el.ring.style.transform = 'scale(' + (1 + 0.1 * k).toFixed(4) + ',' + (1 + 0.5 * k).toFixed(4) + ')';
  } else el.ring.style.opacity = 0;
  rise(el.note4, t, T.cta + 0.16); rise(el.url, t, T.cta + 0.24, 0.5);

  // текст здригається від удару (до 10 px – у безпечній зоні на це є запас 12 px)
  let shx = 0, shy = 0;
  for (const [t0, amp] of [[T.hook, 10], [T.cta, 10], [T.rows[0], 3], [T.rows[1], 3], [T.rows[2], 3]]) {
    const d = t - t0;
    if (d >= 0 && d < 0.4) { const a = amp * Math.exp(-d / 0.09); shx += a * Math.sin(d * 97 + 1.3); shy += a * Math.cos(d * 83 + 0.4); }
  }
  safe.style.transform = fx.style.transform = 'translate3d(' + shx.toFixed(2) + 'px,' + shy.toFixed(2) + 'px,0)';
}

/* ---------- Керування ---------- */
function seek(t) { t = clamp(t, 0, DUR); drawSky(t); drawFx(t); dom(t); }

async function init() {
  const sample = 'Сайт для бізнесу під ключ $100 – від 2–3 дні StormClick storm-click.com ШІ';
  await Promise.all([400, 500, 600].map((w) => document.fonts.load(w + " 48px 'Geologica Variable'", sample)));
  await document.fonts.ready;
  el = {
    s1: q('#s1'), s2: q('#s2'), s3: q('#s3'), s4: q('#s4'),
    label: q('#s1-label'), price: q('#price'), chip: q('#s1-chip'),
    l1: q('#s2-l1'), l2: q('#s2-l2'), table: q('#table'), rows: qa('.row'), prices: qa('.row .p'), note2: q('#s2-note'),
    h3: q('#s3-h'), steps: qa('.step'),
    c1: q('#s4-l1'), c2: q('#s4-l2'), c3: q('#s4-l3'), btn: q('#btn'), ring: q('#ring'), note4: q('#s4-note'), url: q('#url'),
  };
  dots = qa('.step .dot').map((d) => pt(d, 0.5, 0.5));
  buildClouds(); buildGrain(); buildStrikes();
  seek(0);
  if (!RENDER) preview();
  return true;
}

// перегляд у браузері: ролик іде по колу в реальному часі, вписаний у вікно
function preview() {
  const fit = () => { const k = Math.min(innerWidth / W, innerHeight / H); stage.style.transform = 'scale(' + k + ')'; stage.style.marginLeft = Math.max(0, (innerWidth - W * k) / 2) + 'px'; };
  fit(); addEventListener('resize', fit);
  const t0 = performance.now();
  (function loop(now) { seek(((now - t0) / 1000) % DUR); requestAnimationFrame(loop); })(t0);
}

window.seek = seek;
window.PROMO = { W, H, DUR, FPS, T };
window.ready = init();
})();
