import { esc, sanHtml } from '../core/notation';
import { plural, streak } from '../core/plan';
import { state, today } from '../app/store';
import { icon, piece } from './icons';

/** Текст із ходами у фігурних дужках: «Грай {Nf6}» → фігурна нотація. Решта екранується. */
export function rich(text: string): string {
  return esc(text).replace(/\{([^}]+)\}/g, (_m, san) => sanHtml(san.replace(/&#39;/g, "'")));
}

export function setTheme(t: 'dark' | 'light'): void {
  document.documentElement.setAttribute('data-theme', t);
  try {
    localStorage.setItem('theme', t);
  } catch {
    /* приватний режим – тема просто не збережеться */
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#061114' : '#E6F0F1');
}

export const getTheme = () => (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');

/** Верхня смуга головних розділів: назва, серія, тема, налаштування. */
export function topBar(): string {
  const s = streak([...state.days.values()], today());
  const pill = s.count > 0 ? `<span class="pill a" title="Серія">${icon('flame')}${s.count}<span class="w">&nbsp;${plural(s.count, 'день', 'дні', 'днів')}</span><span class="vh"> – серія</span></span>` : '';
  return `<div class="top"><div class="brand"><span class="ico">${piece('n', 'w')}</span>Шлях до 2100</div><div class="top-r">${pill}
    <button class="ibtn" type="button" data-act="theme" aria-label="Перемкнути тему">${icon('sun', 'i-sun')}${icon('moon', 'i-moon')}</button>
    <a class="ibtn" href="#/settings" aria-label="Налаштування">${icon('gear')}</a></div></div>`;
}

let toastTimer = 0;
export function toast(html: string): void {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.innerHTML = html;
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.remove(), 3800);
}

/** Підтвердження небезпечної дії. */
export function confirmDialog(title: string, text: string, okLabel: string): Promise<boolean> {
  return new Promise((res) => {
    const d = document.createElement('dialog');
    d.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="ft"><button class="btn btn-2" type="button" value="no">Скасувати</button><button class="btn btn-w" type="button" value="yes">${esc(okLabel)}</button></div>`;
    document.body.appendChild(d);
    const close = (v: boolean) => {
      d.close();
      d.remove();
      res(v);
    };
    d.addEventListener('click', (e) => {
      const b = (e.target as Element).closest('button');
      if (b) close(b.value === 'yes');
    });
    d.addEventListener('cancel', (e) => {
      e.preventDefault();
      close(false);
    });
    d.showModal();
  });
}

export const API_ERR: Record<string, { title: string; text: string }> = {
  network: { title: 'Немає зв\'язку', text: 'Перевір інтернет і спробуй ще раз. Усе, що вже завантажено, лишається на місці.' },
  notfound: { title: 'Такого ніку немає', text: 'Chess.com не знає гравця з таким ніком. Перевір написання – великі й малі літери не важать.' },
  unavailable: { title: 'Chess.com зараз не відповідає', text: 'Це на їхньому боці. Спробуй за кілька хвилин – твої дані нікуди не дінуться.' },
  limited: { title: 'Chess.com просить зачекати', text: 'Забагато запитів за короткий час. Усе, що вже завантажено, збережено – спробуй за кілька хвилин, і я продовжу з того місяця, де зупинився.' },
};

export function errNote(kind: string, retry = true): string {
  const e = API_ERR[kind] || API_ERR.unavailable;
  if (kind === 'notfound') retry = false; // повтор із тим самим ніком нічого не змінить
  return `<div class="note" role="alert">${icon(kind === 'network' ? 'wifi' : kind === 'limited' ? 'clock' : 'alert')}<div><b>${e.title}</b>${e.text}${retry ? `<div><button class="btn btn-2" type="button" data-act="retry">${icon('refresh')}Спробувати ще</button></div>` : ''}</div></div>`;
}

/** Форма ніку – однакова на «Сьогодні» і в «Партіях». */
export function nickForm(value = '', error = ''): string {
  return `<form class="field" data-form="nick" novalidate>
    <label for="nick">Нік на Chess.com</label>
    <div class="row"><input class="inp" id="nick" name="nick" type="text" inputmode="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="25" placeholder="наприклад, kin_na_f3" value="${esc(value)}"${error ? ' aria-invalid="true" aria-describedby="nick-err"' : ''}>
    <button class="btn btn-1" type="submit">Завантажити партії</button></div>
    ${error ? `<p class="err" id="nick-err" role="alert">${icon('alert')}${esc(error)}</p>` : ''}
  </form>`;
}

export function pct(n: number, of: number): number {
  return of > 0 ? Math.round((n / of) * 100) : 0;
}

/** Число з комою: 0,95. */
export function dec(n: number, digits = 2): string {
  return n.toFixed(digits).replace('.', ',');
}

/** Смуга «є оновлення»: нова версія застосунку вже завантажена, треба лише перезавантажити сторінку. */
export function updateBar(text: string): void {
  if (document.querySelector('.upd')) return;
  const b = document.createElement('div');
  b.className = 'upd';
  b.setAttribute('role', 'status');
  b.innerHTML = `<span>${esc(text)}</span><button class="btn btn-1" type="button">Оновити</button>`;
  b.querySelector('button')!.addEventListener('click', () => location.reload());
  document.body.appendChild(b);
}
