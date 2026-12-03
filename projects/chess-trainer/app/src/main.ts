import '@fontsource-variable/geologica/wght.css';
import '@fontsource-variable/onest/wght.css';
import './ui/styles.css';
import { route, startRouter } from './app/router';
import { autoSync, load, onChange, state } from './app/store';
import { gameView } from './ui/game';
import { gamesView } from './ui/games';
import { icon, piece } from './ui/icons';
import { lessonView } from './ui/lesson';
import { openingView } from './ui/opening';
import { puzzleView } from './ui/puzzle';
import { settingsView } from './ui/settings';
import { todayView } from './ui/today';
import { trainView } from './ui/train';
import { dbEvents } from './db/db';
import { getTheme, setTheme, updateBar } from './ui/ui';

const NAV = [
  { tab: 'today', href: '#/', label: 'Сьогодні', ic: 'home' },
  { tab: 'train', href: '#/train', label: 'Заняття', ic: 'book' },
  { tab: 'games', href: '#/games', label: 'Партії', ic: 'bars' },
];

function shell(): void {
  const links = NAV.map((n) => `<a href="${n.href}" data-tab="${n.tab}">${icon(n.ic)}${n.label}</a>`).join('');
  document.getElementById('app')!.innerHTML = `<div class="app">
    <nav class="rail" aria-label="Розділи"><span class="ico">${piece('n', 'w')}</span>${links}</nav>
    <main class="main" id="view"></main>
    <nav class="dock" aria-label="Розділи">${links}</nav></div>`;
}

async function boot(): Promise<void> {
  shell();
  const view = document.getElementById('view')!;
  view.innerHTML = '<div class="skel" aria-busy="true" aria-label="Завантаження"></div>';
  document.addEventListener('click', (e) => {
    if ((e.target as Element).closest('[data-act="theme"]')) setTheme(getTheme() === 'dark' ? 'light' : 'dark');
  });
  dbEvents.onOutdated = () => updateBar('Застосунок оновлено в іншій вкладці');
  try {
    await load();
  } catch {
    view.innerHTML = `<section class="g empty"><span class="ico xl">${icon('alert')}</span><h1 style="font-size:22px">Не вдалося відкрити сховище</h1><p>Браузер не дає зберігати дані – так буває в приватному режимі. Відкрий застосунок у звичайному вікні.</p><button class="btn btn-1" type="button" data-act="reload">Спробувати ще</button></section>`;
    view.querySelector('[data-act="reload"]')!.addEventListener('click', () => location.reload());
    return;
  }
  route('/', 'today', 'Сьогодні', todayView);
  route('/train', 'train', 'Заняття', trainView);
  route('/train/warmup', 'train', 'Розминка', puzzleView('warmup'));
  route('/train/free', 'train', 'Задачі', puzzleView('free'));
  route('/train/puzzle/:id', 'train', 'Задача', puzzleView('one'));
  route('/train/lesson', 'train', 'Урок', lessonView);
  route('/train/opening', 'train', 'Дебют', openingView);
  route('/train/opening/:id', 'train', 'Дебют', openingView);
  route('/games', 'games', 'Мої партії', gamesView);
  route('/games/:id', 'games', 'Партія', gameView);
  route('/settings', '', 'Налаштування', settingsView);
  startRouter();
  void autoSync();
  // просимо браузер не чистити сховище, щойно в ньому з'явились дані
  let asked = false;
  onChange(() => {
    if (!asked && state.profile && navigator.storage?.persist) {
      asked = true;
      void navigator.storage.persist();
    }
  });
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    // boot асинхронний: подія load могла вже минути
    const sw = navigator.serviceWorker;
    // якщо сторінкою вже керував service worker, зміна керівника означає нову версію застосунку
    const had = !!sw.controller;
    sw.addEventListener('controllerchange', () => {
      if (had) updateBar('Є оновлення застосунку');
    });
    const reg = (): void => void sw.register(`${import.meta.env.BASE_URL}sw.js`).then((r) => {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void r.update().catch(() => undefined);
      });
    }).catch(() => undefined);
    if (document.readyState === 'complete') reg();
    else window.addEventListener('load', reg, { once: true });
  }
}

void boot();
