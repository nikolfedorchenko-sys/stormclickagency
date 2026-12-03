import { Chess } from 'chess.js';
import type { Cleanup } from '../app/router';
import { closeBlock, dropSession, findPuzzle, allPuzzles, loadSession, saveResults, saveSession, state, today } from '../app/store';
import { explainWrong, refuteText, taskText } from '../core/explain';
import { esc, lineHtml, numbered, sanHtml } from '../core/notation';
import { plural } from '../core/plan';
import { Session, pickSession, pickWarmup, warmupInfo, type SessionSnap } from '../core/session';
import { TYPE_LABEL } from '../core/texts';
import type { Puzzle } from '../core/types';
import { Board } from './board';
import { donut, icon, piece } from './icons';

export const SESSION_SIZE = 10;

type Kind = 'warmup' | 'free' | 'one';

const plyOf = (fen: string) => (parseInt(fen.split(' ')[5], 10) - 1) * 2 + (fen.split(' ')[1] === 'b' ? 1 : 0);

export const CHECKLIST = ['Що в суперника під боєм або без захисту?', 'Які шахи і взяття в мене є?', 'Що суперник зробить у відповідь?'];

export function checklistCard(): string {
  return `<section class="g chk"><h3>Перевір перед ходом</h3><ol>${CHECKLIST.map((q, i) => `<li><span class="ico${i ? ' q' : ''}">${i + 1}</span>${q}</li>`).join('')}</ol></section>`;
}

/** Як дійшли до позиції – останні ходи партії, якщо вона завантажена. */
function howWeGotHere(p: Puzzle): string {
  const g = state.games.find((x) => p.id.startsWith(x.id + ':'));
  if (!g) return '';
  const ply = plyOf(p.fen);
  const from = Math.max(0, ply - 6 - (ply % 2));
  let html = '';
  for (let i = from; i < ply; i++) {
    const last = i === ply - 1;
    if (i % 2 === 0) html += `<span class="m"><em>${i / 2 + 1}.</em>`;
    else if (i === from) html += `<span class="m"><em>${(i - 1) / 2 + 1}...</em>`;
    html += last ? `<span class="last">${sanHtml(g.moves[i])}</span>` : sanHtml(g.moves[i]);
    html += i % 2 === 1 || last ? '</span>' : ' ';
  }
  return `<div class="g moves"><span class="lbl">Як дійшли до позиції</span>${html}</div>`;
}

export function puzzleView(kind: Kind) {
  return (root: HTMLElement, params: string[]): Cleanup => {
    let session: Session | null = null;
    let wrongHtml = '';
    let saved = false;
    let alive = true;
    let timer = 0;
    /** Чи всі задачі розминки – зівки (від цього залежить підпис). */
    let pure = true;
    const narrow = () => window.matchMedia('(max-width: 699px)').matches;
    const board = new Board((uci) => onMove(uci));

    const persist = () => {
      if (kind === 'one' || !session) return;
      void saveSession({ date: today(), kind, data: session.snapshot() });
    };

    const start = async (fresh: boolean) => {
      if (kind === 'one') {
        const p = findPuzzle(params[0]);
        session = p ? new Session([p]) : null;
      } else {
        const snap = fresh ? undefined : await loadSession();
        if (snap && snap.kind === kind && snap.date === today()) session = Session.restore(snap.data as SessionSnap, findPuzzle);
        if (!session) {
          const seed = +today().replace(/-/g, '') + (kind === 'free' ? Date.now() % 1000 : 0);
          const list = kind === 'warmup' ? pickWarmup(allPuzzles(), state.progress, SESSION_SIZE, seed).list : pickSession(allPuzzles(), state.progress, SESSION_SIZE, seed);
          session = list.length ? new Session(list) : null;
        }
      }
      if (!alive) return;
      pure = kind !== 'warmup' || !session || warmupInfo(session.puzzles, session.total).pure;
      saved = false;
      wrongHtml = '';
      show();
    };

    const header = (title: string, lbl: string) =>
      `<div class="pzh">${kind === 'one' ? `<button class="bk" type="button" data-act="back" aria-label="Назад">${icon('chev')}</button>` : `<a class="bk" href="#/train" aria-label="Назад до занять">${icon('chev')}</a>`}<div><span class="lbl">${lbl}</span><h1>${title}</h1></div></div>`;

    /** Посилання на партію, з якої взято єдину задачу сесії. */
    const backToGame = (s: Session): string => {
      const p = s.puzzles[0];
      const g = p && state.games.find((x) => p.id.startsWith(x.id + ':'));
      return g ? `#/games/${encodeURIComponent(g.id)}?ply=${plyOf(p.fen) + 1}` : '';
    };

    function showSummary(s: Session) {
      const sum = s.summary();
      if (!saved) {
        saved = true;
        void saveResults(sum.results);
        if (kind !== 'one') void dropSession();
        if (kind === 'warmup') void closeBlock('warmup');
      }
      const all = sum.firstTry === sum.total;
      const types = sum.missedTypes.length
        ? `<section class="g"><span class="lbl">Що не далося з першої спроби</span><ul class="rows">${sum.missedTypes.map((t) => `<li><span>${TYPE_LABEL[t.type]}</span><b>${t.n}</b></li>`).join('')}</ul><p style="margin-top:12px">Ці задачі повернуться в наступних сесіях.</p></section>`
        : '';
      root.innerHTML = `${header('Підсумок', kind === 'warmup' ? 'Розминка' : 'Задачі')}
        <div class="sum" data-testid="summary"><section class="g res">${donut(sum.firstTry / sum.total, `${sum.firstTry}/${sum.total}`, `${sum.firstTry} із ${sum.total} з першої спроби`)}
          <div><span class="lbl">${kind === 'warmup' ? 'Розминку закрито' : 'Сесію закінчено'}</span><h2>${sum.firstTry} із ${sum.total} – з першої спроби</h2>
          <p>${all ? 'Чисто. Так само перевіряй хід у партії.' : sum.firstTry >= sum.total / 2 ? 'Добре. Там, де схибив, – згадай три питання перед ходом.' : 'Не поспішай: спершу три питання, потім хід.'}</p></div></section>
          ${types}
          <div class="acts">${kind === 'one'
            ? `${backToGame(s) ? `<a class="btn btn-1" href="${backToGame(s)}">Назад до партії</a>` : ''}<a class="btn btn-2" href="#/train">До занять</a>`
            : `<a class="btn btn-1" href="#/">До плану</a><button class="btn btn-2" type="button" data-act="again">Ще задачі</button>`}</div></div>`;
    }

    function show() {
      const s = session;
      if (!s) {
        if (kind === 'one') {
          root.innerHTML = `${header('Задачі немає', 'Задачі')}<section class="g empty"><span class="ico xl">${icon('target')}</span><h2>Цієї задачі вже немає</h2><p>Можливо, дані було очищено. Обери іншу в «Заняттях».</p><a class="btn btn-1" href="#/train">До занять</a></section>`;
          return;
        }
        const left = state.games.filter((g) => !g.scan).length;
        const why = !state.profile ? 'Задачі збираються з твоїх власних партій. Додай нік на Chess.com – розберу партії і зроблю задачі з позицій, де був один явно найсильніший хід.'
          : left ? `Задачі збираються з твоїх партій під час розбору. Ще не розібрано: ${left}. Поки що можна пройти урок або дебют.`
            : 'У розібраних партіях не знайшлося позицій з одним явно найсильнішим ходом. Зіграй ще – нові партії розберуться самі.';
        root.innerHTML = `${header('Задач поки немає', kind === 'warmup' ? 'Розминка' : 'Задачі')}<section class="g empty" data-testid="no-puzzles"><span class="ico xl">${icon('target')}</span><h2>Спершу потрібні твої партії</h2><p>${why}</p>
          <div class="ft"><a class="btn btn-1" href="#/games">${state.profile ? 'До партій' : 'Додати нік'}</a><a class="btn btn-2" href="#/train/lesson">До уроку</a></div></section>`;
        return;
      }
      if (s.finished) return showSummary(s);
      const p = s.current!;
      const turn = p.fen.split(' ')[1] as 'w' | 'b';
      const ply = plyOf(p.fen);
      const task = taskText(p);
      const done = s.answered;
      const revealed = s.shown;
      const marks = s.marks();
      const title = kind === 'one' ? 'Задача з партії' : s.isRepeat ? `Повтор задачі ${s.number}` : `Задача ${s.number} із ${s.total}`;
      const lbl = kind === 'warmup' ? `Розминка · ${pure ? 'задачі на зівки' : 'зівки і тактика'}` : kind === 'free' ? 'Задачі з твоїх партій' : TYPE_LABEL[p.type];
      const game = state.games.find((x) => p.id.startsWith(x.id + ':'));
      const gameLink = game
        ? `<a class="link" href="#/games/${encodeURIComponent(game.id)}?ply=${ply + 1}">Відкрити партію</a>`
        : p.url ? `<a class="link" href="${esc(p.url)}" target="_blank" rel="noopener">Партія на Chess.com</a>` : '';
      let fb: string;
      let stick = '';
      if (done) {
        const cont = p.line.length > 1 ? `<p class="m">Далі могло бути: ${lineHtml(p.line, ply)}</p>` : '';
        fb = `<section class="g fb ok" data-testid="solved" aria-live="polite"><h3>${icon(revealed ? 'eye' : 'check')}${revealed ? `Розв'язок: ${numbered(p.solSan, ply)}` : 'Правильно'}</h3>
          <p>У партії ти зіграв ${numbered(p.played, ply)}. ${refuteText(p)}</p>${cont}
          <p class="m">${s.willRepeat ? 'Ця задача ще повернеться наприкінці сесії. ' : ''}${gameLink}</p></section>`;
        stick = `<div class="stick"><button class="btn btn-1" type="button" data-act="next" data-testid="next">Далі${icon('chev')}</button></div>`;
      } else {
        fb = `${wrongHtml ? `<section class="g fb no" data-testid="wrong" role="alert"><h3>${icon('x')}Не те</h3><p>${wrongHtml}</p><p class="m">Спробуй ще раз.</p></section>` : ''}
          <div class="acts"><button class="btn btn-2" type="button" data-act="hint">${icon('bulb')}Підказка</button><button class="btn btn-2" type="button" data-act="reveal">Показати хід</button>
          <p class="calm">${icon('clock')}Час тут не рахуємо. Не поспішай.</p></div>`;
      }
      root.innerHTML = `${header(title, lbl)}
        ${kind === 'one' ? '' : `<div class="dots" role="img" aria-label="Розв'язано ${marks.filter((m) => m === 'ok' || m === 'miss').length} із ${s.total}">${marks.map((m) => `<i class="${m === 'ok' ? 'y' : m === 'miss' ? 'n' : m === 'cur' ? 'c' : ''}"></i>`).join('')}</div>`}
        <div class="pz${done ? ' done' : ''}"><section class="g ask"><span class="ico ${turn === 'w' ? 'wt' : 'bk'}">${piece('k', turn)}</span><div><span class="lbl">Хід ${turn === 'w' ? 'білих' : 'чорних'} · ти граєш ${turn === 'w' ? 'білими' : 'чорними'}</span><h2>${task.title}</h2></div><p>${task.text}</p></section>
        <div class="g stage" data-testid="stage" data-puzzle="${esc(p.id)}"></div>${fb}${stick}${done ? '' : checklistCard()}${howWeGotHere(p)}</div>`;
      root.querySelector('.stage')!.appendChild(board.el);
      if (done) {
        const c = new Chess(p.fen);
        const m = c.move(p.solSan);
        board.setPosition(c.fen(), { orientation: turn, last: [m.from, m.to], movable: null });
        board.setArrows([{ from: p.playedUci.slice(0, 2), to: p.playedUci.slice(2, 4), bad: true }]);
      } else {
        board.setPosition(p.fen, { orientation: turn, movable: turn });
      }
    }

    function onMove(uci: string) {
      const s = session;
      if (!s || !s.current || s.answered) return;
      const p = s.current;
      if (s.answer(uci) === 'correct') {
        wrongHtml = '';
        persist();
        show();
        // на телефоні умова згортається, дошка лишається в кадрі, «Далі» висить над нижньою панеллю
        if (narrow()) window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      wrongHtml = explainWrong(p, uci);
      persist();
      // показуємо хибний хід на мить – і повертаємо позицію
      const c = new Chess(p.fen);
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      const turn = p.fen.split(' ')[1] as 'w' | 'b';
      board.setPosition(c.fen(), { orientation: turn, last: [m.from, m.to], movable: null });
      board.flashBad(m.to);
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (alive && session === s && s.current === p && !s.answered) show();
      }, 750);
    }

    const onClick = (e: Event) => {
      const b = (e.target as Element).closest('[data-act]') as HTMLElement | null;
      const s = session;
      if (!b) return;
      if (b.dataset.act === 'back') {
        history.back();
        return;
      }
      if (b.dataset.act === 'again') {
        session = null;
        void start(true);
        return;
      }
      if (!s) return;
      if (b.dataset.act === 'hint') {
        const sq = s.hint();
        persist();
        board.mark(sq);
      } else if (b.dataset.act === 'reveal') {
        clearTimeout(timer);
        s.reveal();
        wrongHtml = '';
        persist();
        show();
        if (narrow()) window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (b.dataset.act === 'next') {
        s.next();
        wrongHtml = '';
        persist();
        show();
        window.scrollTo(0, 0);
      }
    };
    root.addEventListener('click', onClick);
    root.innerHTML = `<div class="skel" aria-busy="true"></div>`;
    void start(false);
    return () => {
      alive = false;
      clearTimeout(timer);
      root.removeEventListener('click', onClick);
    };
  };
}

export function sessionStats(): { total: number; due: number; clean: number; label: string } {
  const all = allPuzzles();
  let due = 0;
  let clean = 0;
  for (const p of all) {
    const pr = state.progress.get(p.id);
    if (pr?.due) due++;
    else if (pr && pr.firstTry > 0) clean++;
  }
  return { total: all.length, due, clean, label: `${all.length} ${plural(all.length, 'задача', 'задачі', 'задач')}` };
}
