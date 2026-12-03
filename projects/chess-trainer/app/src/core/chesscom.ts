import { Chess } from 'chess.js';
import type { GameRec, Profile } from './types';

export type ApiErrorKind = 'network' | 'notfound' | 'unavailable';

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

type FetchFn = (url: string) => Promise<Response>;

async function getJson(fetchFn: FetchFn, url: string): Promise<any> {
  let r: Response;
  try {
    r = await fetchFn(url);
  } catch {
    throw new ApiError('network');
  }
  if (r.status === 404) throw new ApiError('notfound');
  if (!r.ok) throw new ApiError('unavailable', String(r.status));
  try {
    return await r.json();
  } catch {
    throw new ApiError('unavailable', 'json');
  }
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
  [/^Old-Indian/, 'Староіндійський захист'],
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
  [/^Nimzowitsch-Defense/, 'Захист Німцовича'],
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
      id: String(raw.url).split('/').pop()!, url: String(raw.url), end: +raw.end_time, col,
      myRes: String(mine.result), opRes: String(opp.result), myR: +mine.rating, opR: +opp.rating,
      opp: String(opp.username), tc: String(raw.time_control), eco, moves: hist, clk,
    };
  } catch {
    return null;
  }
}

export interface SyncResult {
  profile: Profile;
  games: GameRec[];
}

/**
 * Завантажує рейтинг і рапід-партії гравця. Місяці, які вже лежать у profile.archives, не качає вдруге;
 * останній місяць перечитує завжди – у ньому з'являються нові партії.
 */
export async function syncPlayer(
  nick: string, prev: Profile | null, fetchFn: FetchFn, onProgress?: (done: number, total: number) => void,
): Promise<SyncResult> {
  const n = encodeURIComponent(nick.trim().toLowerCase());
  const stats = await getJson(fetchFn, `${API}${n}/stats`);
  const arch = await getJson(fetchFn, `${API}${n}/games/archives`);
  const all: string[] = Array.isArray(arch.archives) ? arch.archives : [];
  const known = new Set(prev && prev.nick.toLowerCase() === nick.trim().toLowerCase() ? prev.archives : []);
  const todo = all.filter((u, i) => i === all.length - 1 || !known.has(u)).reverse();
  const games: GameRec[] = [];
  let done = 0;
  onProgress?.(0, todo.length);
  for (const url of todo) {
    const m = await getJson(fetchFn, url);
    for (const raw of m.games || []) {
      const g = parseGame(raw, nick);
      if (g) games.push(g);
    }
    onProgress?.(++done, todo.length);
  }
  const rapid = stats.chess_rapid || {};
  return {
    profile: {
      nick: nick.trim(),
      rating: rapid.last?.rating ?? null,
      best: rapid.best?.rating ?? null,
      tactics: stats.tactics?.highest?.rating ?? null,
      fetchedAt: Date.now(),
      archives: all.slice(0, -1),
    },
    games,
  };
}
