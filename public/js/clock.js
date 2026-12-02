// Clocks of imported games: reads the time control and the [%clk] comments of the PGN, works out
// the time each move took and whether it was played short of time. No UI.
import { formatNumber } from './format.js';
import { t } from './i18n.js';

/**
 * Time control from the PGN's TimeControl header.
 * "180+2" → { base: 180, inc: 2 }; "600" → { base: 600, inc: 0 };
 * "1/259200" (correspondence, chess.com "daily") → { daily: true, base: null, inc: 0 }; "-" or empty → null.
 */
export function parseTimeControl(tc) {
  const text = String(tc ?? '').trim();
  if (/^\d+\/\d+$/.test(text)) return { daily: true, base: null, inc: 0 };
  const m = text.match(/^(\d+(?:\.\d+)?)(?:\+(\d+(?:\.\d+)?))?$/);
  if (!m) return null;
  return { daily: false, base: +m[1], inc: m[2] ? +m[2] : 0 };
}

/** Seconds in a clock comment: "[%clk 0:02:41.5]" → 161.5 (null if there is none). */
export function parseClock(comment) {
  const m = String(comment ?? '').match(/\[%clk\s+(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)\]/);
  if (!m) return null;
  return (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3];
}

/**
 * Clocks of a game loaded in chess.js (after loadPgn): seconds left to the player who moved,
 * after each move. null for moves without a clock. Empty list if there are none.
 */
export function readClocks(chess) {
  const byFen = new Map(chess.getComments().map(c => [c.fen, parseClock(c.comment)]));
  const clocks = chess.history({ verbose: true }).map(m => byFen.get(m.after) ?? null);
  return clocks.some(c => c != null) ? clocks : [];
}

/** "2:41", "0:08.4" (tenths below 10 s, decimal separator of the interface language), "1:02:41". */
export function formatClock(sec) {
  if (sec == null) return '';
  const s = Math.max(0, sec);
  if (s < 10) return `0:0${formatNumber(s, 1)}`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.floor(s % 60);
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(r).padStart(2, '0')}`;
}

/** Time used on a move: "0.4 s", "12 s", "1:05". */
export function formatSpent(sec) {
  if (sec == null) return '';
  if (sec < 10) return t('chess.clock.seconds', { seconds: formatNumber(sec, 1) });
  if (sec < 60) return t('chess.clock.seconds', { seconds: Math.round(sec) });
  return formatClock(sec);
}

/** Words for a time-pressure level ('low' | 'critical'): "low on time", "time trouble". */
export const pressureText = pressure => (pressure ? t(`chess.clock.pressure.${pressure}`) : '');

// "Low on time" thresholds by time control: with 3 minutes it is 18 s; with 10 minutes, 60 s.
const clamp = (x, lo, hi) => Math.round(Math.min(hi, Math.max(lo, x)) * 10) / 10;
export function pressureLimits(tc) {
  if (tc?.daily) return null;
  const base = tc?.base;
  return base
    ? { low: clamp(base * 0.1, 10, 60), critical: clamp(base * 0.03, 5, 15) }
    : { low: 30, critical: 10 };
}

/**
 * Times of each move. clocks: seconds after each move (see readClocks).
 * firstColor: who makes the first move ('w' or 'b').
 * → [{ clock, before, spent, pressure: null | 'low' | 'critical' }] (null where there is no clock).
 * before = what the player had while thinking about the move; spent = what it took (minus the increment).
 */
export function moveTimes(clocks, tc, firstColor = 'w') {
  if (!clocks?.length) return [];
  const limits = pressureLimits(tc);
  const inc = tc?.inc || 0;
  const last = { w: tc?.base ?? null, b: tc?.base ?? null };
  return clocks.map((clock, i) => {
    const color = (i % 2 === 0) === (firstColor === 'w') ? 'w' : 'b';
    if (clock == null) { last[color] = null; return null; }
    const before = last[color];
    last[color] = clock;
    const spent = before == null ? null : Math.max(0, +(before - clock + inc).toFixed(1));
    const pressure = !limits || before == null ? null
      : before <= limits.critical ? 'critical' : before <= limits.low ? 'low' : null;
    return { clock, before, spent, pressure };
  });
}

/** Each side's clock in the position after `ply` moves (the last time it showed). */
export function clocksAt(times, tc, ply, firstColor = 'w') {
  const out = { w: tc?.base ?? null, b: tc?.base ?? null };
  if (tc?.daily) return { w: null, b: null };
  for (let i = 0; i < Math.min(ply, times.length); i++) {
    const color = (i % 2 === 0) === (firstColor === 'w') ? 'w' : 'b';
    if (times[i]) out[color] = times[i].clock;
  }
  return out;
}
