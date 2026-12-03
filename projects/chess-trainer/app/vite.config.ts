import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Після збірки вписує в sw.js перелік файлів оболонки і версію кешу. Рушій кешується окремо, при першому запуску. */
function swManifest(): Plugin {
  return {
    name: 'sw-manifest',
    apply: 'build',
    closeBundle() {
      const dist = path.resolve(import.meta.dirname, 'dist');
      const swPath = path.join(dist, 'sw.js');
      if (!fs.existsSync(swPath)) return;
      const files: string[] = ['/'];
      const walk = (dir: string) => {
        for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, f.name);
          if (f.isDirectory()) walk(p);
          else {
            const rel = '/' + path.relative(dist, p).split(path.sep).join('/');
            if (rel === '/sw.js' || rel === '/index.html' || rel.startsWith('/engine/')) continue;
            // з шрифтів наперед беремо лише кирилицю й латинку; решта докешується, якщо знадобиться
            if (/\.woff2?$/.test(rel) && !/-(cyrillic|latin|symbols)-wght/.test(rel)) continue;
            files.push(rel);
          }
        }
      };
      walk(dist);
      const version = Date.now().toString(36);
      const eng = crypto.createHash('sha256');
      const engDir = path.join(dist, 'engine');
      if (fs.existsSync(engDir)) for (const f of fs.readdirSync(engDir).sort()) eng.update(f).update(fs.readFileSync(path.join(engDir, f)));
      const sw = fs.readFileSync(swPath, 'utf8').replace('"__PRECACHE__"', JSON.stringify(files)).replace('__VERSION__', version).replace('__ENGINE__', eng.digest('hex').slice(0, 12));
      fs.writeFileSync(swPath, sw);
    },
  };
}

export default defineConfig({
  plugins: [swManifest()],
  build: { target: 'es2022', chunkSizeWarningLimit: 400 },
  server: { port: 5173, strictPort: true },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
} as any);
