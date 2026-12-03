import type { Cleanup } from '../app/router';
import { lastNick, onChange, state, sync } from '../app/store';
import { ecoName, validNick } from '../core/chesscom';
import { esc } from '../core/notation';
import { plural } from '../core/plan';
import { type Diagnosis, diagnose, outcomeOf } from '../core/scan';
import { PHASE_LABEL, endText } from '../core/texts';
import type { GameRec, Phase } from '../core/types';
import { analyzer } from '../engine/analyzer';
import { donut, icon, piece } from './icons';
import { dec, errNote, nickForm, pct, topBar } from './ui';

const PAGE = 30;

const GROUPS: { key: keyof Diagnosis['groups']; title: string; text: string }[] = [
  { key: 'attack', title: 'Фігура або пішак під боєм', text: 'Саме такі помилки ловить перевірка перед ходом.' },
  { key: 'tactic', title: 'Пропущений тактичний удар', text: 'Суперник мав удар, якого ти не помітив.' },
  { key: 'missed', title: 'Не взяв те, що висіло, або упустив виграш', text: 'Перевага була – і лишилась на дошці.' },
  { key: 'mate', title: 'Пропущений мат', text: 'Після твого ходу суперник отримав форсований мат.' },
  { key: 'pos', title: 'Помилка в розрахунку', text: 'Хід програє без простого удару у відповідь.' },
];

/** Коротка дата для списку: «29 лист.» – рік додаємо лише для партій минулих років. */
export function gameDateShort(g: GameRec): string {
  const d = new Date(g.end * 1000);
  const same = d.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat('uk', same ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: '2-digit' }).format(d).replace(' р.', '');
}

export function gameDate(g: GameRec): string {
  return new Intl.DateTimeFormat('uk', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(g.end * 1000)).replace(' р.', '');
}

function analysisCard(): string {
  const a = analyzer.state;
  const left = state.games.filter((g) => !g.scan).length;
  if (a.status === 'idle' && !left) return '';
  if (a.status === 'idle') {
    return `<section class="g anl" data-testid="analysis" data-status="idle"><div class="hd"><span class="ico">${icon('bars')}</span><div><h2>${left === state.games.length ? 'Партії ще не розібрано' : `Не розібрано: ${left} із ${state.games.length}`}</h2><p>Розбір іде просто в браузері й нікуди нічого не надсилає.</p></div></div><div class="ft"><button class="btn btn-1" type="button" data-act="resume">${icon('play')}Розібрати</button></div></section>`;
  }
  const analysed = state.games.length - left;
  const bar = (w: number) => `<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${state.games.length}" aria-valuenow="${analysed}" aria-label="Розібрано партій"><i style="width:${w.toFixed(1)}%"></i></div>`;
  const w = state.games.length ? ((analysed + a.part) / state.games.length) * 100 : 0;
  if (a.status === 'starting') {
    return `<section class="g anl" data-testid="analysis" data-status="starting"><div class="hd"><span class="ico">${icon('refresh')}</span><div><h2>Запускаю рушій</h2><p>Stockfish важить близько 7 МБ – першого разу це довше, далі він береться з пам'яті пристрою.</p></div></div><div class="bar ind"><i></i></div></section>`;
  }
  if (a.status === 'running') {
    return `<section class="g anl" data-testid="analysis" data-status="running"><div class="hd"><span class="ico">${icon('bars')}</span><div><h2>Розбираю партії: ${analysed} із ${state.games.length}</h2><p>Спершу найновіші. Можеш займатись далі – розбір іде у фоні й не губиться після перезавантаження.</p></div></div><div class="ft"><button class="btn btn-2" type="button" data-act="pause">${icon('pause')}Пауза</button></div>${bar(w)}</section>`;
  }
  if (a.status === 'error') {
    return `<section class="g anl" data-testid="analysis" data-status="error"><div class="hd"><span class="ico q">${icon('alert')}</span><div><h2>Рушій не запустився</h2><p>Таке буває, коли бракує пам'яті або браузер застарий. Уже розібрані партії збережено – лишилось ${left}.</p></div></div><div class="ft"><button class="btn btn-1" type="button" data-act="resume">${icon('refresh')}Спробувати ще</button></div></section>`;
  }
  return `<section class="g anl" data-testid="analysis" data-status="paused"><div class="hd"><span class="ico q">${icon('pause')}</span><div><h2>Розбір на паузі</h2><p>Розібрано ${analysed} із ${state.games.length}. ${left} ${plural(left, 'партія чекає', 'партії чекають', 'партій чекають')}.</p></div></div><div class="ft"><button class="btn btn-1" type="button" data-act="resume">${icon('play')}Продовжити</button></div>${bar(w)}</section>`;
}

function diagnosis(d: Diagnosis): string {
  if (!d.analysed) {
    return `<section class="g empty"><span class="ico xl">${icon('bars')}</span><h2>Діагноз з'явиться після першої партії</h2><p>Щойно рушій розбере першу партію, тут з'являться твої слабкі місця. Цифри уточнюються з кожною наступною.</p></section>`;
  }
  if (!d.blunders) {
    return `<section class="g empty"><span class="ico xl">${icon('check')}</span><h2>Грубих помилок поки не знайдено</h2><p>У розібраних партіях (${d.analysed}) немає ходів, що знижують шанс на перемогу на 20 пунктів і більше.</p></section>`;
  }
  const top = [...GROUPS].sort((a, b) => d.groups[b.key] - d.groups[a.key])[0];
  const topN = d.groups[top.key];
  const phases = (['op', 'mid', 'end'] as Phase[]);
  const topPh = [...phases].sort((a, b) => d.byPhase[b] - d.byPhase[a])[0];
  const rich = d.clockGames ? d.clockRich / d.clockGames : 0;
  const a10 = d.after10;
  const row = (c: 'w' | 'b') => `<div><span class="pcw">${piece('k', c)}</span><span class="m"><i style="width:${a10[c].n ? Math.max(2, (a10[c].bad / a10[c].n) * 100).toFixed(1) : 0}%"></i></span><span>${c === 'w' ? 'білими' : 'чорними'} – ${a10[c].bad} із ${a10[c].n}</span></div>`;
  const worse = a10.b.n && a10.w.n && a10.b.bad / a10.b.n > 2 * (a10.w.bad / a10.w.n) && a10.b.bad >= 3 ? 'Чорними потрібен репертуар – починаємо з італійської.'
    : a10.b.n && a10.w.n && a10.w.bad / a10.w.n > 2 * (a10.b.bad / a10.b.n) && a10.w.bad >= 3 ? 'Білими дебют просідає – почни з лінії c3 і d4.' : 'Після дебюту позиції здебільшого цілком придатні для гри за обидва кольори.';
  const p = state.profile;
  const tact = p && p.tactics && p.rating ? `<p>У задачах на Chess.com – ${p.tactics} проти ${p.rating} у партіях.</p>` : '';
  return `<div class="dgb" data-testid="diagnosis">
    <section class="g w2 main1">${donut(topN / d.blunders, `${pct(topN, d.blunders)}%`, `${pct(topN, d.blunders)} відсотків`)}
      <div><span class="lbl">Головна помилка · ${topN} із ${d.blunders}</span><h2>${top.title}</h2><p>${top.text}</p></div></section>
    <section class="g st c3"><span class="lbl">На партію</span><div class="num">${dec(d.perGame)}</div><h3>грубої помилки в середньому</h3></section>
    <section class="g st c3"><span class="lbl">Пропущено</span><div class="num">${d.groups.mate}</div><h3>${plural(d.groups.mate, 'мат', 'мати', 'матів')} у розібраних партіях</h3></section>
    <section class="g w2 c5 st"><span class="lbl">Фаза партії</span><div class="num">${pct(d.byPhase[topPh], d.blunders)}%</div><h3>помилок – ${topPh === 'op' ? 'у дебюті' : topPh === 'mid' ? 'у мітельшпілі' : 'в ендшпілі'}</h3>
      <div class="phase" aria-hidden="true">${phases.map((ph) => `<i class="${ph === topPh ? 'y' : ''}" style="flex:${Math.max(1, d.byPhase[ph])}"></i>`).join('')}</div>
      <div class="phl">${phases.map((ph) => `<span>${PHASE_LABEL[ph]} ${d.byPhase[ph]}</span>`).join('')}</div></section>
    <section class="g w2 c4 clk"><div class="dial" role="img" aria-label="${pct(d.clockRich, d.clockGames)} відсотків партій із запасом часу" style="--p:${(rich * 100).toFixed(0)}%;--a:${(rich * 360).toFixed(0)}deg"></div>
      <div class="st"><span class="lbl">Годинник</span><h3 style="font-size:18px">${rich >= 0.4 ? 'Граєш зашвидко' : 'Час витрачаєш'}</h3><p>${d.clockGames ? `У ${d.clockRich} із ${d.clockGames} партій лишилось понад половину часу.` : 'У цих партіях немає даних годинника.'} Поразок по часу – ${d.timeouts}.</p></div></section>
    <section class="g w2 c3 st"><span class="lbl">Що вже працює</span><div class="num">${d.wonPos.conv} <small>із ${d.wonPos.total}</small></div><h3>виграних позицій доведено до перемоги</h3>${tact}</section>
    <section class="g w2 c6 st"><span class="lbl">Гірша позиція після 10 ходів</span><div class="vs">${row('b')}${row('w')}</div><p>${worse}</p>
      <span class="lbl" style="display:block;margin-top:18px">Усі партії · ${d.games}</span>
      <div class="resb" role="img" aria-label="Перемог ${d.wins}, нічиїх ${d.draws}, поразок ${d.losses}"><i class="w" style="flex:${d.wins}"></i><i class="d" style="flex:${d.draws}"></i><i class="l" style="flex:${d.losses}"></i></div>
      <div class="resl"><span><b>${d.wins}</b>${plural(d.wins, 'перемога', 'перемоги', 'перемог')}</span><span><b>${d.draws}</b>${plural(d.draws, 'нічия', 'нічиї', 'нічиїх')}</span><span><b>${d.losses}</b>${plural(d.losses, 'поразка', 'поразки', 'поразок')}</span></div></section>
    <section class="g w2 c6 st"><span class="lbl">Грубі помилки за типами · ${d.blunders}</span>
      <ul class="typ">${GROUPS.filter((g) => d.groups[g.key] > 0).sort((a, b) => d.groups[b.key] - d.groups[a.key]).map((g) => `<li><span>${g.title}</span><b>${d.groups[g.key]}</b><span class="m"><i style="width:${((d.groups[g.key] / topN) * 100).toFixed(1)}%"></i></span></li>`).join('')}</ul>
      <p>Помилок суперника, які ти не покарав, – ${d.unpunished} із ${d.oppBlunders}.</p></section>
    <section class="g w2 c12 go"><span class="lbl">Що з цим робимо</span><h2>Етап 1: перевірка перед ходом</h2><p>Менше зівків на партію – і рейтинг піде вгору. Помилки з однозначним розв'язком стають задачами в «Заняттях».</p><a class="btn" href="#/">До плану на сьогодні ${icon('chev')}</a></section>
  </div>`;
}

function gameRow(g: GameRec): string {
  const out = outcomeOf(g);
  const n = g.scan ? g.scan.blunders.length : -1;
  const pill = n < 0 ? `<span class="pill bl">не розібрано</span>` : n === 0 ? `<span class="pill a bl">чисто</span>` : `<span class="pill w bl">${n} ${plural(n, 'помилка', 'помилки', 'помилок')}</span>`;
  const how = endText(out, g.myRes, g.opRes);
  const id = encodeURIComponent(g.id);
  return `<a class="g" href="#/games/${id}" data-game="${esc(g.id)}"><span class="rs ${out}" aria-label="${out === 'win' ? 'Перемога' : out === 'loss' ? 'Поразка' : 'Нічия'}">${out === 'win' ? '1' : out === 'loss' ? '0' : '½'}</span>
    <span class="nm"><span class="pc ${g.col === 'w' ? 'wt' : 'bk'}" role="img" aria-label="${g.col === 'w' ? 'Ти грав білими' : 'Ти грав чорними'}">${piece('k', g.col)}</span><b>${esc(g.opp)}</b><small>${Number(g.opR) || '?'}</small></span>${pill}
    <span class="op"><span class="eco">${esc(ecoName(g.eco))}${how ? ' · ' + esc(how) : ''}</span><time>${gameDateShort(g)}</time></span></a>`;
}

export function gamesView(root: HTMLElement): Cleanup {
  let nickVal = '';
  let nickErr = '';
  let limit = PAGE;
  const render = () => {
    const p = state.profile;
    if (!p) {
      root.innerHTML = `${topBar()}<header class="gh"><span class="lbl">Рапід · Chess.com</span><h1>Мої партії</h1><p>Розбір твоїх партій рушієм: де губляться очки і що з цим робити.</p></header>
        <section class="g onb"><div class="hd"><span class="ico xl">${icon('bars')}</span><div><h2>Партій поки немає</h2><p>Введи нік – завантажу рапід-партії з Chess.com і розберу їх просто в браузері. Нічого, крім ніку, не потрібно.</p></div></div>
        <div>${state.sync.status === 'loading' ? `<p class="lbl" role="status">Завантажую партії з Chess.com…</p><div class="bar ind"><i></i></div>` : nickForm(nickVal, nickErr)}${state.sync.status === 'error' ? errNote(state.sync.error!) : ''}</div></section>`;
      return;
    }
    const d = diagnose(state.games);
    const loading = state.sync.status === 'loading';
    const when = p.fetchedAt ? `оновлено ${new Intl.DateTimeFormat('uk', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(p.fetchedAt))}` : 'завантаження не завершено';
    const lead = !state.games.length ? 'Партій поки немає.' : !d.analysed ? (p.fetchedAt ? 'Партії завантажено. Діагноз складається під час розбору.' : 'Завантажено частину партій. Діагноз складається під час розбору.')
      : d.analysed < d.games ? `Діагноз попередній: розібрано ${d.analysed} із ${d.games} партій. Він уточнюється з кожною наступною.`
        : `Розібрано всі партії – ${d.games}. Груба помилка – хід, що знижує шанс на перемогу щонайменше на 20 пунктів.`;
    const list = state.games.slice(0, limit).map(gameRow).join('');
    root.innerHTML = `${topBar()}<header class="gh"><span class="lbl" data-testid="progress-label">Розібрано ${d.analysed} із ${d.games} · рапід · Chess.com</span><h1>Слабкі місця</h1><p>${lead}</p></header>
      <div class="usr"><div class="who"><b>${esc(p.nick)}</b><span class="lbl">${loading ? `Оновлюю${state.sync.total ? `: ${state.sync.done} із ${state.sync.total} міс.` : '…'}` : `${when}${state.sync.added ? ` · нових партій: ${state.sync.added}` : ''}`}</span></div>
        <button class="btn btn-2" type="button" data-act="refresh"${loading ? ' disabled' : ''}>${icon('refresh')}Оновити</button></div>
      ${state.sync.status === 'error' ? `<div class="notew">${errNote(state.sync.error!)}</div>` : ''}
      ${analysisCard()}
      ${state.games.length ? diagnosis(d) : `<section class="g empty"><span class="ico xl">${icon('clock')}</span><h2>Рапід-партій не знайдено</h2><p>У гравця ${esc(p.nick)} на Chess.com немає партій у рапіді. Зіграй одну – і натисни «Оновити».</p></section>`}
      ${state.games.length ? `<h2 class="sec">Партії <span>${state.games.length} · найновіші зверху</span></h2><div class="gl">${list}</div>${limit < state.games.length ? `<button class="btn btn-2 more" type="button" data-act="more">Показати ще ${Math.min(PAGE, state.games.length - limit)}</button>` : ''}` : ''}`;
  };
  render();
  const onSubmit = async (e: Event) => {
    const f = (e.target as Element).closest('[data-form="nick"]') as HTMLFormElement | null;
    if (!f) return;
    e.preventDefault();
    nickVal = String(new FormData(f).get('nick') || '').trim();
    nickErr = validNick(nickVal) ? '' : nickVal ? 'Нік – це 3–25 латинських літер, цифр, дефісів або підкреслень.' : 'Введи нік, під яким граєш на Chess.com.';
    if (nickErr) {
      render();
      (root.querySelector('#nick') as HTMLElement | null)?.focus();
      return;
    }
    await sync(nickVal);
  };
  const onClick = (e: Event) => {
    const b = (e.target as Element).closest('[data-act]') as HTMLElement | null;
    if (!b) return;
    const a = b.dataset.act;
    if (a === 'refresh' || a === 'retry') {
      const nick = state.profile?.nick || nickVal || lastNick;
      if (nick) void sync(nick);
    } else if (a === 'pause') void analyzer.pause();
    else if (a === 'resume') void analyzer.start();
    else if (a === 'more') {
      limit += PAGE;
      render();
    }
  };
  root.addEventListener('submit', onSubmit);
  root.addEventListener('click', onClick);
  const off = onChange(() => {
    if (document.activeElement && root.contains(document.activeElement) && document.activeElement.id === 'nick') return;
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  });
  return () => {
    off();
    root.removeEventListener('submit', onSubmit);
    root.removeEventListener('click', onClick);
  };
}
