import { Chess } from 'chess.js';
import type { GameRec, Profile } from './types';

export type ApiErrorKind = 'network' | 'notfound' | 'unavailable' | 'limited';

export class ApiError extends Error {
  constructor(public kind: ApiErrorKind, msg?: string) {
    super(msg || kind);
  }
}

const API = 'https://api.chess.com/pub/player/';

/** Нік на Chess.com: латинка, цифри, дефіс і підкреслення, 3–25 знаків. */
export function validNick(s: string): boolean {
  return /^[A-Za-z0-9_-]{3,25}$/.test(s.trim());
}

/** Адреса партії на Chess.com – єдиний вигляд, який приймаємо з API і з резервної копії. */
export const GAME_URL = /^https:\/\/www\.chess\.com\/game\/(?:live|daily)\/(\d{1,20})$/;

export type FetchFn = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

export interface NetOpts {
  /** Скільки разів повторити запит після 429, 5xx або обриву мережі. */
  retries: number;
  /** Скільки чекати відповіді на один запит, мс. */
  timeoutMs: number;
  /** Пауза перед повтором: мс для спроби 1, 2, … */
  backoffMs: number[];
  /** Найдовша пауза, на яку погоджуємось за заголовком Retry-After, мс. */
  maxWaitMs: number;
  sleep: (ms: number) => Promise<void>;
}

export const NET: NetOpts = {
  retries: 2, timeoutMs: 20000, backoffMs: [1500, 4000], maxWaitMs: 15000,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

/**
 * Один запит до API з тайм-аутом і повторами. 404 – гравця немає; 429 і 403 – Chess.com обмежив запити;
 * 5xx і зламана відповідь – сервіс недоступний; обрив або тайм-аут – немає зв'язку.
 */
export async function getJson(fetchFn: FetchFn, url: string, net: NetOpts = NET): Promise<any> {
  let last: ApiError = new ApiError('network');
  let pause = 0;
  for (let attempt = 0; attempt <= net.retries; attempt++) {
    if (attempt > 0) await net.sleep(pause);
    pause = net.backoffMs[Math.min(attempt, net.backoffMs.length - 1)] ?? 0;
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), net.timeoutMs) : null;
    let r: Response;
    try {
      r = await fetchFn(url, ctl ? { signal: ctl.signal } : undefined);
    } catch {
      last = new ApiError('network');
      // пристрій сам знає, що мережі немає, – повтори лише затягнуть очікування
      if (typeof navigator !== 'undefined' && navigator.onLine === false) throw last;
      continue;
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (r.status === 404) throw new ApiError('notfound');
    if (r.status === 429) {
      last = new ApiError('limited', '429');
      const ra = Number(r.headers?.get?.('retry-after'));
      if (Number.isFinite(ra) && ra > 0) {
        if (ra * 1000 > net.maxWaitMs) throw last; // просять чекати довго – не тримаємо людину, продовжимо наступного разу
        pause = ra * 1000;
      }
      continue;
    }
    if (r.status === 403) throw new ApiError('limited', '403'); // блокування: повтор лише погіршить
    if (r.status >= 500) {
      last = new ApiError('unavailable', String(r.status));
      continue;
    }
    if (!r.ok) throw new ApiError('unavailable', String(r.status));
    try {
      return await r.json();
    } catch {
      last = new ApiError('unavailable', 'json');
    }
  }
  throw last;
}

const OPENINGS: [RegExp, string][] = [
  [/^Italian-Game/, 'Італійська партія'],
  [/^Giuoco-Piano/, 'Італійська партія'],
  [/^Two-Knights/, 'Захист двох коней'],
  [/^Four-Knights/, 'Дебют чотирьох коней'],
  [/^Three-Knights/, 'Дебют трьох коней'],
  [/^Ruy-Lopez/, 'Іспанська партія'],
  [/^Scotch/, 'Шотландська партія'],
  [/^Sicilian/, 'Сицилійський захист'],
  [/^French/, 'Французький захист'],
  [/^Caro-Kann/, 'Захист Каро – Канн'],
  [/^Scandinavian/, 'Скандинавський захист'],
  [/^Richter-Veresov/, 'Атака Ріхтера – Вересова'],
  [/^Semi-Slav/, 'Напівслов\'янський захист'],
  [/^Danish-Gambit/, 'Данський гамбіт'],
  [/^Old-Indian/, 'Давньоіндійський захист'],
  [/^Petrovs?/, 'Російська партія'],
  [/^Philidor/, 'Захист Філідора'],
  [/^Pirc/, 'Захист Пірца – Уфімцева'],
  [/^Modern/, 'Сучасний захист'],
  [/^Alekhines?/, 'Захист Алехіна'],
  [/^Vienna/, 'Віденська партія'],
  [/^Bishops-Opening/, 'Дебют слона'],
  [/^Center-Game/, 'Центральний дебют'],
  [/^Kings-Gambit/, 'Королівський гамбіт'],
  [/^Kings-Pawn/, 'Дебют королівського пішака'],
  [/^Queens-Gambit/, 'Ферзевий гамбіт'],
  [/^Queens-Pawn/, 'Дебют ферзевого пішака'],
  [/^London/, 'Лондонська система'],
  [/^Slav/, "Слов'янський захист"],
  [/^Kings-Indian/, 'Староіндійський захист'],
  [/^Nimzo-Indian/, 'Захист Німцовича'],
  [/^Queens-Indian/, 'Новоіндійський захист'],
  [/^Dutch/, 'Голландський захист'],
  [/^English/, 'Англійський початок'],
  [/^Reti/, 'Дебют Реті'],
  [/^Ponziani/, 'Дебют Понціані'],
  [/^Englund/, 'Гамбіт Енглунда'],
  [/^Nimzowitsch-Defense/, 'Дебют Німцовича'],
  [/^Owens?/, 'Захист Оуена'],
  [/^Mieses/, 'Дебют Мізеса'],
  [/^Polish/, 'Дебют Сокольського'],
  [/^Birds?/, 'Дебют Берда'],
  [/^Grob/, 'Атака Гроба'],
  [/^Hungarian/, 'Угорська партія'],
  [/^Nimzowitsch-Larsen/, 'Дебют Ларсена'],
  [/^Saragossa/, 'Сарагоський дебют'],
  [/^Van-t-Kruijs/, 'Дебют ван-т Крейса'],
  [/^Zukertort/, 'Дебют Цукерторта'],
  [/^Barnes/, 'Дебют Барнса'],
  [/^Indian-Game/, 'Індійський захист'],
];

/** Назва дебюту з адреси Chess.com. Відомі – українською, решта – як у джерелі. */
export function ecoName(slug: string | null): string {
  if (!slug || /^undefined$/i.test(slug)) return 'Дебют не визначено';
  for (const [re, name] of OPENINGS) if (re.test(slug)) return name;
  return slug.replace(/-/g, ' ').replace(/\s+\d+\.{1,3}.*$/, '').trim();
}

/** Перетворює партію з відповіді API на запис застосунку. null – не рапід, не класичні шахи або зламаний PGN. */
export function parseGame(raw: any, nick: string): GameRec | null {
  if (!raw || raw.time_class !== 'rapid' || raw.rules !== 'chess' || !raw.pgn || !raw.white || !raw.black) return null;
  // id та адреса потрапляють у посилання – приймаємо лише справжню адресу партії
  const um = GAME_URL.exec(String(raw.url));
  if (!um) return null;
  const num = (v: unknown) => (Number.isFinite(+(v as number)) ? Math.round(+(v as number)) : 0);
  const me = nick.toLowerCase();
  const col = String(raw.white.username).toLowerCase() === me ? 'w' : String(raw.black.username).toLowerCase() === me ? 'b' : null;
  if (!col) return null;
  try {
    const c = new Chess();
    c.loadPgn(raw.pgn);
    const hist = c.history();
    if (!hist.length) return null;
    const byFen: Record<string, number> = {};
    for (const cm of c.getComments()) {
      const m = (cm.comment || '').match(/%clk (\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m) byFen[cm.fen] = +m[1] * 3600 + +m[2] * 60 + +m[3];
    }
    const b = new Chess();
    const clk: (number | null)[] = [];
    for (const san of hist) {
      b.move(san);
      clk.push(byFen[b.fen()] ?? null);
    }
    const mine = col === 'w' ? raw.white : raw.black;
    const opp = col === 'w' ? raw.black : raw.white;
    const eco = (raw.pgn.match(/\[ECOUrl "[^"]*\/openings\/([^"]+)"/) || [])[1] || null;
    return {
      id: um[1], url: um[0], end: num(raw.end_time), col,
      myRes: String(mine.result), opRes: String(opp.result), myR: num(mine.rating), opR: num(opp.rating),
      opp: String(opp.username).slice(0, 40), tc: String(raw.time_control).slice(0, 20), eco, moves: hist, clk,
    };
  } catch {
    return null;
  }
}

export interface SyncResult {
  profile: Profile;
  games: GameRec[];
  /** Чи дійшли до кінця: false – зупинились на помилці, error каже якій. */
  complete: boolean;
  error?: ApiErrorKind;
}

export interface SyncHooks {
  /** Гравця знайдено, список місяців відомий. Викликається до першого місяця. */
  onStart?: (profile: Profile, total: number) => void | Promise<void>;
  /** Один місяць завантажено: його партії та профіль, у якому цей місяць уже позначено як завантажений. */
  onMonth?: (games: GameRec[], profile: Profile, done: number, total: number) => void | Promise<void>;
}

/**
 * Завантажує рейтинг і рапід-партії гравця – місяць за місяцем, по одному запиту за раз.
 * Місяці, які вже лежать у profile.archives, не качає вдруге; останній місяць перечитує завжди – у ньому з'являються нові партії.
 * Після кожного місяця викликає onMonth, щоб уже завантажене збереглось. Якщо місяць не вдався,
 * повертає те, що встигли, з complete=false: наступний виклик продовжить із того самого місяця.
 * Помилка до першого місяця (нік, мережа) кидається як ApiError.
 */
export async function syncPlayer(nick: string, prev: Profile | null, fetchFn: FetchFn, hooks: SyncHooks = {}, net: NetOpts = NET): Promise<SyncResult> {
  const n = encodeURIComponent(nick.trim().toLowerCase());
  const stats = await getJson(fetchFn, `${API}${n}/stats`, net);
  const arch = await getJson(fetchFn, `${API}${n}/games/archives`, net);
  const all: string[] = (Array.isArray(arch.archives) ? arch.archives : []).filter((u: unknown) => typeof u === 'string' && u.startsWith(`${API}`));
  const same = !!prev && prev.nick.toLowerCase() === nick.trim().toLowerCase();
  const known = new Set(same ? prev!.archives : []);
  const lastUrl = all[all.length - 1];
  const todo = all.filter((u) => u === lastUrl || !known.has(u)).reverse();
  const rapid = stats.chess_rapid || {};
  const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
  const profile: Profile = {
    nick: nick.trim(),
    rating: numOrNull(rapid.last?.rating),
    best: numOrNull(rapid.best?.rating),
    tactics: numOrNull(stats.tactics?.highest?.rating),
    fetchedAt: same ? prev!.fetchedAt : 0,
    archives: all.filter((u) => known.has(u) && u !== lastUrl),
  };
  await hooks.onStart?.({ ...profile }, todo.length);
  const games: GameRec[] = [];
  let done = 0;
  for (const url of todo) {
    let m: any;
    try {
      m = await getJson(fetchFn, url, net);
    } catch (e) {
      return { profile, games, complete: false, error: e instanceof ApiError ? e.kind : 'unavailable' };
    }
    const month: GameRec[] = [];
    for (const raw of Array.isArray(m.games) ? m.games : []) {
      const g = parseGame(raw, nick);
      if (g) month.push(g);
    }
    games.push(...month);
    if (url !== lastUrl) profile.archives = [...profile.archives, url];
    await hooks.onMonth?.(month, { ...profile }, ++done, todo.length);
  }
  profile.fetchedAt = Date.now();
  return { profile, games, complete: true };
}
