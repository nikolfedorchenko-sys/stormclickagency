// Копіює Stockfish (полегшена однопотокова збірка 17.1, ~7 МБ) у public/engine.
// Файли рушія в репозиторій не кладемо – вони беруться з node_modules перед dev і build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'node_modules/stockfish-lite/src');
const dst = path.join(root, 'public/engine');
const base = fs.readdirSync(src).find((f) => /^stockfish-17\.1-lite-single-.*\.js$/.test(f));
if (!base) throw new Error('Не знайдено збірку stockfish lite-single у node_modules');
fs.mkdirSync(dst, { recursive: true });
fs.copyFileSync(path.join(src, base), path.join(dst, 'sf-lite.js'));
fs.copyFileSync(path.join(src, base.replace(/\.js$/, '.wasm')), path.join(dst, 'sf-lite.wasm'));
fs.copyFileSync(path.join(root, 'node_modules/stockfish-lite/Copying.txt'), path.join(dst, 'LICENSE-GPL-3.0.txt'));
console.log('Рушій скопійовано в public/engine');
