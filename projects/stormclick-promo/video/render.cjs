// Рендер ролика: знімає сцену кадр за кадром і зводить зі звуком у mp4.
//   node render.cjs                – повний ролик у ../out/stormclick-promo-a.mp4
//   node render.cjs --stills       – кадри перевірки з timeline.js (PNG у ../out/frames/) й аркуш ../out/sheet.png
//   node render.cjs --stills 81,95 – лише названі кадри (номери кадрів, 30 на секунду)
//   node render.cjs --noaudio      – без звукової доріжки
// Потрібні Node з Playwright (Chromium) і ffmpeg. Звук – ../out/audio.wav, його робить python3 audio.py.
const { chromium } = require('playwright');
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const src = fs.readFileSync(path.join(__dirname, 'timeline.js'), 'utf8');
const TL = JSON.parse(src.slice(src.indexOf('= {') + 2, src.lastIndexOf('}') + 1));
const FPS = TL.fps, N = TL.frames, DUR = N / FPS;
const outDir = path.join(__dirname, '..', 'out');
const out = path.join(outDir, 'stormclick-promo-a.mp4');
const audio = path.join(outDir, 'audio.wav');
const fail = (msg) => { console.error('Помилка: ' + msg); process.exit(1); };
// відбиток вихідників: check.cjs порівнює його з записаним у mp4 і бачить, що файл зібрано з іншої сцени
const { sceneHash } = require('./scenehash.cjs');

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const noAudio = process.argv.includes('--noaudio');
  const si = process.argv.indexOf('--stills');
  if (si < 0 && !noAudio && !fs.existsSync(audio)) fail('немає ' + audio + ' – спершу python3 audio.py (або ключ --noaudio)');

  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--font-render-hinting=none'] });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.join(__dirname, 'index.html') + '?render=1');
  await page.evaluate(() => window.ready);
  if (errors.length) fail('сторінка: ' + errors.join('; '));
  if (!(await page.evaluate(() => window.PROMO.fontOk))) fail('шрифт Geologica не завантажився – кадри вийдуть запасним шрифтом');
  const shot = async (n) => { await page.evaluate((t) => window.seek(t), n / FPS); return page.screenshot({ type: 'png' }); };

  if (si >= 0) {
    const list = process.argv[si + 1] && !process.argv[si + 1].startsWith('--') ? process.argv[si + 1].split(',').map(Number) : null;
    const dir = path.join(outDir, 'frames'); fs.mkdirSync(dir, { recursive: true });
    if (!list) for (const f of fs.readdirSync(dir)) if (/^f\d+\.png$/.test(f)) fs.unlinkSync(path.join(dir, f));
    for (const n of list || TL.stills) fs.writeFileSync(path.join(dir, 'f' + String(n).padStart(3, '0') + '.png'), await shot(n));
    await browser.close();
    if (!list) {   // аркуш: усі кадри перевірки, у назві файлу – номер кадру (секунда = номер / 30)
      const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-pattern_type', 'glob', '-i', path.join(dir, 'f*.png'), '-vf', 'scale=360:640,tile=5x4:padding=6:color=0x333344', '-frames:v', '1', path.join(outDir, 'sheet.png')], { stdio: 'inherit' });
      if (r.status !== 0) fail('ffmpeg не зібрав аркуш');
    }
    return;
  }

  const ff = spawn('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
    ...(noAudio ? [] : ['-i', audio]),
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    // якість висока, але з межею бітрейту: 15 с виходять до 30 МБ (соцмережі однаково перекодовують)
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-maxrate', '12M', '-bufsize', '24M', '-profile:v', 'high', '-level', '4.2',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
    '-r', String(FPS), '-g', String(FPS),
    ...(noAudio ? [] : ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000']),
    '-t', String(DUR), '-metadata', 'comment=scene:' + sceneHash(), '-movflags', '+faststart', out,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('close', (code) => (code === 0 ? res() : rej(new Error('ffmpeg: код ' + code)))));

  const started = Date.now();
  for (let i = 0; i < N; i++) {
    const buf = await shot(i);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % 90 === 0) console.log('кадр ' + i + ' з ' + N);
  }
  ff.stdin.end();
  await done;
  const version = await browser.version();
  await browser.close();
  console.log('Готово: ' + out + ' (' + (fs.statSync(out).size / 1048576).toFixed(1) + ' МБ, ' + Math.round((Date.now() - started) / 1000) + ' с' + (noAudio ? ', без звуку' : '') + '; Chromium ' + version + ')');
})().catch((e) => { console.error(e); process.exit(1); });
