// Інтерактивна дошка: хід перетягуванням або двома дотиками, підсвітка можливих ходів, перетворення пішака,
// стрілки, керування з клавіатури. Правила – chess.js.
import { Chess, type Square } from 'chess.js';
import { PIECE_NOM, sanText } from '../core/notation';
import type { Color } from '../core/types';
import { piece } from './icons';

const FILES = 'abcdefgh';

export interface Arrow {
  from: string;
  to: string;
  bad?: boolean;
}

export interface PositionOpts {
  /** Останній хід – підсвітити поля. */
  last?: [string, string] | null;
  /** Хто може ходити на дошці; null – дошка лише для перегляду. */
  movable?: Color | null;
  orientation?: Color;
}

function squares(orientation: Color): string[] {
  const out: string[] = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      out.push(orientation === 'w' ? FILES[f] + (8 - r) : FILES[7 - f] + (r + 1));
    }
  }
  return out;
}

function arrowSvg(arrows: Arrow[], orientation: Color): string {
  const xy = (sq: string) => {
    const f = FILES.indexOf(sq[0]);
    const r = +sq[1];
    return orientation === 'w' ? [f + 0.5, 8 - r + 0.5] : [7 - f + 0.5, r - 0.5];
  };
  const parts = arrows.map((a) => {
    const [x1, y1] = xy(a.from);
    const [x2, y2] = xy(a.to);
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const hx = x2 - ux * 0.38;
    const hy = y2 - uy * 0.38;
    const tip = `${(x2 - ux * 0.06).toFixed(3)},${(y2 - uy * 0.06).toFixed(3)} ${(hx - uy * 0.24).toFixed(3)},${(hy + ux * 0.24).toFixed(3)} ${(hx + uy * 0.24).toFixed(3)},${(hy - ux * 0.24).toFixed(3)}`;
    return `<g${a.bad ? ' class="bad"' : ''}><line x1="${(x1 + ux * 0.3).toFixed(3)}" y1="${(y1 + uy * 0.3).toFixed(3)}" x2="${hx.toFixed(3)}" y2="${hy.toFixed(3)}"/><polygon points="${tip}"/></g>`;
  });
  return `<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">${parts.join('')}</svg>`;
}

/** Статична дошка-мініатюра (без взаємодії). */
export function miniBoard(fen: string, orientation: Color, label: string, arrows: Arrow[] = []): string {
  const c = new Chess(fen);
  const cells = squares(orientation).map((sq) => {
    const dark = (FILES.indexOf(sq[0]) + +sq[1]) % 2 === 1;
    const p = c.get(sq as Square);
    return `<div class="sq ${dark ? 'd' : 'l'}">${p ? piece(p.type, p.color) : ''}</div>`;
  });
  return `<div class="board mini" role="img" aria-label="${label}">${cells.join('')}${arrows.length ? arrowSvg(arrows, orientation) : ''}</div>`;
}

export class Board {
  readonly el: HTMLElement;
  private chess = new Chess();
  private orientation: Color = 'w';
  private movable: Color | null = null;
  private last: [string, string] | null = null;
  private sel: string | null = null;
  private arrows: Arrow[] = [];
  private marks = new Set<string>();
  private bad: string | null = null;
  private focusSq: string | null = null;
  private drag: { from: string; x: number; y: number; ghost: HTMLElement | null; id: number } | null = null;
  private pendingPromo: { from: string; to: string } | null = null;

  /** onMove отримує хід у форматі UCI; позицію дошка сама не змінює – це робить той, хто її тримає. */
  constructor(private onMove: (uci: string) => void = () => {}) {
    this.el = document.createElement('div');
    this.el.className = 'board';
    this.el.setAttribute('role', 'group');
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('pointermove', (e) => this.move(e));
    this.el.addEventListener('pointerup', (e) => this.up(e));
    this.el.addEventListener('pointercancel', () => this.cancelDrag());
    this.el.addEventListener('click', (e) => this.click(e));
    this.el.addEventListener('keydown', (e) => this.key(e));
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get fen(): string {
    return this.chess.fen();
  }

  setPosition(fen: string, o: PositionOpts = {}): void {
    this.chess = new Chess(fen);
    if (o.orientation) this.orientation = o.orientation;
    this.last = o.last ?? null;
    this.movable = o.movable ?? null;
    this.sel = null;
    this.bad = null;
    this.marks.clear();
    this.arrows = [];
    this.pendingPromo = null;
    this.cancelDrag();
    this.render();
  }

  setArrows(a: Arrow[]): void {
    this.arrows = a;
    this.render();
  }

  /** Підсвітити поле (підказка). */
  mark(sq: string | null): void {
    this.marks.clear();
    if (sq) this.marks.add(sq);
    this.render();
  }

  /** Коротко показати, що хід не той. */
  flashBad(sq: string): void {
    this.bad = sq;
    this.render();
    setTimeout(() => {
      if (this.bad === sq) {
        this.bad = null;
        this.render();
      }
    }, 700);
  }

  private dests(from: string): { to: string; capture: boolean; promo: boolean }[] {
    if (!this.movable || this.chess.turn() !== this.movable) return [];
    const seen = new Map<string, { to: string; capture: boolean; promo: boolean }>();
    for (const m of this.chess.moves({ square: from as Square, verbose: true })) {
      seen.set(m.to, { to: m.to, capture: !!m.captured, promo: !!m.promotion });
    }
    return [...seen.values()];
  }

  private canPick(sq: string): boolean {
    const p = this.chess.get(sq as Square);
    return !!p && !!this.movable && p.color === this.movable && this.chess.turn() === this.movable;
  }

  private label(sq: string): string {
    const p = this.chess.get(sq as Square);
    if (!p) return `${sq}, порожнє поле`;
    return `${sq}, ${p.color === 'w' ? 'білий' : 'чорний'} ${PIECE_NOM[p.type]}`;
  }

  private render(): void {
    const active = document.activeElement instanceof HTMLElement && this.el.contains(document.activeElement) ? document.activeElement.dataset.sq : null;
    const dst = this.sel ? this.dests(this.sel) : [];
    const order = squares(this.orientation);
    const inCheck = this.chess.inCheck();
    const turn = this.chess.turn();
    if (!this.focusSq || !order.includes(this.focusSq)) this.focusSq = order.find((s) => this.canPick(s)) || order[56];
    const cells = order.map((sq, i) => {
      const dark = (FILES.indexOf(sq[0]) + +sq[1]) % 2 === 1;
      const p = this.chess.get(sq as Square);
      const d = dst.find((x) => x.to === sq);
      const cls = ['sq', dark ? 'd' : 'l'];
      if (this.last && this.last.includes(sq)) cls.push('lm');
      if (this.sel === sq) cls.push('sel');
      if (this.marks.has(sq)) cls.push('mk');
      if (this.bad === sq) cls.push('bad');
      if (d) cls.push('dst', d.capture ? 'cap' : '');
      if (this.canPick(sq)) cls.push('can');
      if (inCheck && p && p.type === 'k' && p.color === turn) cls.push('chk');
      const coords = (i % 8 === 0 ? `<span class="coord cr">${sq[1]}</span>` : '') + (i >= 56 ? `<span class="coord cf">${sq[0]}</span>` : '');
      return `<button type="button" class="${cls.join(' ')}" data-sq="${sq}" tabindex="${sq === this.focusSq ? 0 : -1}" aria-label="${this.label(sq)}${d ? ', сюди можна піти' : ''}"${this.sel === sq ? ' aria-pressed="true"' : ''}>${coords}${p ? piece(p.type, p.color) : ''}</button>`;
    });
    let promo = '';
    if (this.pendingPromo) {
      const col = this.chess.turn();
      const names: Record<string, string> = { q: 'Ферзь', r: 'Тура', b: 'Слон', n: 'Кінь' };
      promo = `<div class="promo" role="dialog" aria-label="На яку фігуру перетворити пішака"><div>${['q', 'r', 'b', 'n'].map((t) => `<button type="button" data-promo="${t}" aria-label="${names[t]}">${piece(t, col)}</button>`).join('')}</div></div>`;
    }
    this.el.innerHTML = cells.join('') + (this.arrows.length ? arrowSvg(this.arrows, this.orientation) : '') + promo;
    this.el.setAttribute('aria-label', `Шахова дошка. Хід ${turn === 'w' ? 'білих' : 'чорних'}.`);
    if (active) (this.el.querySelector(`[data-sq="${active}"]`) as HTMLElement | null)?.focus();
    if (this.pendingPromo) (this.el.querySelector('[data-promo="q"]') as HTMLElement | null)?.focus();
  }

  /** Вибір фігури щойно відкрито цим самим дотиком: його click не має одразу закрити вікно. */
  private promoFresh = false;

  private sqAt(x: number, y: number): string | null {
    const el = document.elementFromPoint(x, y);
    const b = el instanceof Element ? el.closest('[data-sq]') : null;
    return b && this.el.contains(b) ? (b as HTMLElement).dataset.sq! : null;
  }

  private tryMove(from: string, to: string): boolean {
    const d = this.dests(from).find((x) => x.to === to);
    if (!d) return false;
    if (d.promo) {
      this.pendingPromo = { from, to };
      this.promoFresh = true;
      this.sel = null;
      this.render();
      return true;
    }
    this.sel = null;
    this.onMove(from + to);
    return true;
  }

  /** Вибір поля: дотиком, мишею чи клавіатурою. */
  private pick(sq: string): void {
    if (this.sel && this.sel !== sq && this.tryMove(this.sel, sq)) return;
    if (this.canPick(sq)) this.sel = this.sel === sq ? null : sq;
    else this.sel = null;
    this.focusSq = sq;
    this.render();
  }

  private down(e: PointerEvent): void {
    const t = e.target instanceof Element ? e.target : null;
    const pr = t?.closest('[data-promo]') as HTMLElement | null;
    if (pr || this.pendingPromo) {
      this.promoFresh = false; // новий дотик – уже по вікну вибору
      return; // вибір фігури обробляє click
    }
    const b = t?.closest('[data-sq]') as HTMLElement | null;
    if (!b || e.button > 0) return;
    const sq = b.dataset.sq!;
    if (this.sel && this.sel !== sq && this.tryMove(this.sel, sq)) {
      e.preventDefault();
      return;
    }
    if (this.canPick(sq)) {
      const was = this.sel === sq;
      this.sel = sq;
      this.focusSq = sq;
      this.drag = { from: sq, x: e.clientX, y: e.clientY, ghost: null, id: e.pointerId };
      (this.drag as any).was = was;
      this.render();
      try {
        this.el.setPointerCapture(e.pointerId);
      } catch {
        /* не критично */
      }
      e.preventDefault();
    } else if (this.sel) {
      this.sel = null;
      this.render();
    }
  }

  private move(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.ghost) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
      const src = this.el.querySelector(`[data-sq="${d.from}"]`) as HTMLElement;
      const pc = src.querySelector('.pc');
      if (!pc) return;
      const size = src.getBoundingClientRect().width * (e.pointerType === 'touch' ? 1.7 : 1.1);
      const g = pc.cloneNode(true) as HTMLElement;
      g.classList.add('ghost');
      g.style.width = g.style.height = `${size}px`;
      document.body.appendChild(g);
      d.ghost = g;
      src.classList.add('drag');
    }
    const size = parseFloat(d.ghost.style.width);
    const lift = e.pointerType === 'touch' ? size * 0.55 : 0; // на телефоні фігуру видно над пальцем
    d.ghost.style.left = `${e.clientX - size / 2}px`;
    d.ghost.style.top = `${e.clientY - size / 2 - lift}px`;
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const dragged = !!d.ghost;
    const was = (d as any).was as boolean;
    this.cancelDrag(false);
    if (dragged) {
      const to = this.sqAt(e.clientX, e.clientY);
      if (to && to !== d.from && this.tryMove(d.from, to)) return;
      this.render();
    } else if (was) {
      this.sel = null; // повторний дотик до вибраної фігури знімає вибір
      this.render();
    }
  }

  private cancelDrag(render = true): void {
    if (!this.drag) return;
    this.drag.ghost?.remove();
    try {
      this.el.releasePointerCapture(this.drag.id);
    } catch {
      /* уже відпущено */
    }
    this.drag = null;
    if (render) this.render();
  }

  private click(e: MouseEvent): void {
    const t = e.target instanceof Element ? e.target : null;
    const pr = t?.closest('[data-promo]') as HTMLElement | null;
    if (pr && this.pendingPromo) {
      const { from, to } = this.pendingPromo;
      this.pendingPromo = null;
      this.onMove(from + to + pr.dataset.promo);
      return;
    }
    if (this.pendingPromo) {
      // click від того самого дотику, що відкрив вибір, – не скасування
      if (this.promoFresh) {
        this.promoFresh = false;
        return;
      }
      this.pendingPromo = null; // дотик повз – скасувати перетворення
      this.render();
      return;
    }
    // Мишу й дотик обробляє pointerdown; тут – лише клавіатура (Enter / пробіл).
    if (e.detail !== 0) return;
    const b = t?.closest('[data-sq]') as HTMLElement | null;
    if (b) this.pick(b.dataset.sq!);
  }

  private key(e: KeyboardEvent): void {
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (e.key === 'Escape' && (this.sel || this.pendingPromo)) {
      this.sel = null;
      this.pendingPromo = null;
      this.render();
      return;
    }
    const sq = t?.dataset.sq;
    if (!sq) return;
    const order = squares(this.orientation);
    const i = order.indexOf(sq);
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 };
    const s = step[e.key];
    if (!s) return;
    const j = i + s;
    if (j < 0 || j > 63 || (Math.abs(s) === 1 && Math.floor(j / 8) !== Math.floor(i / 8))) return;
    e.preventDefault();
    this.focusSq = order[j];
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-sq]')) b.tabIndex = b.dataset.sq === this.focusSq ? 0 : -1;
    (this.el.querySelector(`[data-sq="${this.focusSq}"]`) as HTMLElement).focus();
  }
}

/** Опис позиції словами – для підпису до дошки. */
export function moveLabel(san: string): string {
  return sanText(san);
}
