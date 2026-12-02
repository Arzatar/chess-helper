// UCI protocol wrapper around a Stockfish process.
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';
import os from 'node:os';
import { disableThrottling } from './power.js';

export const PRIORITY = {
  belowNormal: os.constants.priority.PRIORITY_BELOW_NORMAL,
  low: os.constants.priority.PRIORITY_LOW, // "idle" on Windows: only uses spare CPU
};

export class Engine extends EventEmitter {
  constructor(path, options = {}, { priority = PRIORITY.belowNormal } = {}) {
    super();
    this.path = path;
    this.priority = priority;
    this.options = options; // initial UCI options, e.g. { Threads: 8, Hash: 1024 }
    this.current = {};      // current setoption values (so they are not sent twice)
    this.uciOptions = {};   // options the engine announces (min/max/default)
    this.name = 'Stockfish';
    this.chain = Promise.resolve();
    this.seq = 0;
    this.searching = false;
  }

  async start() {
    this.proc = spawn(this.path, [], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    this.proc.stdin.on('error', () => {}); // writing to an engine that already closed must not bring the server down
    this.proc.on('error', err => {
      // Typical when an antivirus blocks or deletes stockfish.exe
      console.error(`Could not run Stockfish (${this.path}): ${err.message}`);
      process.exit(1);
    });
    this.proc.on('exit', code => {
      this.dead = true;
      this.searching = false;
      // Unblocks whoever was waiting for an answer from this engine
      for (const line of ['uciok', 'readyok', 'bestmove (none)']) this.emit('line', line);
      this.emit('exit', code);
    });
    // Low priority: games and the PC's other programs always come first
    try { os.setPriority(this.proc.pid, this.priority); } catch { /* no permission: carry on */ }
    disableThrottling(this.proc.pid); // so Windows does not confine it to the efficiency cores
    createInterface({ input: this.proc.stdout }).on('line', line => this.emit('line', line));

    await this.waitFor('uciok', () => this.send('uci'), line => {
      if (line.startsWith('id name ')) this.name = line.slice(8);
      const m = line.match(/^option name (.+?) type (\w+)(?: default (\S*))?(?: min (-?\d+) max (-?\d+))?/);
      if (m) this.uciOptions[m[1]] = { type: m[2], default: m[3], min: m[4] && +m[4], max: m[5] && +m[5] };
    });
    for (const [k, v] of Object.entries(this.options)) this.setOption(k, v);
    await this.isReady();
  }

  send(cmd) {
    if (!this.dead) this.proc.stdin.write(cmd + '\n');
  }

  setOption(name, value) {
    if (this.current[name] === value) return;
    this.current[name] = value;
    this.send(`setoption name ${name} value ${value}`);
  }

  // Sends a command and resolves when a line starting with `token` appears.
  waitFor(token, sendFn, onLine) {
    return new Promise(resolve => {
      const handler = line => {
        onLine?.(line);
        if (line.startsWith(token)) {
          this.off('line', handler);
          resolve(line);
        }
      };
      this.on('line', handler);
      sendFn();
    });
  }

  isReady() {
    return this.waitFor('readyok', () => this.send('isready'));
  }

  stop() {
    if (this.searching) this.send('stop');
  }

  /** Threads this engine has working right now. */
  get activeThreads() {
    return this.searching ? (this.current.Threads || 1) : 0;
  }

  /** Accumulated search time × threads (ms), to measure how much CPU it really used in an interval. */
  get busyThreadMs() {
    return (this.doneThreadMs || 0) + (this.searching ? (Date.now() - this.searchStart) * this.searchThreads : 0);
  }

  /**
   * Searches a position. Searches are serialized; asking for a new one stops the current one
   * and drops the queued ones that have not started.
   * opts: { fen, go: 'depth 20' | 'movetime 1000' | 'infinite', multipv, options, onInfo }
   * Resolves with { bestmove, ponder, lines }, or null if it was replaced before starting.
   */
  search(opts) {
    const seq = ++this.seq;
    this.stop();
    const run = async () => {
      if (seq !== this.seq) return null;
      this.setOption('MultiPV', opts.multipv || 1);
      for (const [k, v] of Object.entries(opts.options || {})) this.setOption(k, v);
      await this.isReady();
      if (seq !== this.seq) return null;

      const turn = opts.fen.split(' ')[1] || 'w';
      const lines = [];
      this.searchStart = Date.now();
      this.searchThreads = this.current.Threads || 1;
      this.searching = true;
      const bestLine = await this.waitFor('bestmove', () => {
        this.send(`position fen ${opts.fen}`);
        this.send(`go ${opts.go || 'depth 20'}`);
      }, line => {
        const info = parseInfo(line, turn);
        if (!info) return;
        lines[info.multipv - 1] = info;
        opts.onInfo?.(info);
      });
      if (this.searching) this.doneThreadMs = (this.doneThreadMs || 0) + (Date.now() - this.searchStart) * this.searchThreads;
      this.searching = false;
      const [, bestmove, , ponder] = bestLine.split(' ');
      return { bestmove: bestmove === '(none)' ? null : bestmove, ponder: ponder || null, lines };
    };
    const p = this.chain.then(run);
    this.chain = p.catch(() => {});
    return p;
  }

  quit() {
    try { this.send('quit'); } catch { /* already closed */ }
  }
}

// Turns an "info ..." line into an object. The score is given from White's point of view:
// { cp } or { mate }, plus `win` ('w'|'b') when there is a mate.
export function parseInfo(line, turn) {
  // In terminal positions Stockfish sends "info depth 0 score mate 0" without a pv
  if (!line.startsWith('info ') || !line.includes(' score ')) return null;
  if (line.includes(' lowerbound') || line.includes(' upperbound')) return null;
  const tok = line.split(' ');
  const info = { multipv: 1, pv: [] };
  for (let i = 1; i < tok.length; i++) {
    switch (tok[i]) {
      case 'depth': info.depth = +tok[++i]; break;
      case 'seldepth': info.seldepth = +tok[++i]; break;
      case 'multipv': info.multipv = +tok[++i]; break;
      case 'nodes': info.nodes = +tok[++i]; break;
      case 'nps': info.nps = +tok[++i]; break;
      case 'time': info.time = +tok[++i]; break;
      case 'hashfull': info.hashfull = +tok[++i]; break;
      case 'score': {
        const kind = tok[++i], val = +tok[++i];
        const sign = turn === 'w' ? 1 : -1;
        if (kind === 'cp') info.score = { cp: val * sign };
        else {
          // mate 0 = the side to move is already mated
          const stmWins = val > 0;
          info.score = { mate: val * sign, win: stmWins ? turn : (turn === 'w' ? 'b' : 'w') };
        }
        break;
      }
      case 'pv': info.pv = tok.slice(i + 1); i = tok.length; break;
    }
  }
  return info;
}
