#!/usr/bin/env node
// Іконки зі знака (favicon.svg: знак «Ш» з помаранчевим квадратом на графіті) і OG-зображення img/og.jpg 1200×630.
// OG – окрема композиція за брендбуком: графіт, фото першого екрана праворуч, інверсний логотип, H1, підзаголовок, телефон.
// Шрифти Fira – з fonts/ (вбудовуються в сторінку), сервер і мережа не потрібні.
// Запуск із теки site-v7/ (потрібен Playwright):
//   node tools/make-icons-og.cjs && python3 tools/make-favicon-ico.py
const path = require('path');
const fs = require('fs');
function pw() {
  try { return require('playwright'); } catch (e) {
    const g = require('child_process').execSync('npm root -g', { encoding: 'utf8' }).trim();
    return require(path.join(g, 'playwright'));
  }
}
const { chromium } = pw();
const ROOT = path.resolve(__dirname, '..');
const b64 = f => fs.readFileSync(path.join(ROOT, f)).toString('base64');
const MARK = '<path fill="#F3F1EC" d="M0 0H24V76H38V38H62V76H76V0H86L100 14V100H0Z"/><rect fill="#FF5B1F" x="38" y="14" width="24" height="24"/>';
// файл, розмір, поле навколо знака (частка сторони)
const ICONS = [
  ['icons/favicon-16.png', 16, 0.1], ['icons/favicon-32.png', 32, 0.12], ['icons/favicon-48.png', 48, 0.12],
  ['icons/apple-touch-icon.png', 180, 0.2], ['icons/icon-192.png', 192, 0.2], ['icons/icon-512.png', 512, 0.2],
  // maskable: знак у безпечній зоні (коло 80 % у центрі)
  ['icons/maskable-192.png', 192, 0.3], ['icons/maskable-512.png', 512, 0.3]
];
const FONT = ['fira-sans-xc-800-cyrillic', 'fira-sans-xc-800-latin'].map(f => `@font-face{font-family:XC;font-weight:800;src:url(data:font/woff2;base64,${b64('fonts/' + f + '.woff2')}) format("woff2")}`).join('') +
  ['fira-sans-400-cyrillic', 'fira-sans-400-latin', 'fira-sans-600-cyrillic', 'fira-sans-600-latin'].map(f => `@font-face{font-family:FS;font-weight:${f.includes('600') ? 600 : 400};src:url(data:font/woff2;base64,${b64('fonts/' + f + '.woff2')}) format("woff2")}`).join('');

(async () => {
  const br = await chromium.launch();
  const page = await br.newPage();
  for (const [file, size, pad] of ICONS) {
    const p = size * pad, s = size - 2 * p;
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<body style="margin:0;background:#16181C"><svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="display:block"><g transform="translate(${p} ${p}) scale(${s / 100})">${MARK}</g></svg></body>`);
    fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true });
    await page.screenshot({ path: path.join(ROOT, file) });
    console.log(file);
  }
  await page.setViewportSize({ width: 1200, height: 630 });
  const photo = 'data:image/webp;base64,' + b64('img/night-warehouse-1344.webp');
  const logo = 'data:image/svg+xml;base64,' + b64('img/sv-horizontal-inverse.svg');
  await page.setContent(`<style>${FONT}
    body{margin:0;width:1200px;height:630px;background:#16181C;color:#F3F1EC;position:relative;overflow:hidden;font-family:FS}
    .ph{position:absolute;inset:0;background:url(${photo}) 70% 50%/cover}
    .ph::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(22,24,28,.95) 0%,rgba(22,24,28,.78) 40%,rgba(22,24,28,.15) 75%,rgba(22,24,28,0) 100%)}
    .in{position:absolute;left:88px;top:64px;bottom:64px;width:720px;display:flex;flex-direction:column}
    .logo{height:24px;width:auto;align-self:flex-start}
    h1{font:800 92px/.95 XC;margin:auto 0 0;max-width:7.6em}
    p{font-size:26px;line-height:1.35;margin:22px 0 0;max-width:30ch}
    .tel{margin-top:28px;font:600 28px/1 FS;display:flex;align-items:center;gap:14px}
    .tel i{width:14px;height:14px;background:#FF5B1F}
    .tag{position:absolute;right:40px;bottom:28px;font-size:16px;background:rgba(22,24,28,.72);padding:4px 10px}
  </style><div class="ph"></div><div class="in"><img class="logo" src="${logo}" alt=""><h1>Охорона з бойовим досвідом</h1>
    <p>Будмайданчики і техніка, склади й вантажі. Фізична охорона в Києві.</p><div class="tel"><i></i>+380 67 549 5710</div></div><span class="tag">ілюстративне фото</span>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(ROOT, 'img/og.jpg'), type: 'jpeg', quality: 86 });
  console.log('img/og.jpg');
  await br.close();
})();
