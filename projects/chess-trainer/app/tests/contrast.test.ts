import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.join(__dirname, '../src/ui/styles.css'), 'utf8');

function tokens(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([a-z0-9-]+):([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}
const light = tokens(css.match(/:root\{([^}]+)\}/)![1]);
const dark = { ...light, ...tokens(css.match(/:root\[data-theme="dark"\]\{([^}]+)\}/)![1]) };

type RGB = [number, number, number];
function parse(c: string): { rgb: RGB; a: number } {
  if (c.startsWith('#')) return { rgb: [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as RGB, a: 1 };
  const m = c.match(/rgba?\(([^)]+)\)/)![1].split(',').map(Number);
  return { rgb: [m[0], m[1], m[2]], a: m[3] ?? 1 };
}
const over = (top: string, bottom: RGB): RGB => {
  const t = parse(top);
  return t.rgb.map((v, i) => v * t.a + bottom[i] * (1 - t.a)) as RGB;
};
const lum = (c: RGB) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: RGB, b: RGB) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('контраст тексту не нижчий за 4,5', () => {
  for (const [name, t] of [['світла', light], ['темна', dark]] as const) {
    it(`${name} тема`, () => {
      const bg = parse(t.bg).rgb;
      const surface = parse(t.surface).rgb;
      const backs: Record<string, RGB> = {
        bg, surface,
        glass: over(t.glass, bg), 'glass-2': over(t['glass-2'], bg),
        well: over(t.well, over(t.glass, bg)),
        'acc-soft': over(t['acc-soft'], over(t.glass, bg)),
        'warn-soft': over(t['warn-soft'], over(t.glass, bg)),
      };
      const check = (fg: string, on: string[]) => {
        for (const b of on) expect(ratio(parse(t[fg]).rgb, backs[b]), `${name}: ${fg} на ${b}`).toBeGreaterThanOrEqual(4.5);
      };
      check('text', ['bg', 'surface', 'glass', 'glass-2', 'well']);
      check('muted', ['bg', 'surface', 'glass', 'glass-2', 'well']);
      check('acc-text', ['bg', 'surface', 'glass', 'glass-2', 'acc-soft', 'well']);
      check('warn', ['surface', 'glass', 'glass-2', 'warn-soft']);
      // текст на акцентних кнопках – на обох кінцях градієнта
      for (const a of ['acc-1', 'acc-2']) expect(ratio(parse(t['on-acc']).rgb, parse(t[a]).rgb), `${name}: on-acc на ${a}`).toBeGreaterThanOrEqual(4.5);
    });
  }
});
