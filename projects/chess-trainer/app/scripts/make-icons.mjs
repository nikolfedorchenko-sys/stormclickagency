// Малює PNG-іконки PWA з public/icons/icon.svg (потрібен Playwright із Chromium).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/icons');
const svg = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const page = await browser.newPage();
const shot = async (name, size, pad, square) => {
  await page.setViewportSize({ width: size, height: size });
  const inner = square ? svg.replace(/rx="112"/g, 'rx="0"') : svg;
  await page.setContent(`<body style="margin:0;background:${square ? '#3FC0AF' : 'transparent'};display:grid;place-items:center;width:${size}px;height:${size}px"><div style="width:${size - pad * 2}px;height:${size - pad * 2}px">${inner}</div></body>`);
  await page.screenshot({ path: path.join(dir, name), omitBackground: !square });
};
await shot('icon-192.png', 192, 0, false);
await shot('icon-512.png', 512, 0, false);
await shot('maskable-512.png', 512, 0, true);
await shot('apple-touch-icon.png', 180, 0, true);
await browser.close();
console.log('Іконки готові');
