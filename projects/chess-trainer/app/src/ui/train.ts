import type { Cleanup } from '../app/router';
import { onChange, state, todayRec } from '../app/store';
import { OPENINGS } from '../data/openings';
import { icon, piece } from './icons';
import { sessionStats } from './puzzle';
import { topBar } from './ui';

export function trainView(root: HTMLElement): Cleanup {
  const render = () => {
    const rec = todayRec();
    const st = sessionStats();
    const tag = (done: boolean | undefined) => (done ? `<span class="pill a">${icon('check')}сьогодні зроблено</span>` : '');
    const lines = OPENINGS.map((l) => `<section class="g card"><span class="ico q">${piece('k', l.side)}</span><div><span class="lbl">Дебют · ${l.side === 'w' ? 'білими' : 'чорними'}</span><h2>${l.title}</h2><p>${l.about}</p></div>
      <div class="chs">${l.chapters.map((c, i) => `<a href="#/train/opening/${c.id}" class="${state.openings[c.id] ? 'done' : ''}"><span class="n">${state.openings[c.id] ? icon('check') : i + 1}</span><span>${c.title}<small>${c.about}</small></span>${icon('chev')}</a>`).join('')}</div></section>`).join('');
    root.innerHTML = `${topBar()}<header class="gh"><span class="lbl">Етап 1 · до 1500</span><h1>Заняття</h1><p>Задачі з твоїх партій, урок про перевірку ходу і дві дебютні лінії.</p></header>
      <div class="hub">
        <section class="g card"><span class="ico">${icon('target')}</span><div><span class="lbl">Розминка · 15 хв</span><h2>10 задач на зівки</h2><p>Позиції з твоїх партій, де хід щось віддав. Знайди хід, який треба було зробити.</p></div>
          <div class="ft"><a class="btn btn-1" href="#/train/warmup">${icon('play')}${rec?.warmup ? 'Ще раз' : 'Почати'}</a>${tag(rec?.warmup)}</div></section>
        <section class="g card"><span class="ico q">${icon('eye')}</span><div><span class="lbl">Урок · 25 хв</span><h2>Перевірка перед ходом</h2><p>Три питання перед кожним ходом і сім твоїх позицій, де вони врятували б фігуру.</p></div>
          <div class="ft"><a class="btn btn-2" href="#/train/lesson">${state.lessonDone ? 'Пройти ще раз' : 'Почати урок'}</a>${tag(rec?.lesson)}</div></section>
        <section class="g card"><span class="ico q">${icon('refresh')}</span><div><span class="lbl">Усі задачі · ${st.label}</span><h2>Мої помилки</h2><p>${st.due ? `На повтор чекає ${st.due}. ` : ''}З першої спроби розв'язано ${st.clean} із ${st.total}. Кожна нова груба помилка з партій потрапляє сюди.</p></div>
          <div class="ft"><a class="btn btn-2" href="#/train/free">Розв'язувати далі</a></div></section>
        ${lines}
      </div>`;
  };
  render();
  return onChange(render);
}
