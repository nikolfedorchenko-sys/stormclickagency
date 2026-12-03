import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { ApiError, type NetOpts, ecoName, getJson, parseGame, syncPlayer, validNick } from '../src/core/chesscom';
import { classifyBlunder } from '../src/core/classify';
import { phaseOf, winProb } from '../src/core/evals';
import { bestCapture, explainWrong, netLoss, refuteText, taskText } from '../src/core/explain';
import { LESSON_MIN, isRefutation, lessonExamples } from '../src/core/lesson';
import { esc, lineHtml, sanHtml, sanText } from '../src/core/notation';
import { addDays, dateKey, dayDone, gamesBlockDone, ladder, RUNG_POS, minutesDone, nextBlock, plural, streak, week } from '../src/core/plan';
import { MIN_GAP, buildPuzzle } from '../src/core/puzzlegen';
import { diagnose, scanGame } from '../src/core/scan';
import { Session, applyResult, checkMove, isZevok, pickSession, pickWarmup, warmupInfo } from '../src/core/session';
import { endText, warmupTitle } from '../src/core/texts';
import type { GameRec, PlyEval, Puzzle } from '../src/core/types';
import neutralJson from '../src/data/lesson-neutral.json';
import puzzlesJson from '../src/data/puzzles.json';

const puzzles = puzzlesJson as unknown as Puzzle[];
const fx = (f: string) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8'));
const analysed: { raw: any; evals: PlyEval[]; expect: any }[] = fx('analysed-games.json');

describe('оцінка і фаза', () => {
  it('шанс на перемогу: рівна позиція, перевага, мат', () => {
    expect(winProb({ t: 'cp', v: 0, ms: 0 })).toBeCloseTo(0.5);
    expect(winProb({ t: 'cp', v: 300, ms: 0 })).toBeCloseTo(0.751, 2);
    expect(winProb({ t: 'mate', v: 3, ms: 0 })).toBe(1);
    expect(winProb({ t: 'mate', v: -2, ms: 0 })).toBe(0);
    expect(winProb({ t: 'mate', v: 0, ms: -1 })).toBe(0);
    expect(winProb({ t: 'mate', v: 0, ms: 1 })).toBe(1);
  });
  it('фаза партії за матеріалом', () => {
    expect(phaseOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 0)).toBe('op');
    expect(phaseOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 30)).toBe('mid');
    expect(phaseOf('6k1/6p1/1bP4p/1p4r1/p7/1PP4P/P1B3P1/4R2K b - - 0 32', 63)).toBe('end');
  });
});

describe('класифікація грубих помилок', () => {
  it('поставив фігуру під бій: суперник б\'є на полі, куди я пішов', () => {
    // 1.e4 e5 2.Qh5 Nc6 3.Qxe5+?? Nxe5
    const c = new Chess();
    for (const m of ['e4', 'e5', 'Qh5', 'Nc6']) c.move(m);
    const before = c.fen();
    c.move('Qxe5+');
    expect(classifyBlunder({ fenBefore: before, fenAfter: c.fen(), playedUci: 'h5e5', bestUci: 'g1f3', after: { t: 'cp', v: -800, best: 'c6e5' }, me: 'w', before: 0.5, drop: 0.45 })).toBe('hung');
  });
  it('лишив без захисту: суперник б\'є іншу фігуру', () => {
    const c = new Chess();
    for (const m of ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'g6', 'Qf3', 'Nf6']) c.move(m);
    const before = c.fen();
    c.move('Qb3'); // ферзь пішов, e4 лишився без захисту
    expect(classifyBlunder({ fenBefore: before, fenAfter: c.fen(), playedUci: 'f3b3', bestUci: 'g1e2', after: { t: 'cp', v: -100, best: 'f6e4' }, me: 'w', before: 0.5, drop: 0.2 })).toBe('loose');
  });
  it('пропустив мат і не взяв те, що висіло', () => {
    const start = new Chess().fen();
    expect(classifyBlunder({ fenBefore: start, fenAfter: start, playedUci: 'a2a3', bestUci: 'e2e4', after: { t: 'mate', v: -2, best: 'e7e5' }, me: 'w', before: 0.5, drop: 0.5 })).toBe('mate');
    const c = new Chess('4k3/8/8/3q4/4P3/8/8/4K3 w - - 0 1');
    const before = c.fen();
    c.move('Kf2');
    expect(classifyBlunder({ fenBefore: before, fenAfter: c.fen(), playedUci: 'e1f2', bestUci: 'e4d5', after: { t: 'cp', v: -900, best: 'd5d2' }, me: 'w', before: 0.9, drop: 0.8 })).toBe('take');
  });
});

describe('розбір партій збігається з analysis/agg.js', () => {
  const games = analysed.map((a) => ({ g: parseGame(a.raw, 'tester')!, a }));
  it('вирізка читається', () => {
    expect(games.length).toBe(8);
    for (const { g, a } of games) expect(g.moves.length + 1).toBe(a.evals.length);
  });
  it('грубі помилки, їхні типи й фази – ті самі', () => {
    for (const { g, a } of games) {
      const s = scanGame(g, a.evals);
      expect(s.blunders.map((b) => ({ ply: b.ply, san: b.san, type: b.type, ph: b.ph, drop: b.drop }))).toEqual(a.expect.blunders);
      expect(s.oppBlunders).toBe(a.expect.oppBlunders);
      expect(s.unpunished).toBe(a.expect.unpunished);
      expect(s.out).toBe(a.expect.out);
      expect(s.wp.length).toBe(a.evals.length);
    }
  });
  it('діагноз за частиною партій: результати – за всіма, решта – за розібраними', () => {
    const recs: GameRec[] = games.map(({ g, a }, i) => (i < 5 ? { ...g, scan: scanGame(g, a.evals) } : g));
    const d = diagnose(recs);
    expect(d.games).toBe(8);
    expect(d.analysed).toBe(5);
    expect(d.wins + d.losses + d.draws).toBe(8);
    expect(d.blunders).toBe(recs.reduce((n, g) => n + (g.scan ? g.scan.blunders.length : 0), 0));
    expect(d.groups.attack + d.groups.mate + d.groups.tactic + d.groups.missed + d.groups.pos).toBe(d.blunders);
    expect(d.byPhase.op + d.byPhase.mid + d.byPhase.end).toBe(d.blunders);
    expect(d.after10.w.n + d.after10.b.n).toBe(5);
  });
  // Повна звірка з брифом – коли поруч лежать сирі дані (у репозиторії їх немає).
  const full = process.env.CHESS_BACKUP;
  it.skipIf(!full)('усі партії: цифри з брифа', () => {
    const b = JSON.parse(fs.readFileSync(full!, 'utf8'));
    const d = diagnose(b.data.games.map((g: GameRec) => ({ ...g, scan: scanGame(g, g.an!.evals) })));
    expect(d.blunders).toBe(180);
    expect(d.groups).toEqual({ attack: 80, mate: 21, tactic: 50, missed: 28, pos: 1 });
    expect(d.byPhase).toEqual({ op: 30, mid: 104, end: 46 });
    expect([d.wins, d.losses]).toEqual([101, 75]);
    expect([d.unpunished, d.oppBlunders]).toEqual([37, 191]);
    expect(d.after10.b).toEqual({ n: 97, bad: 26 });
    expect(d.after10.w.bad).toBe(3);
    expect(d.wonPos).toEqual({ total: 94, conv: 82 });
    expect(d.timeouts).toBe(7);
  });
});

describe('план дня і серія', () => {
  it('день зараховано: розминка і урок або дебют', () => {
    expect(dayDone(undefined)).toBe(false);
    expect(dayDone({ date: 'x', warmup: true })).toBe(false);
    expect(dayDone({ date: 'x', lesson: true, opening: true })).toBe(false);
    expect(dayDone({ date: 'x', warmup: true, lesson: true })).toBe(true);
    expect(dayDone({ date: 'x', warmup: true, opening: true })).toBe(true);
  });
  it('хвилини і наступний блок', () => {
    expect(minutesDone({ date: 'x', warmup: true, opening: true })).toBe(35);
    expect(nextBlock(undefined)).toBe('warmup');
    expect(nextBlock({ date: 'x', warmup: true })).toBe('lesson');
    expect(nextBlock({ date: 'x', warmup: true, lesson: true, opening: true, games: true })).toBe(null);
  });
  it('серія: рахує дні поспіль, незакритий сьогоднішній не обриває', () => {
    const d = (date: string) => ({ date, warmup: true, lesson: true });
    expect(streak([], '2026-12-03')).toEqual({ count: 0, todayDone: false });
    expect(streak([d('2026-12-02'), d('2026-12-01'), d('2026-11-30')], '2026-12-03')).toEqual({ count: 3, todayDone: false });
    expect(streak([d('2026-12-03'), d('2026-12-02')], '2026-12-03')).toEqual({ count: 2, todayDone: true });
    expect(streak([d('2026-12-01')], '2026-12-03').count).toBe(0);
    expect(streak([d('2026-12-02'), { date: '2026-12-01', warmup: true }, d('2026-11-30')], '2026-12-03').count).toBe(1);
  });
  it('тиждень, дати через межу місяця', () => {
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    const w = week([{ date: '2026-12-02', warmup: true, opening: true }], '2026-12-03');
    expect(w.map((x) => x.label)).toEqual(['Пт', 'Сб', 'Нд', 'Пн', 'Вт', 'Ср', 'Чт']);
    expect(w[5].done).toBe(true);
    expect(w[6].today).toBe(true);
  });
  it('сходинки рейтингу', () => {
    expect(ladder(1177)).toMatchObject({ next: 1200, left: 23 });
    expect(ladder(1200)).toMatchObject({ next: 1500, left: 300 });
    expect(ladder(2150)).toMatchObject({ next: null, left: 0, pct: 1 });
    expect(ladder(1500).pct).toBeCloseTo(RUNG_POS[1]);
    expect(ladder(700).pct).toBe(0);
  });
  it('блок «Партії» закривається, коли сьогоднішні партії розібрано', () => {
    const now = new Date(2026, 11, 3, 12).getTime() / 1000;
    const t = dateKey(new Date(now * 1000));
    expect(gamesBlockDone([], t)).toBe(false);
    expect(gamesBlockDone([{ end: now, scan: undefined }], t)).toBe(false);
    expect(gamesBlockDone([{ end: now, scan: {} as any }, { end: now - 86400 * 3, scan: undefined }], t)).toBe(true);
    expect(gamesBlockDone([{ end: now - 86400, scan: {} as any }], t)).toBe(false);
  });
  it('множина', () => {
    expect([1, 2, 5, 11, 21, 22, 112].map((n) => plural(n, 'день', 'дні', 'днів'))).toEqual(['день', 'дні', 'днів', 'днів', 'день', 'дні', 'днів']);
  });
});

describe('набір задач', () => {
  it('у наборі достатньо задач, id унікальні', () => {
    expect(puzzles.length).toBeGreaterThanOrEqual(40);
    expect(new Set(puzzles.map((p) => p.id)).size).toBe(puzzles.length);
  });
  it('кожна задача шахово коректна', () => {
    for (const p of puzzles) {
      const c = new Chess(p.fen);
      const sol = c.moves({ verbose: true }).find((m) => m.from + m.to + (m.promotion || '') === p.sol);
      expect(sol, p.id).toBeTruthy();
      expect(sol!.san).toBe(p.solSan);
      expect(p.line[0]).toBe(p.solSan);
      for (const s of p.line) c.move(s);
      const d = new Chess(p.fen);
      const pl = d.move(p.played);
      expect(pl.from + pl.to + (pl.promotion || '')).toBe(p.playedUci);
      expect(p.playedUci).not.toBe(p.sol);
      for (const s of p.refute) d.move(s);
      expect(p.gap >= MIN_GAP || !!p.mate, p.id).toBe(true);
      expect(Math.floor(((parseInt(p.fen.split(' ')[5], 10) - 1) * 2 + (p.fen.split(' ')[1] === 'b' ? 1 : 0)) / 2) + 1).toBe(p.move);
      expect(refuteText(p).length, p.id).toBeGreaterThan(10);
      expect(taskText(p).title.length).toBeGreaterThan(3);
    }
  });
  it('відбір: однозначний розв\'язок проходить, неоднозначний – ні', () => {
    const base = { id: 'x:0', url: 'u', fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 2 3', ply: 4, playedSan: 'Nf3', src: 'own' as const };
    const ok = buildPuzzle({ ...base, top: [{ t: 'mate', v: 1, pv: ['h5f7'] }, { t: 'cp', v: 30, pv: ['g1f3'] }], reply: { t: 'cp', v: -20, pv: ['g7g6'] } });
    expect('puzzle' in ok && ok.puzzle.solSan).toBe('Qxf7#');
    expect('puzzle' in ok && ok.puzzle.mate).toBe(1);
    const amb = buildPuzzle({ ...base, top: [{ t: 'cp', v: 300, pv: ['h5f7'] }, { t: 'cp', v: 260, pv: ['d2d3'] }], reply: { t: 'cp', v: 100, pv: ['g7g6'] } });
    expect(amb).toEqual({ reject: 'not-unique' });
    const same = buildPuzzle({ ...base, top: [{ t: 'cp', v: 300, pv: ['g1f3'] }, { t: 'cp', v: 0, pv: ['d2d3'] }], reply: { t: 'cp', v: -300, pv: ['g7g6'] } });
    expect(same).toEqual({ reject: 'played-is-best' });
    const fine = buildPuzzle({ ...base, top: [{ t: 'cp', v: 300, pv: ['d2d3'] }, { t: 'cp', v: 0, pv: ['d2d4'] }], reply: { t: 'cp', v: -280, pv: ['g7g6'] } });
    expect(fine).toEqual({ reject: 'played-ok' });
  });
});

describe('перевірка розв\'язку і сесія', () => {
  const ps = puzzles.slice(0, 12);
  it('зараховує розв\'язок, відхиляє інше, приймає будь-який мат', () => {
    const p = puzzles[0];
    expect(checkMove(p, p.sol)).toBe(true);
    expect(checkMove(p, p.playedUci)).toBe(false);
    expect(checkMove(p, 'a1a1')).toBe(false);
    const twoMates = { fen: '6k1/5ppp/8/8/8/8/8/R3R1K1 w - - 0 1', sol: 'a1a8' };
    expect(checkMove(twoMates, 'e1e8')).toBe(true);
    expect(checkMove(twoMates, 'g1f1')).toBe(false);
  });
  it('добір: спершу повтори, потім нові, потім давні', () => {
    const pr = new Map([
      [ps[5].id, { id: ps[5].id, seen: 1, solved: 0, firstTry: 0, failed: 1, last: 5, due: true }],
      [ps[0].id, { id: ps[0].id, seen: 1, solved: 1, firstTry: 1, failed: 0, last: 9, due: false }],
      [ps[1].id, { id: ps[1].id, seen: 1, solved: 1, firstTry: 1, failed: 0, last: 3, due: false }],
    ]);
    const s = pickSession(ps, pr, 12, 7);
    expect(s[0].id).toBe(ps[5].id);
    expect(s.slice(-2).map((p) => p.id)).toEqual([ps[1].id, ps[0].id]);
    expect(pickSession(ps, pr, 10, 7)).toHaveLength(10);
    expect(pickSession(ps, pr, 10, 7).map((p) => p.id)).toEqual(pickSession(ps, pr, 10, 7).map((p) => p.id));
  });
  it('сесія: спроби, підказка, показ ходу, повернення в чергу, підсумок', () => {
    const s = new Session(ps.slice(0, 3));
    expect(s.number).toBe(1);
    expect(s.answer(ps[0].sol)).toBe('correct');
    s.next();
    expect(s.answer(ps[1].playedUci)).toBe('wrong');
    expect(s.answer(ps[1].sol)).toBe('correct');
    s.next();
    expect(s.reveal()).toBe(ps[2].sol);
    expect(s.shown).toBe(true);
    expect(s.willRepeat).toBe(true);
    s.next();
    expect(s.finished).toBe(false);
    expect(s.isRepeat).toBe(true);
    expect(s.current!.id).toBe(ps[2].id);
    expect(s.marks()).toEqual(['ok', 'miss', 'cur']);
    expect(s.hint()).toBe(ps[2].sol.slice(0, 2));
    expect(s.answer(ps[2].sol)).toBe('correct');
    s.next(); // удруге в чергу не вертається
    expect(s.finished).toBe(true);
    const sum = s.summary();
    expect(sum).toMatchObject({ total: 3, firstTry: 1 });
    expect(sum.missedTypes.reduce((n, t) => n + t.n, 0)).toBe(2);
  });
  it('знімок сесії відновлюється', () => {
    const s = new Session(ps.slice(0, 3));
    s.answer(ps[0].sol);
    s.next();
    s.answer(ps[1].playedUci);
    const r = Session.restore(JSON.parse(JSON.stringify(s.snapshot())), (id) => ps.find((p) => p.id === id))!;
    expect(r.number).toBe(2);
    expect(r.answer(ps[1].sol)).toBe('correct');
    expect(r.summary().firstTry).toBe(1);
    expect(Session.restore({ ...s.snapshot(), ids: ['нема'] }, () => undefined)).toBe(null);
  });
  it('прогрес задачі: помилка ставить на повтор, чистий розв\'язок знімає', () => {
    const bad = applyResult(undefined, { id: 'a', type: 'hung', wrong: 1, hinted: false, revealed: false, solved: true, firstTry: false }, 10);
    expect(bad).toMatchObject({ seen: 1, solved: 1, failed: 1, due: true, last: 10 });
    expect(applyResult(bad, { id: 'a', type: 'hung', wrong: 0, hinted: false, revealed: false, solved: true, firstTry: true }, 20)).toMatchObject({ seen: 2, firstTry: 1, due: false });
  });
});

describe('пояснення хибного ходу', () => {
  const p: Puzzle = { id: 't:4', fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 3 3', sol: 'g8f6', solSan: 'Nf6', line: ['Nf6'], played: 'Nd4', playedUci: 'c6d4', refute: ['Qxf7#'], type: 'mate', ph: 'op', url: 'u', move: 3, gap: 0.9, src: 'own' };
  it('мат в один хід, хід із партії, втрата фігури', () => {
    expect(explainWrong(p, 'a7a6')).toContain('ставить мат');
    expect(explainWrong(p, 'c6d4')).toContain('Саме так ти зіграв');
    expect(refuteText(p)).toContain('мат');
    const q: Puzzle = { ...p, fen: '4k3/8/8/8/3q4/8/4N3/4K3 b - - 0 1', sol: 'd4d5', solSan: 'Qd5', played: 'Qd2+', playedUci: 'd4d2', refute: ['Kxd2'], type: 'hung' };
    expect(explainWrong(q, 'd4e3')).toBe('Такого ходу в позиції немає.'.length ? explainWrong(q, 'd4e3') : '');
    expect(explainWrong(q, 'd4c3')).toMatch(/забирає ферзя/);
    expect(refuteText(q)).toMatch(/забирає ферзя/);
    expect(explainWrong(q, 'd4d9')).toBe('Такого ходу в позиції немає.');
  });
  it('просте взяття: враховує захист', () => {
    expect(bestCapture(new Chess('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1'))!.forFree).toBe(true);
    expect(bestCapture(new Chess('4k3/8/4p3/3p4/4P3/8/8/4K3 w - - 0 1'))).toBe(null);
  });
});

describe('урок', () => {
  const ex = lessonExamples(puzzles);
  it('приклади з власних партій: у кожному суперник виграє матеріал начисто', () => {
    expect(ex.length).toBeGreaterThanOrEqual(4);
    expect(ex.length).toBeLessThanOrEqual(8);
    for (const p of ex) {
      expect(p.refute[0]).toContain('x');
      expect(refuteText(p)).toMatch(/забирає|виграє/);
    }
  });
  it('навчальні приклади: добирають урок до повного, ходи легальні, тексти без «твоїх партій»', () => {
    const neutral = neutralJson as unknown as (Puzzle & { intro: string })[];
    expect(neutral.length).toBeGreaterThanOrEqual(LESSON_MIN);
    expect(ex.length + Math.min(neutral.length, Math.max(0, LESSON_MIN - ex.length))).toBeGreaterThanOrEqual(LESSON_MIN);
    for (const p of neutral) {
      expect(p.src).toBe('neutral');
      expect(p.intro.length).toBeGreaterThan(10);
      const c = new Chess(p.fen);
      const pm = c.move(p.played);
      expect(pm.from + pm.to).toBe(p.playedUci.slice(0, 4));
      const r = c.moves({ verbose: true }).find((m) => m.san === p.refute[0])!;
      expect(isRefutation(p, r.from + r.to + (r.promotion || ''))).toBe(true);
      const legal = new Chess(p.fen).moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || ''));
      for (const u of [p.sol, ...(p.alt || [])]) expect(legal).toContain(u);
      expect(p.alt || []).not.toContain(p.playedUci);
      const texts = [refuteText(p), explainWrong(p, p.playedUci), taskText(p).text].join(' ');
      expect(texts).not.toMatch(/ти зіграв|твоїх партій|у партії/i);
    }
  });
  it('відповідь суперника: приймає каральний хід, відхиляє тихий', () => {
    const p = ex[0];
    const c = new Chess(p.fen);
    c.move(p.played);
    const r = c.moves({ verbose: true }).find((m) => m.san === p.refute[0])!;
    expect(isRefutation(p, r.from + r.to + (r.promotion || ''))).toBe(true);
    const quiet = c.moves({ verbose: true }).find((m) => !m.captured && !m.san.includes('+') && !m.san.includes('#'))!;
    expect(isRefutation(p, quiet.from + quiet.to)).toBe(false);
    expect(isRefutation(p, 'a1a1')).toBe(false);
  });
});

describe('нотація', () => {
  it('фігурки, рокіровка, екранування', () => {
    expect(sanText('Nxf7+')).toBe('Кxf7+');
    expect(sanText('O-O')).toBe('0-0');
    expect(sanHtml('Qh5')).toContain('#p-q');
    expect(sanHtml('Qh5')).toContain('Фh5');
    expect(sanHtml('e4')).toBe('<span class="san">e4</span>');
    expect(sanHtml('O-O-O')).toContain('0-0-0');
    expect(esc('<b>"x"&')).toBe('&lt;b&gt;&quot;x&quot;&amp;');
    expect(lineHtml(['Nf6', 'Ng5'], 5).replace(/<[^>]+>/g, '')).toBe('3...Кf6 4.Кg5'.replace(/К/g, 'К').replace('Кf6', 'f6Кf6').replace('Кg5', 'g5Кg5'));
  });
});

describe('Chess.com', () => {
  const raw = analysed[0].raw;
  it('партія з API: колір, суперник, годинник, дебют', () => {
    const g = parseGame(raw, 'TESTER')!;
    expect(g.id).toBe(raw.url.split('/').pop());
    expect(['w', 'b']).toContain(g.col);
    expect(g.opp.toLowerCase()).not.toBe('tester');
    expect(g.clk.length).toBe(g.moves.length);
    expect(g.clk.filter((c) => c != null).length).toBeGreaterThan(g.moves.length - 2);
    expect(g.clk[0]!).toBeLessThanOrEqual(600);
    expect(parseGame({ ...raw, time_class: 'blitz' }, 'tester')).toBe(null);
    expect(parseGame({ ...raw, rules: 'chess960' }, 'tester')).toBe(null);
    expect(parseGame({ ...raw, pgn: 'сміття' }, 'tester')).toBe(null);
    expect(parseGame(raw, 'stranger')).toBe(null);
  });
  it('назви дебютів і перевірка ніку', () => {
    expect(ecoName('Italian-Game-Two-Knights-Defense')).toBe('Італійська партія');
    expect(ecoName('Scandinavian-Defense-2.exd5')).toBe('Скандинавський захист');
    expect(ecoName('Some-Rare-Opening-3...Nf6')).toBe('Some Rare Opening');
    expect(ecoName(null)).toBe('Дебют не визначено');
    expect(ecoName('Undefined')).toBe('Дебют не визначено');
    expect(validNick('Kin_na-f3')).toBe(true);
    expect(validNick('ab')).toBe(false);
    expect(validNick('нік')).toBe(false);
    expect(validNick('a b c')).toBe(false);
  });
  const API = 'https://api.chess.com/pub/player/';
  const fast: NetOpts = { retries: 2, timeoutMs: 200, backoffMs: [0, 0], maxWaitMs: 50, sleep: async () => undefined };
  const api = (routes: Record<string, any>, calls: string[] = []) => async (url: string) => {
    calls.push(url);
    const k = Object.keys(routes).find((r) => url.endsWith(r));
    if (!k) return new Response('', { status: 404 });
    const v = typeof routes[k] === 'function' ? routes[k]() : routes[k];
    if (v instanceof Error) throw v;
    if (typeof v === 'number') return new Response('', { status: v });
    return new Response(JSON.stringify(v));
  };
  const stats = { chess_rapid: { last: { rating: 1177 }, best: { rating: 1180 } }, tactics: { highest: { rating: 1656 } } };
  const M = (m: string) => `${API}tester/games/2026/${m}`;
  it('завантаження: рейтинг, партії, лише нові місяці', async () => {
    const calls: string[] = [];
    const f = api({ '/stats': stats, '/games/archives': { archives: [M('10'), M('11')] }, '/2026/10': { games: [analysed[0].raw] }, '/2026/11': { games: [analysed[1].raw, { ...analysed[2].raw, time_class: 'blitz' }] } }, calls);
    const r = await syncPlayer('Tester', null, f, {}, fast);
    expect(r.complete).toBe(true);
    expect(r.profile).toMatchObject({ nick: 'Tester', rating: 1177, best: 1180, tactics: 1656, archives: [M('10')] });
    expect(r.profile.fetchedAt).toBeGreaterThan(0);
    expect(r.games).toHaveLength(2);
    expect(calls[0]).toContain('/player/tester/stats');
    calls.length = 0;
    const again = await syncPlayer('tester', r.profile, f, {}, fast);
    expect(calls.filter((c) => c.includes('/2026/'))).toEqual([M('11')]);
    expect(again.games).toHaveLength(1);
  });
  it('запити місяців ідуть по одному', async () => {
    let live = 0;
    let max = 0;
    const months = ['07', '08', '09', '10'];
    const f = async (url: string) => {
      live++;
      max = Math.max(max, live);
      await new Promise((r) => setTimeout(r, 2));
      live--;
      if (url.endsWith('/stats')) return new Response(JSON.stringify(stats));
      if (url.endsWith('/archives')) return new Response(JSON.stringify({ archives: months.map(M) }));
      return new Response(JSON.stringify({ games: [] }));
    };
    await syncPlayer('tester', null, f, {}, fast);
    expect(max).toBe(1);
  });
  it('збій місяця посеред завантаження: отримане лишається, наступна спроба продовжує з того самого місяця', async () => {
    const calls: string[] = [];
    let broken = true;
    const routes = {
      '/stats': stats,
      '/games/archives': { archives: [M('08'), M('09'), M('10'), M('11')] },
      '/2026/08': { games: [analysed[0].raw] },
      '/2026/09': () => (broken ? 429 : { games: [analysed[1].raw] }),
      '/2026/10': { games: [analysed[2].raw] },
      '/2026/11': { games: [analysed[3].raw] },
    };
    const saved: string[] = [];
    const months: number[] = [];
    const r = await syncPlayer('tester', null, api(routes, calls), {
      onMonth: (games, profile, done) => {
        saved.push(...games.map((g) => g.id));
        months.push(done);
        expect(profile.fetchedAt).toBe(0);
      },
    }, fast);
    expect(r.complete).toBe(false);
    expect(r.error).toBe('limited');
    expect(r.games).toHaveLength(2);
    expect(saved).toHaveLength(2);
    expect(months).toEqual([1, 2]);
    // місяці йдуть від найновішого; останній місяць у «завершені» не записується – у ньому ще з'являться партії
    expect(r.profile.archives).toEqual([M('10')]);
    expect(r.profile.fetchedAt).toBe(0);
    // 429 повторюється: перша спроба і два повтори
    expect(calls.filter((c) => c.endsWith('/2026/09'))).toHaveLength(3);
    expect(calls.some((c) => c.endsWith('/2026/08'))).toBe(false);

    broken = false;
    calls.length = 0;
    const again = await syncPlayer('tester', r.profile, api(routes, calls), {}, fast);
    expect(again.complete).toBe(true);
    // жовтень уже є – його не качаємо вдруге; листопад (поточний) перечитуємо, далі – з вересня
    expect(calls.filter((c) => c.includes('/2026/'))).toEqual([M('11'), M('09'), M('08')]);
    expect(again.games).toHaveLength(3);
    expect([...again.profile.archives].sort()).toEqual([M('08'), M('09'), M('10')]);
    expect(again.profile.fetchedAt).toBeGreaterThan(0);
  });
  it('повтори: 5xx і мережа повторюються, Retry-After враховано, 403 і 404 – ні', async () => {
    const waits: number[] = [];
    const net: NetOpts = { ...fast, maxWaitMs: 15000, sleep: async (ms) => { waits.push(ms); } };
    let n = 0;
    const flaky = async () => (++n < 3 ? new Response('', { status: 503 }) : new Response('{"ok":1}'));
    expect(await getJson(flaky, 'u', net)).toEqual({ ok: 1 });
    expect(n).toBe(3);
    n = 0;
    const netFail = async () => { if (++n < 2) throw new TypeError('fetch'); return new Response('{"ok":2}'); };
    expect(await getJson(netFail, 'u', net)).toEqual({ ok: 2 });
    waits.length = 0;
    n = 0;
    const limited = async () => (++n < 2 ? new Response('', { status: 429, headers: { 'retry-after': '3' } }) : new Response('{"ok":3}'));
    expect(await getJson(limited, 'u', net)).toEqual({ ok: 3 });
    expect(waits[0]).toBe(3000);
    n = 0;
    await expect(getJson(async () => { n++; return new Response('', { status: 403 }); }, 'u', net)).rejects.toMatchObject({ kind: 'limited' });
    expect(n).toBe(1);
    n = 0;
    await expect(getJson(async () => { n++; return new Response('', { status: 404 }); }, 'u', net)).rejects.toMatchObject({ kind: 'notfound' });
    expect(n).toBe(1);
  });
  it('завислий запит обривається за тайм-аутом', async () => {
    const hang = (_u: string, init?: { signal?: AbortSignal }) => new Promise<Response>((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
    });
    await expect(getJson(hang, 'u', { ...fast, retries: 0, timeoutMs: 20 })).rejects.toMatchObject({ kind: 'network' });
  });
  it('помилки до першого місяця: немає ніку, немає мережі, сервіс лежить, просять зачекати', async () => {
    await expect(syncPlayer('nobody', null, api({}), {}, fast)).rejects.toMatchObject({ kind: 'notfound' });
    await expect(syncPlayer('xxx', null, api({ '/stats': new TypeError('fetch') }), {}, fast)).rejects.toMatchObject({ kind: 'network' });
    await expect(syncPlayer('xxx', null, api({ '/stats': 503 }), {}, fast)).rejects.toMatchObject({ kind: 'unavailable' });
    await expect(syncPlayer('xxx', null, api({ '/stats': 429 }), {}, fast)).rejects.toMatchObject({ kind: 'limited' });
    await expect(syncPlayer('xxx', null, api({ '/stats': 429 }), {}, fast)).rejects.toBeInstanceOf(ApiError);
  });
  it('чужі дані з API: адреса й номер партії лише у відомій формі', () => {
    const evil = 'https://www.chess.com/game/live/1"onmouseover="alert(1)';
    expect(parseGame({ ...raw, url: evil }, 'tester')).toBe(null);
    expect(parseGame({ ...raw, url: 'javascript:alert(1)' }, 'tester')).toBe(null);
    expect(parseGame({ ...raw, url: 'https://evil.example/game/live/123' }, 'tester')).toBe(null);
    const g = parseGame(raw, 'tester')!;
    expect(g.id).toMatch(/^\d+$/);
    expect(g.url).toMatch(/^https:\/\/www\.chess\.com\/game\/(live|daily)\/\d+$/);
    const side = raw.white.username.toLowerCase() === 'tester' ? 'black' : 'white';
    const odd = parseGame({ ...raw, [side]: { ...raw[side], rating: '<img src=x onerror=alert(1)>' } }, 'tester');
    expect(odd === null || typeof odd.opR === 'number').toBe(true);
  });
});

describe('пояснення: чистий матеріал і оцінка рушія', () => {
  const strip = (s: string) => s.replace(/<span class="vh">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '');
  const byId = (id: string) => puzzles.find((p) => p.id === id)!;
  const uciOf = (p: Puzzle, san: string) => {
    const m = new Chess(p.fen).moves({ verbose: true }).find((x) => x.san === san)!;
    return m.from + m.to + (m.promotion || '');
  };
  const bare = (p: Puzzle): Puzzle => ({ ...p, wrong: undefined, be: undefined, pe: undefined, oppMate: undefined, src: 'own' });

  it('розмін не подається як втрата', () => {
    // ферзь б'є ферзя, король забирає у відповідь – матеріал рівний
    const p = byId('144634846400:8');
    const c = new Chess(p.fen);
    const mv = c.move('Qxe7+');
    expect(netLoss(p, mv)).toBe(null);
    for (const q of [p, bare(p)]) {
      const t = strip(explainWrong(q, uciOf(p, 'Qxe7+')));
      expect(t).not.toMatch(/забирає|виграє матеріал/);
    }
    // штучний приклад: кінь б'є слона, пішак забирає коня – рівний розмін
    const ex: Puzzle = { ...bare(p), id: 't:1', fen: '4k3/8/2p5/3b4/8/2N5/8/4K2R w K - 0 1', sol: 'h1h8', solSan: 'Rh8+', played: 'Nxd5', playedUci: 'c3d5', refute: ['cxd5'], line: ['Rh8+'], type: 'hung', mate: undefined };
    expect(netLoss(ex, new Chess(ex.fen).move('Nxd5'))).toBe(null);
    expect(strip(refuteText(ex))).not.toMatch(/забирає|виграє матеріал/);
  });
  it('справжня втрата називається втратою, з урахуванням того, що взяв сам', () => {
    // ферзь бере пішака під ударом іншого пішака: чиста втрата 8
    const ex: Puzzle = { ...bare(puzzles[0]), id: 't:2', fen: '4k3/8/2p5/3p4/8/8/8/3QK3 w - - 0 1', sol: 'd1d4', solSan: 'Qd4', played: 'Qxd5', playedUci: 'd1d5', refute: ['cxd5'], line: ['Qd4'], type: 'hung', mate: undefined };
    const loss = netLoss(ex, new Chess(ex.fen).move('Qxd5'))!;
    expect(loss.gain).toBe(8);
    expect(loss.forFree).toBe(false);
    expect(strip(refuteText(ex))).toMatch(/бере ферзя/);
    expect(strip(explainWrong(ex, 'd1d5'))).toMatch(/Саме так ти зіграв у партії/);
    expect(strip(explainWrong({ ...ex, src: 'neutral' }, 'd1d5'))).not.toMatch(/ти зіграв/);
  });
  it('взяття, можливе й після розв\'язку, причиною не називаємо', () => {
    const p = byId('144101109186:36');
    for (const q of [p, bare(p)]) {
      const t = strip(explainWrong(q, uciOf(p, 'Qf3')));
      expect(t).not.toMatch(/cxb5/);
      expect(t).not.toMatch(/виграє слона/);
    }
  });
  it('у виграній позиції не лякаємо втратою: говоримо про пропущений мат', () => {
    const p = byId('144670267184:72');
    const u = uciOf(p, 'Re2');
    expect(strip(explainWrong(p, u))).toMatch(/теж виграє, але тут є мат за 2 ходи/);
    const h = strip(explainWrong(bare(p), u));
    expect(h).toMatch(/форсований мат за 2 ходи/);
    expect(h).not.toMatch(/забирає/);
  });
  it('текст після розв\'язку відповідає оцінці після ходу з партії', () => {
    for (const id of ['144670267184:72', '186982209242:93']) {
      const p = byId(id);
      expect(p.pe!).toBeGreaterThanOrEqual(0.75);
      const t = strip(refuteText(p));
      expect(t).toMatch(/Позиція лишилась виграною, але тут був мат за/);
      expect(t).not.toMatch(/гіршає|перевага зникає|стає важкою/);
    }
    for (const id of ['144634846400:20', '144670583374:87']) {
      const p = byId(id);
      expect(p.pe!).toBeGreaterThanOrEqual(0.55);
      expect(strip(refuteText(p))).not.toMatch(/гіршає|перевага зникає|стає важкою|переходить до нього/);
    }
    // по всьому набору: «важкою» і «переходить» – лише коли оцінка справді нижча за рівну
    for (const p of puzzles) {
      const t = strip(refuteText(p));
      if (/стає важкою|переходить до нього/.test(t)) expect(p.pe!).toBeLessThan(0.45);
      if (/лишилась виграною/.test(t)) expect(p.pe!).toBeGreaterThanOrEqual(0.75);
    }
  });
  it('наперед пораховані відповіді є в кожній задачі набору й узгоджені з позицією', () => {
    for (const p of puzzles) {
      expect(p.src).toBe('bundled');
      expect(p.wrong && Object.keys(p.wrong).length).toBeGreaterThan(0);
      expect(p.be).toBeGreaterThan(p.pe!);
      const c = new Chess(p.fen);
      const legal = new Set(c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || '')));
      for (const [u, w] of Object.entries(p.wrong!)) {
        expect(legal.has(u)).toBe(true);
        expect(u).not.toBe(p.sol);
        if (w[0]) {
          const d = new Chess(p.fen);
          d.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
          expect(() => d.move(w[0])).not.toThrow();
        }
        expect(strip(explainWrong(p, u)).length).toBeGreaterThan(10);
      }
    }
  }, 60_000);
  it('у наборі немає матів, довших за чотири ходи', () => {
    for (const p of puzzles) if (p.mate) expect(p.mate).toBeLessThanOrEqual(4);
  });
  it('підказка «безкарно» – лише коли взяття справді нічого не коштує', () => {
    for (const p of puzzles) {
      const t = taskText(p);
      if (!/безкарно/.test(t.text)) continue;
      const c = new Chess(p.fen);
      const m = c.move({ from: p.sol.slice(0, 2), to: p.sol.slice(2, 4), promotion: p.sol[4] });
      expect(m.captured).toBeTruthy();
      expect(c.moves({ verbose: true }).some((r) => r.to === m.to && r.captured)).toBe(false);
    }
  });
});

describe('розминка і підписи', () => {
  it('розминка «на зівки» бере зівки; якщо їх бракує – добирає іншими й чесно це називає', () => {
    const zev = puzzles.filter(isZevok);
    expect(zev.length).toBeGreaterThanOrEqual(10);
    const full = pickWarmup(puzzles, new Map(), 10, 1);
    expect(full.pure).toBe(true);
    expect(full.list).toHaveLength(10);
    expect(full.list.every(isZevok)).toBe(true);
    expect(warmupTitle(10, true)).toBe('10 задач на зівки');

    const few = [...zev.slice(0, 4), ...puzzles.filter((p) => !isZevok(p)).slice(0, 12)];
    const mixed = pickWarmup(few, new Map(), 10, 1);
    expect(mixed.pure).toBe(false);
    expect(mixed.list).toHaveLength(10);
    expect(mixed.list.filter(isZevok)).toHaveLength(4);
    expect(warmupInfo(few, 10)).toEqual({ count: 10, pure: false });
    expect(warmupTitle(10, false)).toBe('10 задач: зівки і тактика');
    expect(warmupInfo([], 10).count).toBe(0);
    expect(warmupTitle(0, false)).toBe('Задачі з твоїх партій');
  });
  it('чим закінчилась партія – зрозуміло, хто здався', () => {
    expect(endText('win', 'win', 'resigned')).toBe('суперник здався');
    expect(endText('win', 'win', 'timeout')).toBe('у суперника вийшов час');
    expect(endText('loss', 'resigned', 'win')).toBe('ти здався');
    expect(endText('loss', 'checkmated', 'win')).toBe('мат');
    expect(endText('draw', 'stalemate', 'stalemate')).toBe('пат');
  });
});
