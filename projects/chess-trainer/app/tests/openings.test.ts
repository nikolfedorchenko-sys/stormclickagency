import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { OPENINGS, findChapter, nextChapter } from '../src/data/openings';
import evals from '../src/data/openings-eval.json';

const lines = (evals as any).lines as Record<string, { moves: string; final: number; maxLoss: number; evals: number[] }>;

describe('дебютні лінії', () => {
  it('дві лінії: чорними 3...Кf6 і білими c3–d4', () => {
    expect(OPENINGS.map((o) => o.side)).toEqual(['b', 'w']);
    for (const ch of OPENINGS[0].chapters) expect(ch.moves.slice(0, 6).map((m) => m.san).join(' ')).toBe('e4 e5 Nf3 Nc6 Bc4 Nf6');
    for (const ch of OPENINGS[1].chapters) expect(ch.moves.slice(0, 7).map((m) => m.san).join(' ')).toBe('e4 e5 Nf3 Nc6 Bc4 Bc5 c3');
    expect(OPENINGS[0].chapters.some((c) => c.moves[6]?.san === 'Ng5' && c.moves[9]?.san === 'Na5')).toBe(true);
    expect(OPENINGS[1].chapters.every((c) => c.moves.some((m, i) => m.san === 'd4' && i % 2 === 0))).toBe(true);
  });
  for (const line of OPENINGS) {
    for (const ch of line.chapters) {
      it(`${ch.id}: усі ходи легальні, ходи в поясненнях існують`, () => {
        const c = new Chess();
        expect(ch.start).toBeGreaterThan(0);
        expect(ch.start).toBeLessThan(ch.moves.length);
        for (const m of ch.moves) {
          expect(() => c.move(m.san), `${ch.id} ${m.san}`).not.toThrow();
          for (const ref of (m.note || '').match(/\{[^}]+\}/g) || []) expect(ref).toMatch(/^\{([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?[+#]?|O-O(-O)?)\}$/);
        }
        expect(ch.outro.length).toBeGreaterThan(20);
        // у навчальних розділах користувач робить хоча б три ходи
        if (!ch.demo) expect(ch.moves.filter((_, i) => i >= ch.start && (i % 2 === 0 ? 'w' : 'b') === line.side).length).toBeGreaterThanOrEqual(3);
      });
      it(`${ch.id}: перевірено рушієм`, () => {
        const e = lines[ch.id];
        expect(e, 'запусти npm run openings').toBeTruthy();
        expect(e.moves).toBe(ch.moves.map((m) => m.san).join(' '));
        // жоден хід репертуару не гірший за найкращий більш ніж на пів пішака
        expect(e.maxLoss).toBeLessThanOrEqual(50);
      });
    }
  }
  it('оцінки підтверджують висновки в текстах', () => {
    const forBlack = (id: string) => -lines[id].final;
    // головні лінії чорними – приблизно рівні
    for (const id of ['b-ng5', 'b-d3', 'b-d4', 'b-nc3']) expect(Math.abs(forBlack(id))).toBeLessThanOrEqual(40);
    // 5...Кxd5 – білим краще
    expect(lines['b-liver'].final).toBeGreaterThanOrEqual(30);
    expect(Math.abs(lines['w-main'].final)).toBeLessThanOrEqual(40);
    expect(Math.abs(lines['w-nxe4'].final)).toBeLessThanOrEqual(40);
    expect(lines['w-bb6'].final).toBeGreaterThanOrEqual(150);
    expect(lines['w-d6'].final).toBeGreaterThanOrEqual(30);
  });
  it('пошук розділу і наступний непройдений', () => {
    expect(findChapter('w-main')!.line.side).toBe('w');
    expect(findChapter('нема')).toBe(null);
    expect(nextChapter({})).toBe('b-ng5');
    expect(nextChapter({ 'b-ng5': 1 })).toBe('b-liver');
  });
});
