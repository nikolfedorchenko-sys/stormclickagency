import type { DayRec, GameRec } from './types';

export type BlockId = 'warmup' | 'lesson' | 'opening' | 'games';

export const BLOCKS: { id: BlockId; min: number }[] = [
  { id: 'warmup', min: 15 },
  { id: 'lesson', min: 25 },
  { id: 'opening', min: 20 },
  { id: 'games', min: 40 },
];
export const PLAN_MINUTES = BLOCKS.reduce((a, b) => a + b.min, 0);

const pad = (n: number) => String(n).padStart(2, '0');

/** Ключ дня за місцевим часом: РРРР-ММ-ДД. */
export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return dateKey(new Date(y, m - 1, d + n));
}

/** День зараховано, коли закрито розминку й урок або дебют. */
export function dayDone(d: DayRec | undefined): boolean {
  return !!d && !!d.warmup && (!!d.lesson || !!d.opening);
}

export function minutesDone(d: DayRec | undefined): number {
  if (!d) return 0;
  return BLOCKS.reduce((a, b) => a + (d[b.id] ? b.min : 0), 0);
}

/** Перший незакритий блок за порядком плану. */
export function nextBlock(d: DayRec | undefined): BlockId | null {
  for (const b of BLOCKS) if (!d || !d[b.id]) return b.id;
  return null;
}

/** Серія: скільки днів поспіль зараховано. Незакритий сьогоднішній день серію не обриває. */
export function streak(days: DayRec[], today: string): { count: number; todayDone: boolean } {
  const done = new Set(days.filter(dayDone).map((d) => d.date));
  const todayDone = done.has(today);
  let count = 0;
  let cur = todayDone ? today : addDays(today, -1);
  while (done.has(cur)) {
    count++;
    cur = addDays(cur, -1);
  }
  return { count, todayDone };
}

const WD = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

/** Останні сім днів, сьогодні – останній. */
export function week(days: DayRec[], today: string): { date: string; label: string; done: boolean; today: boolean }[] {
  const done = new Set(days.filter(dayDone).map((d) => d.date));
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const date = addDays(today, -i);
    const [y, m, d] = date.split('-').map(Number);
    out.push({ date, label: WD[new Date(y, m - 1, d).getDay()], done: done.has(date), today: i === 0 });
  }
  return out;
}

export const RUNGS = [1200, 1500, 1800, 2100];

/** Де на шкалі стоять сходинки (частка ширини) і з якого рейтингу шкала починається. */
export const RUNG_POS = [0.08, 0.37, 0.66, 1];
const SCALE_FROM = 900;

/** Сходинка рейтингу: наступна позначка, скільки пунктів до неї і місце на шкалі (0…1). */
export function ladder(rating: number): { next: number | null; left: number; pct: number } {
  const next = RUNGS.find((r) => r > rating) ?? null;
  const xs = [SCALE_FROM, ...RUNGS];
  const ps = [0, ...RUNG_POS];
  let pct = rating <= xs[0] ? 0 : 1;
  for (let i = 1; i < xs.length; i++) {
    if (rating > xs[i - 1] && rating <= xs[i]) pct = ps[i - 1] + ((rating - xs[i - 1]) / (xs[i] - xs[i - 1])) * (ps[i] - ps[i - 1]);
  }
  return { next, left: next ? next - rating : 0, pct };
}

/** Блок «Партії» закрито, коли за сьогодні є нові партії і всі вони розібрані. */
export function gamesBlockDone(games: Pick<GameRec, 'end' | 'scan'>[], today: string): boolean {
  const mine = games.filter((g) => dateKey(new Date(g.end * 1000)) === today);
  return mine.length > 0 && mine.every((g) => !!g.scan);
}

/** Українська множина: plural(5, 'день', 'дні', 'днів'). */
export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}
