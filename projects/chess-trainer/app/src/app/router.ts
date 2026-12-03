// Маршрути через hash: працює на будь-якому статичному хостингу без налаштувань сервера.
export type Cleanup = (() => void) | void;
export type View = (root: HTMLElement, params: string[], query: URLSearchParams) => Cleanup;

interface Route {
  re: RegExp;
  view: View;
  tab: 'today' | 'train' | 'games' | '';
  title: string;
}

const routes: Route[] = [];
let cleanup: Cleanup;

export function route(pattern: string, tab: Route['tab'], title: string, view: View): void {
  routes.push({ re: new RegExp('^' + pattern.replace(/:[a-z]+/g, '([^/]+)') + '$'), view, tab, title });
}

export function go(hash: string): void {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function render(): void {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const root = document.getElementById('view')!;
  let hit = routes.find((r) => r.re.test(path));
  let params: string[] = [];
  if (hit) params = path.match(hit.re)!.slice(1).map(decodeURIComponent);
  else hit = routes[0];
  if (typeof cleanup === 'function') cleanup();
  root.innerHTML = '';
  for (const a of document.querySelectorAll<HTMLElement>('[data-tab]')) {
    const on = a.dataset.tab === hit.tab;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = `${hit.title} – Шлях до 2100`;
  cleanup = hit.view(root, params, new URLSearchParams(qs || ''));
  window.scrollTo(0, 0);
}

export function startRouter(): void {
  window.addEventListener('hashchange', render);
  render();
}
