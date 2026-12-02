// Resource governor: decides how many threads and how much memory Stockfish may use, given what
// the rest of the PC is using right now, never going over a cap (75% by default).
import os from 'node:os';
import { EventEmitter } from 'node:events';

const MB = 1024 * 1024;
export const MEM_RESERVE_MB = 4096; // RAM always left free for the system and other programs

export class ResourceGovernor extends EventEmitter {
  /**
   * ownThreads: how many Stockfish threads are searching right now (for display).
   * ownThreadMs: accumulated search time × threads of every engine; it gives how much CPU they
   * really used during the interval (an instant snapshot mistakes pauses for other programs' load).
   */
  constructor({ maxShare = 0.75, ownThreads = () => 0, ownThreadMs = null, interval = 1500 } = {}) {
    super();
    this.ncpu = os.cpus().length;
    this.maxShare = maxShare;
    this.ownThreads = ownThreads;
    this.ownThreadMs = ownThreadMs;
    this.prevOwnMs = ownThreadMs?.() ?? 0;
    this.prevAt = Date.now();
    this.otherLoad = 0; // logical threads used by other programs (smoothed average)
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
    // What is not ours: total load minus the threads Stockfish used on average in the interval
    let own = this.ownThreads();
    if (this.ownThreadMs) {
      const ms = this.ownThreadMs(), at = Date.now();
      own = Math.max(0, ms - this.prevOwnMs) / Math.max(1, at - this.prevAt);
      this.prevOwnMs = ms;
      this.prevAt = at;
    }
    const other = Math.max(0, busy * this.ncpu - own);
    // Rises fast (to give way at once when a game is opened) and falls more slowly
    const k = other > this.otherLoad ? 0.7 : 0.3;
    this.otherLoad = this.otherLoad * (1 - k) + other * k;
    this.emit('update', this.state());
  }

  /** Absolute thread cap (100% of the PC is never used). */
  get cap() {
    return Math.max(1, Math.floor(this.ncpu * this.maxShare));
  }

  /** Threads available now: the cap minus what other programs use. */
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

/** Hash table size of the analysis engine, from the free RAM at start. */
export function pickHashMB() {
  const free = os.freemem() / MB - MEM_RESERVE_MB;
  if (free > 12000) return 2048;
  if (free > 6000) return 1024;
  if (free > 3000) return 512;
  return 256;
}
