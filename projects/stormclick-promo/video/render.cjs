// Рендер ролика: знімає сцену кадр за кадром і зводить зі звуком у mp4.
//   node render.cjs                  – повний ролик у ../out/stormclick-promo-a.mp4
//   node render.cjs --stills 0.33,5  – лише окремі кадри (PNG) у ../out/frames/
//   node render.cjs --noaudio        – без звукової доріжки
// Потрібні Playwright (Chromium) і ffmpeg. Звук – ../out/audio.wav (python3 audio.py).
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const FPS = 30, DUR = 15, N = FPS * DUR;
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : (process.argv[i + 1] || ''); };
const outDir = path.join(__dirname, '..', 'out');
const out = path.join(outDir, 'stormclick-promo-a.mp4');
const audio = path.join(outDir, 'audio.wav');

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--font-render-hinting=none'] });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.join(__dirname, 'index.html') + '?render=1');
  await page.evaluate(() => window.ready);
  if (errors.length) { console.error('Помилки сторінки:', errors); process.exit(1); }

  const stills = arg('--stills');
  if (stills !== null) {
    const dir = path.join(outDir, 'frames'); fs.mkdirSync(dir, { recursive: true });
    for (const s of stills.split(',')) {
      const t = parseFloat(s);
      await page.evaluate((x) => window.seek(x), t);
      await page.screenshot({ path: path.join(dir, 't' + t.toFixed(2).padStart(5, '0') + '.png') });
    }
    await browser.close();
    return;
  }

  const withAudio = !process.argv.includes('--noaudio') && fs.existsSync(audio);
  const ff = spawn('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
    ...(withAudio ? ['-i', audio] : []),
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    // якість висока, але з межею бітрейту: 15 с виходять до 30 МБ (соцмережі однаково перекодовують)
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-maxrate', '12M', '-bufsize', '24M', '-profile:v', 'high', '-level', '4.2',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
    '-r', String(FPS), '-g', String(FPS),
    ...(withAudio ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000'] : []),
    '-t', String(DUR), '-movflags', '+faststart', out,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('close', (code) => (code === 0 ? res() : rej(new Error('ffmpeg: код ' + code)))));

  const started = Date.now();
  for (let i = 0; i < N; i++) {
    await page.evaluate((x) => window.seek(x), i / FPS);
    const buf = await page.screenshot({ type: 'png' });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % 90 === 0) console.log('кадр ' + i + ' з ' + N);
  }
  ff.stdin.end();
  await done;
  await browser.close();
  console.log('Готово: ' + out + ' (' + (fs.statSync(out).size / 1048576).toFixed(1) + ' МБ, ' + Math.round((Date.now() - started) / 1000) + ' с' + (withAudio ? '' : ', без звуку') + ')');
})().catch((e) => { console.error(e); process.exit(1); });
