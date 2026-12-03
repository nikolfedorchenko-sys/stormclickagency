import { Chess } from 'chess.js';
import type { Cleanup } from '../app/router';
import { allPuzzles, lessonFinished } from '../app/store';
import { explainWrong, refuteText, taskText } from '../core/explain';
import { isRefutation, lessonExamples } from '../core/lesson';
import { lineHtml, numbered } from '../core/notation';
import { Board } from './board';
import { icon, piece } from './icons';
import { CHECKLIST } from './puzzle';

const WHY = [
  'Може, щось можна забрати просто зараз – тоді й думати далі не треба.',
  'Переглянь усі, навіть дивні. Форсовані ходи рахувати найлегше.',
  'Уяви свій хід зробленим і пошукай шахи та взяття суперника. Щось висить – шукай інший хід.',
];

const plyOf = (fen: string) => (parseInt(fen.split(' ')[5], 10) - 1) * 2 + (fen.split(' ')[1] === 'b' ? 1 : 0);

export function lessonView(root: HTMLElement): Cleanup {
  const ex = lessonExamples(allPuzzles());
  let step = 0; // 0 – вступ, 1…n – приклади, n+1 – підсумок
  let phase: 'reply' | 'fix' = 'reply';
  let solved = false;
  let shown = false;
  let wrong = '';
  let finished = false;
  let timer = 0;
  try {
    const s = JSON.parse(sessionStorage.getItem('lesson') || 'null');
    if (s && s.n === ex.length && s.step <= ex.length) step = s.step;
  } catch {
    /* почнемо спочатку */
  }
  const board = new Board((uci) => onMove(uci));
  const head = (t: string) => `<div class="pzh"><a class="bk" href="#/train" aria-label="Назад до занять">${icon('chev')}</a><div><span class="lbl">Урок · етап 1</span><h1>${t}</h1></div></div>`;
  const questions = () => `<ol>${CHECKLIST.map((q, i) => `<li><span class="ico${i ? ' q' : ''}">${i + 1}</span><div><b>${q}</b><br><span class="muted">${WHY[i]}</span></div></li>`).join('')}</ol>`;

  function show() {
    try {
      sessionStorage.setItem('lesson', JSON.stringify({ n: ex.length, step }));
    } catch {
      /* без збереження кроку */
    }
    if (step === 0) {
      root.innerHTML = `${head('Перевірка перед ходом')}<div class="sum">
        <section class="g txt"><h2>Три питання перед кожним ходом</h2><p>Партію найчастіше вирішує не глибока комбінація, а хід, після якого фігуру просто забирають. Такий хід видно заздалегідь – якщо перед ним зупинитись на десять секунд.</p></section>
        <section class="g chk">${questions()}</section>
        <section class="g txt"><p>${ex.length ? `Далі – ${ex.length} позицій із твоїх партій. У кожній ти спершу зіграєш за суперника і покараєш свій хід, а потім знайдеш, як треба було.` : 'Прикладів із партій поки немає – вони з\'являться після розбору.'}</p>
        <button class="btn btn-1" type="button" data-act="go">${icon('play')}${ex.length ? 'До прикладів' : 'Завершити урок'}</button></section></div>`;
      return;
    }
    if (step > ex.length) {
      if (!finished) {
        finished = true;
        void lessonFinished();
        try {
          sessionStorage.removeItem('lesson');
        } catch {
          /* нічого */
        }
      }
      root.innerHTML = `${head('Урок пройдено')}<div class="sum" data-testid="lesson-done">
        <section class="g res"><span class="ico xl">${icon('check')}</span><div><span class="lbl">Урок закрито</span><h2>Тепер – у кожній партії</h2><p>Ті самі три питання перед кожним ходом. Часу на них вистачає: десять секунд на хід – це менше трьох хвилин на партію.</p></div></section>
        <section class="g chk">${questions()}</section>
        <div class="acts"><a class="btn btn-1" href="#/">До плану</a><a class="btn btn-2" href="#/train/opening">До дебюту</a></div></div>`;
      return;
    }
    const p = ex[step - 1];
    const me = p.fen.split(' ')[1] as 'w' | 'b';
    const opp = me === 'w' ? 'b' : 'w';
    const ply = plyOf(p.fen);
    const after = new Chess(p.fen);
    const pm = after.move(p.played);
    let ask: string;
    let fb: string;
    if (phase === 'reply') {
      ask = `<section class="g ask"><span class="ico ${opp === 'w' ? 'wt' : 'bk'}">${piece('k', opp)}</span><div><span class="lbl">Питання 3 · грай за суперника</span><h2>Чим він відповість?</h2></div><p>У партії ти зіграв ${numbered(p.played, ply)}. Зроби за суперника хід, який це карає.</p></section>`;
      fb = solved
        ? `<section class="g fb ok" aria-live="polite"><h3>${icon(shown ? 'eye' : 'check')}${shown ? 'Ось чим' : 'Саме так'}</h3><p>${refuteText(p)}</p><p class="m">Це було видно до ходу – якби ти спитав себе, що суперник зробить у відповідь.</p><button class="btn btn-1" type="button" data-act="fix" data-testid="lesson-next">А як треба було?${icon('chev')}</button></section>`
        : `${wrong ? `<section class="g fb no" role="alert"><h3>${icon('x')}Не те</h3><p>${wrong}</p></section>` : ''}<div class="acts"><button class="btn btn-2 w" type="button" data-act="show">Показати хід</button></div>`;
    } else {
      const t = taskText(p);
      ask = `<section class="g ask"><span class="ico ${me === 'w' ? 'wt' : 'bk'}">${piece('k', me)}</span><div><span class="lbl">Питання 1 і 2 · твій хід</span><h2>А як треба було?</h2></div><p>Та сама позиція перед твоїм ходом. ${t.text}</p></section>`;
      fb = solved
        ? `<section class="g fb ok" aria-live="polite"><h3>${icon(shown ? 'eye' : 'check')}${shown ? `Треба було ${numbered(p.solSan, ply)}` : 'Правильно'}</h3>${p.line.length > 1 ? `<p class="m">Далі могло бути: ${lineHtml(p.line, ply)}</p>` : ''}<button class="btn btn-1" type="button" data-act="next" data-testid="lesson-next">${step === ex.length ? 'Завершити урок' : 'Наступний приклад'}${icon('chev')}</button></section>`
        : `${wrong ? `<section class="g fb no" role="alert"><h3>${icon('x')}Не те</h3><p>${wrong}</p></section>` : ''}<div class="acts"><button class="btn btn-2 w" type="button" data-act="show">Показати хід</button></div>`;
    }
    root.innerHTML = `${head(`Приклад ${step} із ${ex.length}`)}
      <div class="dots" role="img" aria-label="Приклад ${step} із ${ex.length}">${ex.map((_, i) => `<i class="${i < step - 1 ? 'y' : i === step - 1 ? 'c' : ''}"></i>`).join('')}</div>
      <div class="pz">${ask}<div class="g stage"></div>${fb}</div>`;
    root.querySelector('.stage')!.appendChild(board.el);
    if (phase === 'reply') {
      if (solved) {
        const r = after.move(p.refute[0]);
        board.setPosition(after.fen(), { orientation: me, last: [r.from, r.to] });
      } else {
        board.setPosition(after.fen(), { orientation: me, last: [pm.from, pm.to], movable: opp });
      }
    } else if (solved) {
      const c = new Chess(p.fen);
      const s = c.move(p.solSan);
      board.setPosition(c.fen(), { orientation: me, last: [s.from, s.to] });
    } else {
      board.setPosition(p.fen, { orientation: me, movable: me });
    }
  }

  function onMove(uci: string) {
    const p = ex[step - 1];
    if (!p || solved) return;
    const ok = phase === 'reply' ? isRefutation(p, uci) : uci === p.sol || (() => {
      const c = new Chess(p.fen);
      c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      return c.isCheckmate();
    })();
    if (ok) {
      solved = true;
      shown = false;
      wrong = '';
      show();
      root.querySelector('[data-testid="lesson-next"]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    wrong = phase === 'reply' ? 'У суперника є сильніша відповідь. Шукай його шахи і взяття.' : explainWrong(p, uci);
    board.flashBad(uci.slice(0, 2));
    clearTimeout(timer);
    timer = window.setTimeout(show, 500);
  }

  const onClick = (e: Event) => {
    const b = (e.target as Element).closest('[data-act]') as HTMLElement | null;
    if (!b) return;
    const a = b.dataset.act;
    clearTimeout(timer);
    if (a === 'go') {
      step = 1;
      phase = 'reply';
    } else if (a === 'show') {
      solved = true;
      shown = true;
    } else if (a === 'fix') {
      phase = 'fix';
      solved = false;
    } else if (a === 'next') {
      step++;
      phase = 'reply';
      solved = false;
    } else return;
    if (a !== 'show') shown = false;
    wrong = '';
    show();
    if (a !== 'show') window.scrollTo(0, 0);
  };
  root.addEventListener('click', onClick);
  show();
  return () => {
    clearTimeout(timer);
    root.removeEventListener('click', onClick);
  };
}
