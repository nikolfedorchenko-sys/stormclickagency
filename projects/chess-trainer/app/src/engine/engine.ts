// Stockfish у Web Worker. Збірка однопотокова – працює без SharedArrayBuffer і спеціальних заголовків.
import type { EngineLine } from '../core/puzzlegen';

export const ENGINE_NAME = 'Stockfish 17.1 lite';
const START_TIMEOUT = 40000;
/** Один пошук не має тривати довше: інакше вважаємо, що рушій завис. */
const SEARCH_TIMEOUT = 90000;

export class EngineError extends Error {}

export class Engine {
  private w: Worker;
  private lines: EngineLine[] = [];
  private done: ((l: EngineLine[]) => void) | null = null;
  private fail: ((e: Error) => void) | null = null;
  private multipv = 1;
  private dead = false;
  private watchdog = 0;

  private constructor(w: Worker) {
    this.w = w;
  }

  /** Запускає рушій і чекає, поки він відповість. Не відповів за 40 с або впав – EngineError. */
  static start(url = `${import.meta.env.BASE_URL}engine/sf-lite.js`): Promise<Engine> {
    return new Promise((res, rej) => {
      let w: Worker;
      try {
        w = new Worker(url);
      } catch (e) {
        rej(new EngineError(String(e)));
        return;
      }
      const eng = new Engine(w);
      const timer = setTimeout(() => {
        eng.quit();
        rej(new EngineError('timeout'));
      }, START_TIMEOUT);
      w.onerror = (e) => {
        clearTimeout(timer);
        eng.dead = true;
        const err = new EngineError(e.message || 'worker error');
        rej(err);
        eng.fail?.(err);
      };
      w.onmessage = (e) => {
        const l = String(e.data);
        if (l === 'uciok') {
          clearTimeout(timer);
          w.postMessage('setoption name Hash value 32');
          res(eng);
          return;
        }
        eng.onLine(l);
      };
      w.postMessage('uci');
    });
  }

  private onLine(l: string): void {
    if (l.startsWith('info') && l.includes(' score ') && l.includes(' pv ')) {
      const sc = l.match(/score (cp|mate) (-?\d+)/);
      const mp = l.match(/ multipv (\d+)/);
      if (sc) this.lines[(mp ? +mp[1] : 1) - 1] = { t: sc[1] as 'cp' | 'mate', v: +sc[2], pv: l.split(' pv ')[1].trim().split(/\s+/) };
    } else if (l.startsWith('bestmove') && this.done) {
      const d = this.done;
      clearTimeout(this.watchdog);
      this.done = null;
      this.fail = null;
      d(this.lines);
    }
  }

  /** Оцінка позиції: рядки за кількістю multipv, оцінка – з боку того, хто ходить. */
  search(fen: string, depth: number, multipv = 1): Promise<EngineLine[]> {
    if (this.dead) return Promise.reject(new EngineError('dead'));
    return new Promise((res, rej) => {
      this.lines = [];
      this.done = res;
      this.fail = rej;
      if (multipv !== this.multipv) {
        this.w.postMessage(`setoption name MultiPV value ${multipv}`);
        this.multipv = multipv;
      }
      clearTimeout(this.watchdog);
      this.watchdog = setTimeout(() => {
        const f = this.fail;
        this.quit();
        f?.(new EngineError('search timeout'));
      }, SEARCH_TIMEOUT) as unknown as number;
      this.w.postMessage(`position fen ${fen}`);
      this.w.postMessage(`go depth ${depth}`);
    });
  }

  quit(): void {
    this.dead = true;
    clearTimeout(this.watchdog);
    try {
      this.w.terminate();
    } catch {
      /* уже зупинено */
    }
    this.fail?.(new EngineError('stopped'));
    this.done = null;
    this.fail = null;
  }
}
