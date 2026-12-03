import { Chess } from 'chess.js';
import type { Cleanup } from '../app/router';
import { findPuzzle, onChange, state } from '../app/store';
import { GAME_URL, ecoName } from '../core/chesscom';
import { esc, numbered, sanHtml } from '../core/notation';
import { outcomeOf, replay } from '../core/scan';
import { TYPE_LABEL, endText } from '../core/texts';
import { analyzer } from '../engine/analyzer';
import { Board } from './board';
import { gameDate } from './games';
import { icon } from './icons';

export function gameView(root: HTMLElement, params: string[], query: URLSearchParams): Cleanup {
  const id = params[0];
  const board = new Board();
  let k = Math.max(0, parseInt(query.get('ply') || '0', 10) || 0); // скільки півходів зіграно на дошці
  let fens: string[] = [];
  let ucis: string[] = [];
  let scanned = false;

  const game = () => state.games.find((g) => g.id === id);

  function render() {
    const g = game();
    if (!g) {
      root.innerHTML = `<div class="pzh"><a class="bk" href="#/games" aria-label="Назад до партій">${icon('chev')}</a><div><span class="lbl">Мої партії</span><h1>Партію не знайдено</h1></div></div>
        <section class="g empty"><span class="ico xl">${icon('bars')}</span><h2>Такої партії тут немає</h2><p>Можливо, дані було очищено або посилання застаріло.</p><a class="btn btn-1" href="#/games">До списку партій</a></section>`;
      return;
    }
    if (!fens.length) ({ fens, ucis } = replay(g.moves));
    k = Math.min(k, g.moves.length);
    scanned = !!g.scan;
    const out = outcomeOf(g);
    const how = endText(out, g.myRes, g.opRes);
    const title = `${out === 'win' ? 'Перемога' : out === 'loss' ? 'Поразка' : 'Нічия'}${how ? ` · ${esc(how)}` : ''}`;
    const bl = new Map((g.scan?.blunders || []).map((b) => [b.ply, b]));
    const cur = k > 0 ? bl.get(k - 1) : undefined;
    const mineMove = k > 0 && ((k - 1) % 2 === 0 ? 'w' : 'b') === g.col;
    let info: string;
    if (k === 0) info = `<section class="g fb"><h3>Початкова позиція</h3><p class="m">Гортай стрілками під дошкою або клавішами ← →. Грубі помилки позначено в списку ходів і на графіку.</p></section>`;
    else if (cur) {
      const c = new Chess(cur.fen);
      let best = '';
      if (cur.best) {
        try {
          best = c.move({ from: cur.best.slice(0, 2), to: cur.best.slice(2, 4), promotion: cur.best[4] }).san;
        } catch {
          best = '';
        }
      }
      const pz = findPuzzle(`${g.id}:${cur.ply}`);
      info = `<section class="g fb no" data-testid="blunder"><h3>${icon('alert')}Груба помилка</h3><p>${numbered(cur.san, cur.ply)} – ${TYPE_LABEL[cur.type].toLowerCase()}. Шанс на перемогу впав на ${Math.round(cur.drop * 100)} пунктів.${best ? ` Найсильніше було ${sanHtml(best)}.` : ''}</p>
        ${pz ? `<a class="btn btn-1" href="#/train/puzzle/${encodeURIComponent(pz.id)}">${icon('target')}Розв'язати як задачу</a>` : `<p class="m">Задачею ця позиція не стала: у ній кілька майже рівноцінних ходів.</p>`}</section>`;
    } else {
      const wp = g.scan ? Math.round(g.scan.wp[k] * 100) : null;
      info = `<section class="g fb"><h3>${numbered(g.moves[k - 1], k - 1)}</h3><p class="m">${mineMove ? 'Твій хід.' : 'Хід суперника.'}${wp != null ? ` Твій шанс на перемогу після нього – ${wp}%.` : ''}</p></section>`;
    }
    let graph: string;
    if (g.scan) {
      const wp = g.scan.wp;
      const n = Math.max(1, wp.length - 1);
      const pts = wp.map((w, i) => `${i},${(100 - w * 100).toFixed(1)}`);
      graph = `<section class="g graph"><span class="lbl">Твій шанс на перемогу по ходу партії</span>
        <svg viewBox="0 0 ${n} 100" preserveAspectRatio="none" role="img" aria-label="Графік оцінки. Грубих помилок: ${g.scan.blunders.length}" data-graph>
          <path class="ar" d="M0,100 L${pts.join(' L')} L${n},100 Z"/><path class="ln" d="M${pts.join(' L')}"/><line class="mid" x1="0" y1="50" x2="${n}" y2="50"/>
          ${g.scan.blunders.map((b) => `<line class="bl" x1="${b.ply + 1}" y1="0" x2="${b.ply + 1}" y2="100" style="stroke:var(--warn);stroke-width:2;vector-effect:non-scaling-stroke;opacity:.8"/>`).join('')}
          <line class="cur" x1="${k}" y1="0" x2="${k}" y2="100"/></svg>
        <div class="cap"><span>початок</span><span>${g.scan.blunders.length ? 'червоні позначки – грубі помилки' : 'без грубих помилок'}</span><span>кінець</span></div></section>`;
    } else {
      const a = analyzer.state;
      const busy = a.status === 'running' || a.status === 'starting';
      graph = `<section class="g fb"><h3>Партію ще не розібрано</h3><p class="m">${a.status === 'error' ? 'Рушій не запустився. Спробуй ще раз.' : busy ? (a.currentId === g.id ? 'Розбираю саме її – хвилинку.' : 'Розбір іде, ця партія в черзі. Можна поставити її першою.') : 'Розбір покаже графік оцінки і грубі помилки.'}</p>
        ${busy && a.currentId === g.id ? '<div class="bar ind"><i></i></div>' : `<button class="btn btn-2" type="button" data-act="analyse">${icon('play')}Розібрати зараз</button>`}</section>`;
    }
    let mv = '';
    for (let i = 0; i < g.moves.length; i++) {
      if (i % 2 === 0) mv += `<em>${i / 2 + 1}.</em>`;
      mv += `<button type="button" data-k="${i + 1}" class="${i + 1 === k ? 'on' : ''}${bl.has(i) ? ' bl' : ''}"${bl.has(i) ? ' title="Груба помилка"' : ''}>${sanHtml(g.moves[i])}</button>`;
    }
    root.innerHTML = `<div class="pzh"><a class="bk" href="#/games" aria-label="Назад до партій">${icon('chev')}</a><div><span class="lbl">${g.col === 'w' ? 'Білими' : 'Чорними'} проти <span class="opn">${esc(g.opp)}</span> (${Number(g.opR) || '?'}) · ${gameDate(g)}</span><h1>${title}</h1></div></div>
      <div class="gv"><div class="g stage"></div>
        <div class="nav4" role="group" aria-label="Гортання ходів"><button class="btn btn-2" type="button" data-nav="first" aria-label="На початок"${k === 0 ? ' disabled' : ''}>${icon('chev2', 'rv')}</button><button class="btn btn-2" type="button" data-nav="prev" aria-label="Попередній хід"${k === 0 ? ' disabled' : ''}>${icon('chev', 'rv')}</button><button class="btn btn-2" type="button" data-nav="next" aria-label="Наступний хід"${k === g.moves.length ? ' disabled' : ''}>${icon('chev')}</button><button class="btn btn-2" type="button" data-nav="last" aria-label="У кінець"${k === g.moves.length ? ' disabled' : ''}>${icon('chev2')}</button></div>
        ${info}${graph}
        <div class="g mvl" aria-label="Ходи партії"><div class="mvs">${mv}</div></div>
        <div class="meta"><span class="pill">${esc(ecoName(g.eco))}</span><span class="pill">${icon('clock')}${Math.round(parseInt(g.tc, 10) / 60) || '?'} хв</span>${GAME_URL.test(g.url) ? `<a class="pill a" href="${esc(g.url)}" target="_blank" rel="noopener">${icon('link')}На Chess.com</a>` : ''}</div>
      </div>`;
    root.querySelector('.stage')!.appendChild(board.el);
    const last: [string, string] | null = k > 0 ? [ucis[k - 1].slice(0, 2), ucis[k - 1].slice(2, 4)] : null;
    board.setPosition(fens[k], { orientation: g.col, last });
    if (cur && cur.best) board.setArrows([{ from: cur.best.slice(0, 2), to: cur.best.slice(2, 4) }]);
    root.querySelector('.mvl .on')?.scrollIntoView({ block: 'nearest' });
  }

  const goTo = (n: number) => {
    const g = game();
    if (!g) return;
    k = Math.max(0, Math.min(g.moves.length, n));
    history.replaceState(null, '', `#/games/${encodeURIComponent(id)}?ply=${k}`);
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  };
  const onClick = (e: Event) => {
    const t = e.target as Element;
    const nav = (t.closest('[data-nav]') as HTMLElement | null)?.dataset.nav;
    const g = game();
    if (!g) return;
    if (nav) {
      goTo(nav === 'first' ? 0 : nav === 'prev' ? k - 1 : nav === 'next' ? k + 1 : g.moves.length);
      (root.querySelector(`[data-nav="${nav}"]:not([disabled])`) as HTMLElement | null)?.focus();
      return;
    }
    const mk = (t.closest('[data-k]') as HTMLElement | null)?.dataset.k;
    if (mk) return goTo(+mk);
    if (t.closest('[data-act="analyse"]')) {
      analyzer.prioritize(id);
      void analyzer.start();
      return;
    }
    const svg = t.closest('[data-graph]');
    if (svg) {
      const r = svg.getBoundingClientRect();
      goTo(Math.round(((e as MouseEvent).clientX - r.left) / r.width * g.moves.length));
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLElement && e.target.closest('.board')) return;
    if (e.key === 'ArrowLeft') goTo(k - 1);
    else if (e.key === 'ArrowRight') goTo(k + 1);
  };
  root.addEventListener('click', onClick);
  window.addEventListener('keydown', onKey);
  render();
  const off = onChange(() => {
    const g = game();
    // перемальовуємо лише коли змінився стан розбору цієї партії
    if (!g || !!g.scan !== scanned || !g.scan) {
      const y = window.scrollY;
      render();
      window.scrollTo(0, y);
    }
  });
  return () => {
    off();
    root.removeEventListener('click', onClick);
    window.removeEventListener('keydown', onKey);
  };
}
