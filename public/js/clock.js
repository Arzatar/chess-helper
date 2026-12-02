// Relojes de partidas importadas: lee el control de tiempo y los [%clk] del PGN, calcula el tiempo
// que usó cada jugada y si se jugó con poco tiempo. Sin interfaz.
import { formatNumber } from './format.js';

/**
 * Control de tiempo del encabezado TimeControl del PGN.
 * "180+2" → { base: 180, inc: 2 }; "600" → { base: 600, inc: 0 };
 * "1/259200" (por correspondencia, chess.com "daily") → { daily: true, base: null, inc: 0 }; "-" o vacío → null.
 */
export function parseTimeControl(tc) {
  const text = String(tc ?? '').trim();
  if (/^\d+\/\d+$/.test(text)) return { daily: true, base: null, inc: 0 };
  const m = text.match(/^(\d+(?:\.\d+)?)(?:\+(\d+(?:\.\d+)?))?$/);
  if (!m) return null;
  return { daily: false, base: +m[1], inc: m[2] ? +m[2] : 0 };
}

/** Segundos de un comentario con reloj: "[%clk 0:02:41.5]" → 161.5 (null si no tiene). */
export function parseClock(comment) {
  const m = String(comment ?? '').match(/\[%clk\s+(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)\]/);
  if (!m) return null;
  return (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3];
}

/**
 * Relojes de una partida cargada en chess.js (después de loadPgn): segundos que le quedaban a
 * quien movió, tras cada jugada. null en las jugadas sin reloj. Lista vacía si no hay ninguno.
 */
export function readClocks(chess) {
  const byFen = new Map(chess.getComments().map(c => [c.fen, parseClock(c.comment)]));
  const clocks = chess.history({ verbose: true }).map(m => byFen.get(m.after) ?? null);
  return clocks.some(c => c != null) ? clocks : [];
}

/** "2:41", "0:08.4" (décimas con menos de 10 s), "1:02:41". */
export function formatClock(sec) {
  if (sec == null) return '';
  const s = Math.max(0, sec);
  if (s < 10) return `0:0${formatNumber(s, 1)}`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.floor(s % 60);
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(r).padStart(2, '0')}`;
}

/** Tiempo usado en una jugada: "0.4 s", "12 s", "1:05". */
export function formatSpent(sec) {
  if (sec == null) return '';
  if (sec < 10) return `${formatNumber(sec, 1)} s`;
  if (sec < 60) return `${Math.round(sec)} s`;
  return formatClock(sec);
}

// Umbrales de "poco tiempo" según el ritmo: con 3 minutos son 18 s; con 10 minutos, 60 s.
const clamp = (x, lo, hi) => Math.round(Math.min(hi, Math.max(lo, x)) * 10) / 10;
export function pressureLimits(tc) {
  if (tc?.daily) return null;
  const base = tc?.base;
  return base
    ? { low: clamp(base * 0.1, 10, 60), critical: clamp(base * 0.03, 5, 15) }
    : { low: 30, critical: 10 };
}

/**
 * Tiempos de cada jugada. clocks: segundos tras cada jugada (ver readClocks).
 * firstColor: quién hace la primera jugada ('w' o 'b').
 * → [{ clock, before, spent, pressure: null | 'low' | 'critical' }] (null donde no hay reloj).
 * before = lo que tenía al pensar la jugada; spent = lo que gastó (descontando el incremento).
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

/** Reloj de cada bando en la posición tras `ply` jugadas (lo último que marcó). */
export function clocksAt(times, tc, ply, firstColor = 'w') {
  const out = { w: tc?.base ?? null, b: tc?.base ?? null };
  if (tc?.daily) return { w: null, b: null };
  for (let i = 0; i < Math.min(ply, times.length); i++) {
    const color = (i % 2 === 0) === (firstColor === 'w') ? 'w' : 'b';
    if (times[i]) out[color] = times[i].clock;
  }
  return out;
}
