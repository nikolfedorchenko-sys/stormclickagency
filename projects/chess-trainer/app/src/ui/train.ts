import type { Cleanup } from '../app/router';
import { allPuzzles, onChange, state, todayRec } from '../app/store';
import { warmupInfo } from '../core/session';
import { warmupTitle } from '../core/texts';
import { OPENINGS } from '../data/openings';
import { icon, piece } from './icons';
import { SESSION_SIZE, sessionStats } from './puzzle';
import { rich } from './ui';
import { topBar } from './ui';

export function trainView(root: HTMLElement): Cleanup {
  const render = () => {
    const rec = todayRec();
    const st = sessionStats();
    const w = warmupInfo(allPuzzles(), SESSION_SIZE);
    const noPz = !st.total;
    const noPzText = state.profile ? 'Задачі з\'являться під час розбору партій – із позицій, де був один явно найсильніший хід.' : 'Задачі збираються з твоїх власних партій. Додай нік на Chess.com у «Партіях».';
    const tag = (done: boolean | undefined) => (done ? `<span class="pill a">${icon('check')}сьогодні зроблено</span>` : '');
    const lines = OPENINGS.map((l) => `<section class="g card"><span class="ico q">${piece('k', l.side)}</span><div><span class="lbl">Дебют · ${l.side === 'w' ? 'білими' : 'чорними'}</span><h2>${rich(l.title)}</h2><p>${l.about}</p></div>
      <div class="chs">${l.chapters.map((c, i) => `<a href="#/train/opening/${c.id}" class="${state.openings[c.id] ? 'done' : ''}"><span class="n">${state.openings[c.id] ? icon('check') : i + 1}</span><span>${rich(c.title)}<small>${c.about}</small></span>${icon('chev')}</a>`).join('')}</div></section>`).join('');
    root.innerHTML = `${topBar()}<header class="gh"><span class="lbl">Етап 1 · до 1500</span><h1>Заняття</h1><p>Задачі з твоїх партій, урок про перевірку ходу і дві дебютні лінії.</p></header>
      <div class="hub">
        <section class="g card"><span class="ico">${icon('target')}</span><div><span class="lbl">Розминка · 15 хв</span><h2>${warmupTitle(w.count, w.pure)}</h2><p>${noPz ? noPzText : w.pure ? 'Позиції з твоїх партій, де хід щось віддав. Знайди хід, який треба було зробити.' : 'Позиції з твоїх партій: де хід щось віддав і де ти пройшов повз удар. Знайди найсильніший хід.'}</p></div>
          <div class="ft">${noPz ? `<a class="btn btn-2" href="#/games">${state.profile ? 'До партій' : 'Додати нік'}</a>` : `<a class="btn btn-1" href="#/train/warmup">${icon('play')}${rec?.warmup ? 'Ще раз' : 'Почати'}</a>`}${tag(rec?.warmup)}</div></section>
        <section class="g card"><span class="ico q">${icon('eye')}</span><div><span class="lbl">Урок · 25 хв</span><h2>Перевірка перед ходом</h2><p>Три питання перед кожним ходом і позиції-приклади, де вони врятували б фігуру.</p></div>
          <div class="ft"><a class="btn btn-2" href="#/train/lesson">${state.lessonDone ? 'Пройти ще раз' : 'Почати урок'}</a>${tag(rec?.lesson)}</div></section>
        <section class="g card"><span class="ico q">${icon('refresh')}</span><div><span class="lbl">Усі задачі · ${st.label}</span><h2>Мої помилки</h2><p>${noPz ? noPzText : `${st.due ? `На повтор чекає ${st.due}. ` : ''}З першої спроби розв'язано ${st.clean} із ${st.total}. Помилки з однозначним розв'язком стають задачами й потрапляють сюди.`}</p>
          ${noPz ? '' : `<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${st.total}" aria-valuenow="${st.clean}" aria-label="Розв'язано з першої спроби"><i style="width:${((st.clean / st.total) * 100).toFixed(1)}%"></i></div>`}</div>
          <div class="ft">${noPz ? '' : `<a class="btn btn-2" href="#/train/free">Розв'язувати далі</a>`}</div></section>
        ${lines}
      </div>`;
  };
  render();
  return onChange(render);
}
