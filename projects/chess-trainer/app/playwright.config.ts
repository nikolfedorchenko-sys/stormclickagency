import { defineConfig } from '@playwright/test';

// Наскрізні тести йдуть проти зібраної версії (vite build + preview). Мережу до Chess.com тести підміняють фікстурами.
const launchOptions = process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {};

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  fullyParallel: false,
  workers: 2,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4174', trace: 'off', serviceWorkers: 'block', launchOptions },
  webServer: { command: 'npm run build && npx vite preview --port 4174 --strictPort --bypass-lock', url: 'http://localhost:4174', reuseExistingServer: false, timeout: 120_000 },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
  ],
});
