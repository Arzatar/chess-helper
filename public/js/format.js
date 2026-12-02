// Number and evaluation formatting for the UI, in one place so every screen writes numbers the
// same way. For now the UI is Spanish (comma decimals); the i18n phase will pass the user's locale.
// Evaluations use a real minus sign (−) and mates are written "M3".

export const DEFAULT_LOCALE = 'es';
const MINUS = '−';

/** 1.5 → "1,5"; with sign: "+1,5" / "−1,5". Never "−0,0". */
export function formatNumber(x, decimals = 1, { sign = false, locale = DEFAULT_LOCALE } = {}) {
  if (!Number.isFinite(x)) return '–';
  const abs = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false,
  }).format(Math.abs(x));
  const isZero = Number(abs.replace(',', '.')) === 0;
  return (x < 0 && !isZero ? MINUS : sign && x > 0 && !isZero ? '+' : '') + abs;
}

/**
 * Engine evaluation from White's side: "+1,5", "−0,3", "M3" (White mates), "−M3" (Black mates),
 * "1-0"/"0-1" when the game is already over. score: { cp } or { mate, win }.
 */
export function formatEval(score, decimals = 1, opts = {}) {
  if (!score) return '…';
  if (score.mate != null) {
    if (score.mate === 0) return score.win === 'w' ? '1-0' : '0-1';
    return `${score.win === 'w' ? '' : MINUS}M${Math.abs(score.mate)}`;
  }
  return formatNumber(score.cp / 100, decimals, { sign: true, ...opts });
}

/** The same evaluation seen from `color`'s side ("+2,0" means good for that player). */
export function formatEvalFor(score, color, decimals = 1, opts = {}) {
  if (!score) return '?';
  if (score.mate != null) {
    if (score.mate === 0) return score.win === color ? 'ganada' : 'perdida';
    return `${score.win === color ? '' : MINUS}M${Math.abs(score.mate)}`;
  }
  return formatNumber((color === 'w' ? score.cp : -score.cp) / 100, decimals, { sign: true, ...opts });
}

/** Plain-language advantage from `color`'s side: "tienes mate", "ventaja clara", "igualdad"… */
export function advantageWords(score, color) {
  if (!score) return 'sin evaluar';
  if (score.mate != null) return score.win === color ? 'tienes mate' : 'el rival tiene mate';
  const v = (color === 'w' ? score.cp : -score.cp) / 100;
  const a = Math.abs(v);
  if (a < 0.7) return 'igualdad';
  if (a < 2) return v > 0 ? 'estás algo mejor' : 'el rival está algo mejor';
  if (a < 5) return v > 0 ? 'tienes ventaja clara' : 'el rival tiene ventaja clara';
  return v > 0 ? 'vas ganando' : 'vas perdiendo';
}
