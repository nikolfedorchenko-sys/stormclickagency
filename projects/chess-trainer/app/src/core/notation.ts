// Нотація фігурками. У тексті для екранних читалок – українські літери фігур.

const LETTER: Record<string, string> = { K: 'Кр', Q: 'Ф', R: 'Т', B: 'С', N: 'К' };
const SYM: Record<string, string> = { K: 'k', Q: 'q', R: 'r', B: 'b', N: 'n' };

export function esc(s: unknown): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** «Nf3» → «Кf3» – для aria-label і звичайного тексту. */
export function sanText(san: string): string {
  return san.replace(/O/g, '0').replace(/[KQRBN]/g, (c) => LETTER[c]);
}

const fg = (p: string) => `<svg class="fg" viewBox="0 0 100 100" aria-hidden="true"><use href="#p-${p}"/></svg>`;

/** «Nf3» → фігурка коня + «f3». Повертає HTML; для читалок додає текстовий варіант. */
export function sanHtml(san: string): string {
  const body = esc(san).replace(/O/g, '0').replace(/[KQRBN]/g, (c) => fg(SYM[c]));
  if (!/[KQRBN]/.test(san)) return `<span class="san">${body}</span>`;
  return `<span class="san"><span aria-hidden="true">${body}</span><span class="vh">${esc(sanText(san))}</span></span>`;
}

/** Хід із номером: «17...♛f4» або «17.♕f4». ply – номер півходу з нуля. */
export function numbered(san: string, ply: number): string {
  const n = Math.floor(ply / 2) + 1;
  return `${n}${ply % 2 ? '...' : '.'}${sanHtml(san)}`;
}

/** Назва фігури у знахідному відмінку: «забирає коня». */
export const PIECE_ACC: Record<string, string> = { p: 'пішака', n: 'коня', b: 'слона', r: 'туру', q: 'ферзя', k: 'короля' };
export const PIECE_NOM: Record<string, string> = { p: 'пішак', n: 'кінь', b: 'слон', r: 'тура', q: 'ферзь', k: 'король' };

/** Варіант ходів від заданого півходу: «17...♛c2 18.♘g3 0-0». */
export function lineHtml(sans: string[], startPly: number): string {
  return sans
    .map((s, i) => {
      const ply = startPly + i;
      const n = Math.floor(ply / 2) + 1;
      const pre = ply % 2 === 0 ? `${n}.` : i === 0 ? `${n}...` : '';
      return `<span class="nowrap">${pre}${sanHtml(s)}</span>`;
    })
    .join(' ');
}
