import { Chess } from 'chess.js';
import type { Cleanup } from '../app/router';
import { go } from '../app/router';
import { openingDone, state } from '../app/store';
import { numbered } from '../core/notation';
import { findChapter, nextChapter } from '../data/openings';
import { Board } from './board';
import { icon, piece } from './icons';
import { rich } from './ui';

export function openingView(root: HTMLElement, params: string[]): Cleanup {
  const found = findChapter(params[0] || '');
  if (!found) {
    go(`#/train/opening/${nextChapter(state.openings)}`);
    return;
  }
  const { line, chapter, index } = found;
  const me = line.side;
  const n = chapter.moves.length;
  let i = chapter.start; // скільки ходів уже на дошці
  let wrong = 0;
  let wrongMsg = '';
  let saved = false;
  let timer = 0;
  const board = new Board((uci) => onMove(uci));
  const fenAt = (k: number) => {
    const c = new Chess();
    for (let j = 0; j < k; j++) c.move(chapter.moves[j].san);
    return c;
  };
  const mine = (k: number) => !chapter.demo && (k % 2 === 0 ? 'w' : 'b') === me;
  const next = line.chapters[index + 1];

  function show() {
    const c = fenAt(i);
    const done = i >= n;
    if (done && !saved) {
      saved = true;
      void openingDone(chapter.id);
    }
    const hist = c.history({ verbose: true });
    const last = hist[hist.length - 1];
    const myTurn = !done && mine(i);
    const total = chapter.moves.slice(chapter.start).length;
    const log = chapter.moves.slice(chapter.start, i).map((m, k) => {
      const ply = chapter.start + k;
      return `<li class="${ply === i - 1 ? 'cur' : ''}"><b>${numbered(m.san, ply)}</b><span>${m.note ? rich(m.note) : mine(ply) ? 'Твій хід.' : ''}</span></li>`;
    }).join('');
    const lastNote = i > chapter.start ? chapter.moves[i - 1].note : '';
    let ask: string;
    let acts = '';
    if (done) {
      ask = `<section class="g fb ok" data-testid="opening-done" aria-live="polite"><h3>${icon('check')}Лінію пройдено</h3><p>${rich(chapter.outro)}</p>
        ${next ? `<a class="btn btn-1" href="#/train/opening/${next.id}">Далі: ${rich(next.title)}${icon('chev')}</a>` : `<a class="btn btn-1" href="#/train">До занять</a>`}
        <button class="btn btn-2" type="button" data-act="again">${icon('refresh')}Пройти ще раз</button></section>`;
    } else if (chapter.demo) {
      ask = `<section class="g ask"><span class="ico q">${icon('eye')}</span><div><span class="lbl">Показ · так грати не треба</span><h2>${i === chapter.start ? 'Дивись, що буде' : numbered(chapter.moves[i - 1].san, i - 1)}</h2></div><p>${i === chapter.start ? rich(chapter.about) : lastNote ? rich(lastNote) : 'Вимушена відповідь.'}</p></section>`;
      acts = `<div class="acts"><button class="btn btn-1 w" type="button" data-act="step" data-testid="demo-step">Наступний хід${icon('chev')}</button></div>`;
    } else {
      const prompt = myTurn
        ? i === chapter.start || !lastNote ? 'Зроби хід із репертуару.' : rich(lastNote)
        : 'Суперник думає…';
      ask = `<section class="g ask"><span class="ico ${me === 'w' ? 'wt' : 'bk'}">${piece('k', me)}</span><div><span class="lbl">Ти граєш ${me === 'w' ? 'білими' : 'чорними'} · хід ${Math.floor(i / 2) + 1}</span><h2>${myTurn ? 'Твій хід' : 'Хід суперника'}</h2></div>${wrongMsg ? `<p class="no" role="alert"><b>У репертуарі інший хід.</b> ${wrongMsg}</p>` : `<p>${prompt}</p>`}</section>`;
      // повідомлення про хибний хід стає на місце умови: дошка не стрибає, кнопки лишаються під нею
      acts = `<div class="acts"><button class="btn btn-2" type="button" data-act="hint"${myTurn ? '' : ' disabled'}>${icon('bulb')}Підказка</button><button class="btn btn-2" type="button" data-act="reveal"${myTurn ? '' : ' disabled'}>Показати хід</button></div>`;
    }
    root.innerHTML = `<div class="pzh"><a class="bk" href="#/train" aria-label="Назад до занять">${icon('chev')}</a><div><span class="lbl">${rich(line.title)}</span><h1>${rich(chapter.title)}</h1></div></div>
      <div class="dots" role="img" aria-label="Пройдено ${i - chapter.start} із ${total} ходів">${chapter.moves.slice(chapter.start).map((_, k) => `<i class="${chapter.start + k < i ? 'y' : chapter.start + k === i ? 'c' : ''}"></i>`).join('')}</div>
      <div class="pz opn">${ask}<div class="g stage"></div>${acts}${log ? `<ol class="g log" aria-label="Ходи лінії">${log}</ol>` : ''}</div>`;
    root.querySelector('.stage')!.appendChild(board.el);
    board.setPosition(c.fen(), { orientation: me, last: last ? [last.from, last.to] : null, movable: myTurn ? me : null });
    const lg = root.querySelector('.log');
    if (lg) lg.scrollTop = lg.scrollHeight;
    if (!done && !chapter.demo && !myTurn) {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        i++;
        show();
      }, 700);
    }
  }

  function onMove(uci: string) {
    if (i >= n || !mine(i)) return;
    const c = fenAt(i);
    const want = c.moves({ verbose: true }).find((m) => m.san === chapter.moves[i].san)!;
    if (want.from + want.to + (want.promotion || '') === uci) {
      i++;
      wrong = 0;
      wrongMsg = '';
      show();
      return;
    }
    wrong++;
    wrongMsg = wrong >= 2 ? 'Потрібну фігуру підсвічено. Куди вона піде?' : 'У цій лінії ми граємо інакше. Спробуй ще.';
    show();
    if (wrong >= 2) board.mark(want.from);
    else board.flashBad(uci.slice(0, 2));
  }

  const onClick = (e: Event) => {
    const b = (e.target as Element).closest('[data-act]') as HTMLElement | null;
    if (!b || (b as HTMLButtonElement).disabled) return;
    const a = b.dataset.act;
    if (a === 'again') {
      i = chapter.start;
      saved = true;
      wrong = 0;
      wrongMsg = '';
      show();
    } else if (a === 'step') {
      i++;
      show();
    } else if (a === 'hint' && i < n) {
      const want = fenAt(i).moves({ verbose: true }).find((m) => m.san === chapter.moves[i].san)!;
      board.mark(want.from);
    } else if (a === 'reveal' && i < n && mine(i)) {
      i++;
      wrong = 0;
      wrongMsg = '';
      show();
    }
  };
  root.addEventListener('click', onClick);
  show();
  return () => {
    clearTimeout(timer);
    root.removeEventListener('click', onClick);
  };
}
