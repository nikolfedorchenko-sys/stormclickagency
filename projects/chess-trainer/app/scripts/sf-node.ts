// Stockfish 16 (NNUE) у Node – для скриптів перевірки задач і дебютних ліній.
// У цій збірці команди треба слати через onCustomMessage, а не postMessage.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export interface Line {
  t: 'cp' | 'mate';
  v: number;
  pv: string[];
  depth: number;
}

export interface Sf {
  search(fen: string, moves: string[], depth: number, multipv?: number): Promise<Line[]>;
}

export async function startSf(hashMb = 64): Promise<Sf> {
  const init = require('stockfish/src/stockfish-nnue-16-single.js');
  const sf = await init()();
  let lines: Line[] = [];
  let done: ((l: Line[]) => void) | null = null;
  sf.addMessageListener((l: string) => {
    if (l.startsWith('info') && l.includes(' score ') && l.includes(' pv ')) {
      const sc = l.match(/score (cp|mate) (-?\d+)/);
      const mp = l.match(/ multipv (\d+)/);
      const d = l.match(/info depth (\d+)/);
      const pv = l.split(' pv ')[1].trim().split(/\s+/);
      if (sc && d) lines[(mp ? +mp[1] : 1) - 1] = { t: sc[1] as 'cp' | 'mate', v: +sc[2], pv, depth: +d[1] };
    } else if (l.startsWith('bestmove') && done) {
      const r = done;
      done = null;
      r(lines);
    }
  });
  const send = (c: string) => sf.onCustomMessage(c);
  send('uci');
  send(`setoption name Hash value ${hashMb}`);
  let curPv = 1;
  return {
    search(fen, moves, depth, multipv = 1) {
      return new Promise((res) => {
        lines = [];
        done = res;
        if (multipv !== curPv) {
          send(`setoption name MultiPV value ${multipv}`);
          curPv = multipv;
        }
        send(`position fen ${fen}${moves.length ? ' moves ' + moves.join(' ') : ''}`);
        send(`go depth ${depth}`);
      });
    },
  };
}
