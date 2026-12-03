import type { Cleanup } from '../app/router';
import { forgetPlayer, load, onChange, state } from '../app/store';
import { esc } from '../core/notation';
import { plural } from '../core/plan';
import { BackupError, exportBackup, importBackup, validateBackup } from '../db/db';
import { ENGINE_NAME } from '../engine/engine';
import { analyzer } from '../engine/analyzer';
import { icon } from './icons';
import { confirmDialog, getTheme, setTheme, toast } from './ui';

export function settingsView(root: HTMLElement): Cleanup {
  let importErr = '';
  const render = () => {
    const t = getTheme();
    const p = state.profile;
    const analysed = state.games.filter((g) => g.scan).length;
    root.innerHTML = `<div class="pzh"><a class="bk" href="#/" aria-label="Назад">${icon('chev')}</a><div><span class="lbl">Шлях до 2100</span><h1>Налаштування</h1></div></div>
      <div class="set">
        <section class="g"><h2>Тема</h2><div class="seg" role="group" aria-label="Тема оформлення"><button type="button" data-theme-set="dark" aria-pressed="${t === 'dark'}">${icon('moon')}Темна</button><button type="button" data-theme-set="light" aria-pressed="${t === 'light'}">${icon('sun')}Світла</button></div></section>
        <section class="g"><h2>Гравець</h2>${p
          ? `<p>Нік на Chess.com: <b style="color:var(--text);overflow-wrap:anywhere">${esc(p.nick)}</b>. Партій: ${state.games.length}, розібрано: ${analysed}.</p><div class="ft"><a class="btn btn-2" href="#/games">До партій</a><button class="btn btn-w" type="button" data-act="forget">Змінити нік</button></div>`
          : `<p>Нік ще не вказано.</p><div class="ft"><a class="btn btn-1" href="#/games">Додати нік</a></div>`}</section>
        <section class="g"><h2>Резервна копія</h2><p>Усі дані – партії, розбір, прогрес задач і серія – лежать лише в цьому браузері. Збережи копію файлом, щоб перенести їх на інший пристрій або не втратити після очищення браузера.</p>
          <div class="ft"><button class="btn btn-1" type="button" data-act="export">${icon('down')}Зберегти копію</button><label class="btn btn-2" for="imp" tabindex="0" role="button">${icon('up')}Відновити з файла</label><input class="vh" id="imp" type="file" accept="application/json,.json"></div>
          ${importErr ? `<p class="err" role="alert">${icon('alert')}${esc(importErr)}</p>` : ''}</section>
        <section class="g"><h2>Про застосунок</h2><p>Партії беруться з відкритого API Chess.com. Розбір робить ${ENGINE_NAME} просто в браузері – на сервер нічого не надсилається. Рушій поширюється за ліцензією GPL-3.0.</p></section>
      </div>`;
  };
  render();
  const onClick = async (e: Event) => {
    const t = e.target as Element;
    const th = (t.closest('[data-theme-set]') as HTMLElement | null)?.dataset.themeSet;
    if (th) {
      setTheme(th as 'dark' | 'light');
      render();
      (root.querySelector(`[data-theme-set="${th}"]`) as HTMLElement).focus();
      return;
    }
    const a = (t.closest('[data-act]') as HTMLElement | null)?.dataset.act;
    if (a === 'export') {
      const b = await exportBackup();
      const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `shlyah-2100-${b.exportedAt.slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast('Копію збережено у файл.');
    } else if (a === 'forget') {
      const n = state.games.length;
      if (await confirmDialog('Змінити нік?', `Партії цього гравця (${n} ${plural(n, 'партія', 'партії', 'партій')}) і їхній розбір буде видалено. Прогрес задач і серія лишаться.`, 'Видалити партії')) {
        await forgetPlayer();
        location.hash = '#/games';
      }
    }
  };
  const onFile = async (e: Event) => {
    const inp = e.target as HTMLInputElement;
    if (inp.id !== 'imp' || !inp.files || !inp.files[0]) return;
    importErr = '';
    try {
      const raw = JSON.parse(await inp.files[0].text());
      const b = validateBackup(raw);
      const when = new Intl.DateTimeFormat('uk', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(b.exportedAt));
      if (!(await confirmDialog('Відновити з копії?', `Усі теперішні дані буде замінено копією від ${when}: партій – ${b.data.games.length}.`, 'Замінити дані'))) {
        render();
        return;
      }
      await analyzer.stop();
      await importBackup(b);
      await load();
      void analyzer.autoResume();
      toast('Дані відновлено з копії.');
      render();
    } catch (err) {
      importErr = err instanceof BackupError ? err.message : err instanceof SyntaxError ? 'Не вдалося прочитати файл: це не JSON.' : 'Не вдалося відновити дані. Теперішні дані не змінено.';
      render();
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof HTMLElement && e.target.matches('label[for="imp"]')) {
      e.preventDefault();
      (root.querySelector('#imp') as HTMLElement).click();
    }
  };
  root.addEventListener('click', onClick);
  root.addEventListener('change', onFile);
  root.addEventListener('keydown', onKey);
  const off = onChange(() => {
    if (!document.querySelector('dialog[open]')) render();
  });
  return () => {
    off();
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onFile);
    root.removeEventListener('keydown', onKey);
  };
}
