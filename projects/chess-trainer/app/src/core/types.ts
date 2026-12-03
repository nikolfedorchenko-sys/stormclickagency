// Спільні типи даних застосунку.

/** Оцінка позиції з боку білих. t='mate', v=0 – мат уже на дошці, ms – хто виграв (1 білі, -1 чорні). */
export interface PlyEval {
  t: 'cp' | 'mate';
  v: number;
  ms: number;
  best: string | null;
}

export type Color = 'w' | 'b';
export type Phase = 'op' | 'mid' | 'end';
export type BlunderType = 'hung' | 'loose' | 'mate' | 'take' | 'win' | 'check' | 'tactic' | 'pos';
export type Outcome = 'win' | 'loss' | 'draw';

export interface Blunder {
  ply: number;
  san: string;
  uci: string;
  type: BlunderType;
  ph: Phase;
  drop: number;
  fen: string;
  best: string | null;
}

/** Підсумок розбору однієї партії – з нього складається діагноз. */
export interface GameScan {
  v: number;
  out: Outcome;
  blunders: Blunder[];
  myMoves: number;
  oppBlunders: number;
  unpunished: number;
  maxAdv: number;
  /** Шанс на перемогу після 10 ходів (півхід 20 або кінець партії). */
  after10: number;
  /** Секунд на годиннику після мого останнього ходу; null, якщо годинника немає. */
  clockLeft: number | null;
  /** Шанс на перемогу (з мого боку) у кожній позиції – для графіка. */
  wp: number[];
}

export interface GameRec {
  id: string;
  url: string;
  end: number;
  col: Color;
  myRes: string;
  opRes: string;
  myR: number;
  opR: number;
  opp: string;
  tc: string;
  eco: string | null;
  moves: string[];
  /** Годинник після кожного півходу (секунди). */
  clk: (number | null)[];
  an?: { evals: PlyEval[]; depth: number; engine: string; at: number };
  scan?: GameScan;
}

export interface Puzzle {
  id: string;
  fen: string;
  sol: string;
  solSan: string;
  /** Найкраще продовження, починаючи з розв'язку (SAN). */
  line: string[];
  played: string;
  playedUci: string;
  /** Чим суперник карає зіграний у партії хід (SAN). */
  refute: string[];
  type: BlunderType;
  ph: Phase;
  url: string;
  move: number;
  /** Розв'язок веде до мату за стільки ходів. */
  mate?: number;
  gap: number;
  /** bundled – вшитий набір із партій власника; own – знайдено в браузері; neutral – навчальний приклад не з партій гравця. */
  src: 'bundled' | 'own' | 'neutral';
  /** Шанс на перемогу того, хто ходить (0…1), після розв'язку і після ходу з партії – за рушієм. */
  be?: number;
  pe?: number;
  /** Після ходу з партії суперник має форсований мат за стільки ходів. */
  oppMate?: number;
  /** Ходи, майже рівні розв'язку (UCI) – їх теж зараховуємо. Лише для навчальних прикладів. */
  alt?: string[];
  /**
   * Пораховані наперед відповіді рушія на хибні ходи: UCI → [відповідь (SAN), шанс на перемогу після неї у відсотках,
   * мат за стільки ходів (якщо є)].
   */
  wrong?: Record<string, [string, number, number?]>;
}

export interface PuzzleProgress {
  id: string;
  seen: number;
  solved: number;
  firstTry: number;
  failed: number;
  last: number;
  /** Задача чекає на повтор (була підказка, показ ходу або помилка). */
  due: boolean;
}

export interface DayRec {
  date: string;
  warmup?: boolean;
  lesson?: boolean;
  opening?: boolean;
  games?: boolean;
}

export interface Profile {
  nick: string;
  rating: number | null;
  best: number | null;
  tactics: number | null;
  fetchedAt: number;
  /** Архіви місяців, які вже завантажено повністю. */
  archives: string[];
}
