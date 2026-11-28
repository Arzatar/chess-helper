// Monitor de recursos: decide cuántos hilos y cuánta memoria puede usar Stockfish según lo que
// el resto del PC está usando en este momento, sin pasar nunca de un tope (por defecto 75%).
import os from 'node:os';
import { EventEmitter } from 'node:events';

const MB = 1024 * 1024;
export const MEM_RESERVE_MB = 4096; // RAM que siempre se deja libre para el sistema y otros programas

export class ResourceGovernor extends EventEmitter {
  /**
   * ownThreads: cuántos hilos de Stockfish están buscando ahora mismo (para mostrar).
   * ownThreadMs: tiempo acumulado de búsqueda × hilos de todos los motores; con él se calcula cuánta
   * CPU usaron de verdad durante el intervalo (una foto instantánea confunde pausas con carga ajena).
   */
  constructor({ maxShare = 0.75, ownThreads = () => 0, ownThreadMs = null, interval = 1500 } = {}) {
    super();
    this.ncpu = os.cpus().length;
    this.maxShare = maxShare;
    this.ownThreads = ownThreads;
    this.ownThreadMs = ownThreadMs;
    this.prevOwnMs = ownThreadMs?.() ?? 0;
    this.prevAt = Date.now();
    this.otherLoad = 0; // hilos lógicos que ocupan otros programas (promedio suavizado)
    this.busyPct = 0;
    this.prev = this.cpuTimes();
    this.timer = setInterval(() => this.sample(), interval);
    this.timer.unref();
  }

  cpuTimes() {
    let idle = 0, total = 0;
    for (const c of os.cpus()) {
      const t = c.times;
      idle += t.idle;
      total += t.user + t.nice + t.sys + t.irq + t.idle;
    }
    return { idle, total };
  }

  sample() {
    const now = this.cpuTimes();
    const dTotal = now.total - this.prev.total, dIdle = now.idle - this.prev.idle;
    this.prev = now;
    if (dTotal <= 0) return;
    const busy = 1 - dIdle / dTotal;
    this.busyPct = Math.round(busy * 100);
    // Lo que no es nuestro: carga total menos los hilos que Stockfish usó en promedio en el intervalo
    let own = this.ownThreads();
    if (this.ownThreadMs) {
      const ms = this.ownThreadMs(), at = Date.now();
      own = Math.max(0, ms - this.prevOwnMs) / Math.max(1, at - this.prevAt);
      this.prevOwnMs = ms;
      this.prevAt = at;
    }
    const other = Math.max(0, busy * this.ncpu - own);
    // Sube rápido (para ceder enseguida cuando abres un juego) y baja más lento
    const k = other > this.otherLoad ? 0.7 : 0.3;
    this.otherLoad = this.otherLoad * (1 - k) + other * k;
    this.emit('update', this.state());
  }

  /** Tope absoluto de hilos (nunca se usa el 100% del PC). */
  get cap() {
    return Math.max(1, Math.floor(this.ncpu * this.maxShare));
  }

  /** Hilos disponibles ahora: el tope menos lo que usan otros programas. */
  get threads() {
    return Math.max(1, Math.min(this.cap, Math.floor(this.cap - this.otherLoad)));
  }

  get freeMB() {
    return Math.floor(os.freemem() / MB);
  }

  setMaxShare(share) {
    this.maxShare = Math.min(0.95, Math.max(0.1, share));
    this.emit('update', this.state());
  }

  state() {
    return {
      ncpu: this.ncpu,
      cap: this.cap,
      threads: this.threads,
      own: this.ownThreads(),
      busyPct: this.busyPct,
      otherPct: Math.round((this.otherLoad / this.ncpu) * 100),
      freeMB: this.freeMB,
      maxShare: this.maxShare,
    };
  }
}

/** Tamaño de la tabla hash del motor de análisis según la RAM libre al arrancar. */
export function pickHashMB() {
  const free = os.freemem() / MB - MEM_RESERVE_MB;
  if (free > 12000) return 2048;
  if (free > 6000) return 1024;
  if (free > 3000) return 512;
  return 256;
}
