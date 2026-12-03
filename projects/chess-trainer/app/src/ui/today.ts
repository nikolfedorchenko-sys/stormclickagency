import type { Cleanup } from '../app/router';
import { go } from '../app/router';
import { allPuzzles, lastNick, onChange, state, sync, today, todayRec } from '../app/store';
import { validNick } from '../core/chesscom';
import { BLOCKS, PLAN_MINUTES, RUNGS, RUNG_POS, type BlockId, dateKey, ladder, minutesDone, nextBlock, plural, streak, week } from '../core/plan';
import { diagnose } from '../core/scan';
import { warmupInfo } from '../core/session';
import { warmupTitle } from '../core/texts';
import { SESSION_SIZE } from './puzzle';
import { miniBoard } from './board';
import { donut, icon, piece } from './icons';
import { errNote, nickForm, pct, topBar } from './ui';

const AFTER_NF6 = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

const HREF: Record<BlockId, string> = { warmup: '#/train/warmup', lesson: '#/train/lesson', opening: '#/train/opening', games: '#/games' };
const CTA: Record<BlockId, string> = { warmup: 'Почати розминку', lesson: 'Почати урок', opening: 'До дебюту', games: 'До партій' };

/** Розминка за наявними задачами: скільки їх і чи всі вони зівки. Задач немає – count 0. */
const warm = () => warmupInfo(allPuzzles(), SESSION_SIZE);

function heroText(next: BlockId | null, done: number): string {
  if (!next) return 'План на сьогодні закрито. Завтра – наступний крок.';
  if (next === 'warmup') {
    const w = warm();
    if (!w.count) return state.profile ? 'Задачі збираються з твоїх партій під час розбору. Поки що почни з уроку.' : 'Почни з уроку. Додай нік – і розминка збереться з твоїх партій.';
    return `Почни з розминки: ${warmupTitle(w.count, w.pure)} – із твоїх партій.`;
  }
  if (next === 'lesson') return 'Розминка є. Далі – урок «Перевірка перед ходом».';
  if (next === 'opening') return done ? 'Далі – дебют: італійська партія за обидва кольори.' : 'Далі – дебют.';
  return 'Лишились партії. Зіграй рапід на Chess.com – розбір піде сам.';
}

function rateCard(): string {
  const p = state.profile;
  if (!p || p.rating == null) {
    return `<section class="g rate nodata"><span class="lbl">Рейтинг · рапід</span><div class="num" aria-label="немає даних">–</div>
      <p>${p ? 'На Chess.com у тебе ще немає рейтингу в рапіді.' : 'Додай нік – тут з\'явиться твій рейтинг із Chess.com.'}</p></section>`;
  }
  const l = ladder(p.rating);
  const goal = l.next ? `ще ${l.left} до ${l.next}` : 'мету 2100 взято';
  return `<section class="g rate"><div class="hd"><span class="lbl">Рейтинг · рапід</span><div class="num" data-testid="rating">${p.rating}</div><span class="goal">${goal}</span></div>
    <ol class="route" aria-label="Сходинки: ${RUNGS.join(', ')}"><span class="fill" style="width:${(l.pct * 100).toFixed(1)}%"></span><span class="me" style="left:${(l.pct * 100).toFixed(1)}%" aria-hidden="true"><b>ти тут</b></span>
    ${RUNGS.map((r, i) => `<li class="${p.rating! >= r ? 'y' : ''}" style="left:${RUNG_POS[i] * 100}%">${r}</li>`).join('')}</ol></section>`;
}

function streakCard(): string {
  const days = [...state.days.values()];
  const t = today();
  const s = streak(days, t);
  const sub = s.todayDone ? 'сьогодні зараховано' : s.count ? 'сьогодні ще не зараховано' : 'почнеться з розминки й уроку';
  return `<section class="g strk"><div class="hd"><span class="lbl">Серія</span><div class="num">${s.count} ${plural(s.count, 'день', 'дні', 'днів')}</div><span class="lbl">${sub}</span></div>
    <ol class="days" aria-label="Останні сім днів">${week(days, t).map((d) => `<li class="${d.done ? 'y' : ''}${d.today ? ' td' : ''}"><i></i>${d.label}<span class="vh">${d.done ? ' – зараховано' : ' – ні'}</span></li>`).join('')}</ol></section>`;
}

function planBlocks(): string {
  const rec = todayRec();
  const next = nextBlock(rec);
  const t = today();
  const todays = state.games.filter((g) => dateKey(new Date(g.end * 1000)) === t);
  const gamesText = todays.length
    ? `Сьогодні зіграно ${todays.length}, розібрано ${todays.filter((g) => g.scan).length}.`
    : 'Зіграй рапід на Chess.com – блок закриється сам, щойно партію буде розібрано.';
  const w = warm();
  const owner = state.bundled.length > 0;
  const info: Record<BlockId, { lbl: string; ic: string; h: string; p: string; extra?: string }> = {
    warmup: w.count
      ? { lbl: 'Розминка', ic: 'target', h: warmupTitle(w.count, w.pure), p: w.pure ? 'Позиції з твоїх партій, де хід щось віддав.' : 'Позиції з твоїх партій: де хід щось віддав і де ти пройшов повз удар.' }
      : { lbl: 'Розминка', ic: 'target', h: 'Задачі з твоїх партій', p: state.profile ? 'З\'являться під час розбору партій – із позицій, де був один явно найсильніший хід.' : 'Додай нік – задачі зберуться з твоїх власних партій.' },
    lesson: { lbl: 'Урок', ic: 'eye', h: 'Перевірка перед ходом', p: 'Три питання перед кожним ходом – щоб фігури не лишались під боєм.' },
    opening: {
      lbl: 'Дебют', ic: 'flag', h: 'Італійська партія', p: 'Чорними – розвивай коня, а не втрачай темп. Білими – c3 і d4.',
      extra: `<div class="x">${miniBoard(AFTER_NF6, 'b', 'Італійська партія: чорні зіграли кінь f6', [{ from: 'g8', to: 'f6' }])}<span class="mv">3...<svg class="fg" viewBox="0 0 100 100" aria-hidden="true"><use href="#p-n"/></svg>f6${owner ? '<br><s>3...h6</s>' : ''}</span></div>`,
    },
    games: { lbl: 'Партії', ic: 'clock', h: 'Рапід із розбором', p: gamesText },
  };
  return BLOCKS.map((b) => {
    const i = info[b.id];
    const done = !!rec?.[b.id];
    const now = !done && next === b.id;
    return `<a class="g blk${done ? ' done' : ''}${now ? ' now' : ''}" href="${HREF[b.id]}" data-block="${b.id}"><span class="ico${now ? '' : ' q'}">${icon(done ? 'check' : i.ic)}</span><div><span class="lbl">${i.lbl}${done ? ' · зроблено' : now ? ' · зараз' : ''}</span><h3>${i.h}</h3><p>${i.p}</p></div><span class="pill${now ? ' a' : ''}">${b.min} хв</span>${i.extra || ''}</a>`;
  }).join('');
}

function focusCard(): string {
  const d = diagnose(state.games);
  if (d.analysed && d.blunders >= 5) {
    const part = d.groups.attack / d.blunders;
    return `<section class="g focus">${donut(part, `${pct(d.groups.attack, d.blunders)}%`, `${pct(d.groups.attack, d.blunders)} відсотків`)}
      <div><span class="lbl">Тема етапу</span><h3>Перевірка перед ходом</h3><p>Стільки твоїх грубих помилок – фігура або пішак під боєм. Спершу прибираємо їх.</p></div></section>`;
  }
  return `<section class="g focus"><span class="ico xl">${icon('eye')}</span>
    <div><span class="lbl">Тема етапу</span><h3>Перевірка перед ходом</h3><p>До 1500 головне – не лишати фігури під боєм. ${state.profile ? 'Цифри з\'являться, щойно розберемо партії.' : 'Додай нік – і побачиш, скільки очок це коштує саме тобі.'}</p></div></section>`;
}

export function todayView(root: HTMLElement): Cleanup {
  let nickErr = '';
  let nickVal = '';
  const render = () => {
    const rec = todayRec();
    const mins = minutesDone(rec);
    const next = nextBlock(rec);
    const c = 2 * Math.PI * 44;
    const on = (mins / PLAN_MINUTES) * c;
    const date = new Intl.DateTimeFormat('uk', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
    const onb = state.profile ? '' : `<section class="g onb" aria-labelledby="onb-h"><div class="hd"><span class="ico xl">${piece('n', 'w')}</span><div><h2 id="onb-h">Почнімо з твоїх партій</h2><p>Введи нік – завантажу твої рапід-партії, розберу їх рушієм і покажу, де губляться очки.</p></div></div>
      <div>${state.sync.status === 'loading' ? `<p class="lbl" role="status">Завантажую партії з Chess.com…</p><div class="bar ind"><i></i></div>` : nickForm(nickVal, nickErr)}${state.sync.status === 'error' ? errNote(state.sync.error!) : ''}</div></section>`;
    // задач ще немає – ведемо на урок, а не на порожню розминку
    const first: BlockId | null = next === 'warmup' && !warm().count ? (rec?.lesson ? 'opening' : 'lesson') : next;
    const cta = first
      ? `<a class="btn btn-1" href="${HREF[first]}">${icon('play')}${CTA[first]} · ${BLOCKS.find((b) => b.id === first)!.min} хв</a>`
      : `<a class="btn btn-2" href="#/train">Ще задачі</a>`;
    root.innerHTML = `${topBar()}<div class="bento">${onb}
      <section class="g hero"><div class="ring" role="img" aria-label="Зроблено ${mins} хвилин зі ${PLAN_MINUTES}"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="tr" cx="50" cy="50" r="44" stroke-width="10"/>${mins ? `<circle class="pr" cx="50" cy="50" r="44" stroke-width="10" stroke-dasharray="${on.toFixed(1)} ${(c - on).toFixed(1)}"/>` : ''}</svg><div class="c"><b>${mins}</b><span>зі ${PLAN_MINUTES} хв</span></div></div>
        <div><span class="lbl">${date[0].toUpperCase() + date.slice(1)}</span><h1>Сьогодні</h1><p>${heroText(next, mins)}</p></div>${cta}</section>
      ${rateCard()}${streakCard()}
      <section class="plan" aria-label="План на день"><h2>План на день <span>${BLOCKS.length} блоки · ${PLAN_MINUTES} хв</span></h2><div class="blks">${planBlocks()}</div></section>
      ${focusCard()}</div>`;
  };
  render();
  const onSubmit = async (e: Event) => {
    const f = (e.target as Element).closest('[data-form="nick"]') as HTMLFormElement | null;
    if (!f) return;
    e.preventDefault();
    nickVal = String(new FormData(f).get('nick') || '').trim();
    if (!validNick(nickVal)) {
      nickErr = nickVal ? 'Нік – це 3–25 латинських літер, цифр, дефісів або підкреслень.' : 'Введи нік, під яким граєш на Chess.com.';
      render();
      (root.querySelector('#nick') as HTMLElement | null)?.focus();
      return;
    }
    nickErr = '';
    await sync(nickVal);
    // партії можуть завантажитись частково – тоді теж ідемо до них, помилку з повтором покаже той екран
    if (state.profile) go('#/games');
  };
  const onClick = async (e: Event) => {
    if (!(e.target as Element).closest('[data-act="retry"]')) return;
    const nick = nickVal || lastNick;
    if (!nick) return;
    await sync(nick);
    if (state.profile) go('#/games');
  };
  root.addEventListener('submit', onSubmit);
  root.addEventListener('click', onClick);
  const off = onChange(() => {
    // не перемальовуємо, поки людина набирає нік
    if (document.activeElement && root.contains(document.activeElement) && document.activeElement.id === 'nick') return;
    render();
  });
  return () => {
    off();
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
  };
}
