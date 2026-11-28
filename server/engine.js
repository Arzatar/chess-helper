// Envoltorio del protocolo UCI para un proceso de Stockfish.
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';
import os from 'node:os';
import { disableThrottling } from './power.js';

export const PRIORITY = {
  belowNormal: os.constants.priority.PRIORITY_BELOW_NORMAL,
  low: os.constants.priority.PRIORITY_LOW, // "inactivo" en Windows: solo usa CPU sobrante
};

export class Engine extends EventEmitter {
  constructor(path, options = {}, { priority = PRIORITY.belowNormal } = {}) {
    super();
    this.path = path;
    this.priority = priority;
    this.options = options; // opciones UCI iniciales, ej. { Threads: 8, Hash: 1024 }
    this.current = {};      // valores actuales de setoption (para no repetirlos)
    this.uciOptions = {};   // opciones que anuncia el motor (min/max/default)
    this.name = 'Stockfish';
    this.chain = Promise.resolve();
    this.seq = 0;
    this.searching = false;
  }

  async start() {
    this.proc = spawn(this.path, [], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    this.proc.stdin.on('error', () => {}); // escribir a un motor ya cerrado no debe tumbar el servidor
    this.proc.on('error', err => {
      // Típico cuando un antivirus bloquea o borra stockfish.exe
      console.error(`No se pudo ejecutar Stockfish (${this.path}): ${err.message}`);
      process.exit(1);
    });
    this.proc.on('exit', code => {
      this.dead = true;
      this.searching = false;
      // Desbloquea a quien estuviera esperando una respuesta de este motor
      for (const line of ['uciok', 'readyok', 'bestmove (none)']) this.emit('line', line);
      this.emit('exit', code);
    });
    // Prioridad baja: los juegos y demás programas del PC siempre van primero
    try { os.setPriority(this.proc.pid, this.priority); } catch { /* sin permiso: seguimos igual */ }
    disableThrottling(this.proc.pid); // que Windows no lo confine a los núcleos de eficiencia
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

  // Envía un comando y resuelve cuando aparece una línea que empieza con `token`.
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

  /** Hilos que este motor tiene trabajando ahora mismo. */
  get activeThreads() {
    return this.searching ? (this.current.Threads || 1) : 0;
  }

  /** Tiempo acumulado de búsqueda × hilos (ms), para medir cuánta CPU usó realmente en un intervalo. */
  get busyThreadMs() {
    return (this.doneThreadMs || 0) + (this.searching ? (Date.now() - this.searchStart) * this.searchThreads : 0);
  }

  /**
   * Busca en una posición. Las búsquedas se serializan; pedir una nueva detiene la anterior
   * y descarta las que quedaron en cola sin empezar.
   * opts: { fen, go: 'depth 20' | 'movetime 1000' | 'infinite', multipv, options, onInfo }
   * Resuelve con { bestmove, ponder, lines } o null si fue reemplazada antes de empezar.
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
    try { this.send('quit'); } catch { /* ya cerrado */ }
  }
}

// Convierte una línea "info ..." en un objeto. La puntuación se devuelve desde el punto de
// vista de las blancas: { cp } o { mate }, y `win` ('w'|'b') cuando hay mate.
export function parseInfo(line, turn) {
  // En posiciones terminales Stockfish manda "info depth 0 score mate 0" sin pv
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
          // mate 0 = el bando que mueve ya está mateado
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
