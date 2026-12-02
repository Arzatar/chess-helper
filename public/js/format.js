// Number and evaluation formatting for the UI, in one place so every screen writes numbers the
// same way, in the interface language: "77.1 · +1.5" in English, "77,1 · +1,5" in Spanish.
// Evaluations use a real minus sign (−) and mates are written "M3".
import { language, intlLocale, t } from './i18n.js';

const MINUS = '−';

/** 1.5 → "1.5" / "1,5"; with sign: "+1.5" / "−1.5". Never "−0.0". */
export function formatNumber(x, decimals = 1, { sign = false, locale = intlLocale(language()) } = {}) {
  if (!Number.isFinite(x)) return '–';
  const abs = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false,
  }).format(Math.abs(x));
  const isZero = !/[1-9]/.test(abs);
  return (x < 0 && !isZero ? MINUS : sign && x > 0 && !isZero ? '+' : '') + abs;
}

/**
 * Engine evaluation from White's side: "+1.5", "−0.3", "M3" (White mates), "−M3" (Black mates),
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

/** The same evaluation seen from `color`'s side ("+2.0" means good for that player). */
export function formatEvalFor(score, color, decimals = 1, opts = {}) {
  if (!score) return '?';
  if (score.mate != null) {
    if (score.mate === 0) return t(score.win === color ? 'chess.advantage.won' : 'chess.advantage.lost');
    return `${score.win === color ? '' : MINUS}M${Math.abs(score.mate)}`;
  }
  return formatNumber((color === 'w' ? score.cp : -score.cp) / 100, decimals, { sign: true, ...opts });
}

/** Plain-language advantage from `color`'s side: "you have mate", "equal position"… */
export function advantageWords(score, color) {
  if (!score) return t('chess.advantage.unknown');
  if (score.mate != null) return t(score.win === color ? 'chess.advantage.youMate' : 'chess.advantage.opponentMate');
  const v = (color === 'w' ? score.cp : -score.cp) / 100;
  const a = Math.abs(v);
  const side = v > 0 ? 'you' : 'opponent';
  if (a < 0.7) return t('chess.advantage.equal');
  if (a < 2) return t(`chess.advantage.slight.${side}`);
  if (a < 5) return t(`chess.advantage.clear.${side}`);
  return t(`chess.advantage.winning.${side}`);
}

/**
 * The evaluation from `color`'s side as one of design.md §7.6's levels: 'equal', 'slightlyBetter',
 * 'slightlyWorse', 'clearlyBetter', 'clearlyWorse', 'winning', 'losing', 'mateFor', 'mateAgainst'.
 * Thresholds (pawns): 0.5, 1.5 and 3.
 */
export function evalLevel(score, color) {
  if (!score) return null;
  if (score.mate != null) return score.win === color ? 'mateFor' : 'mateAgainst';
  const v = (color === 'w' ? score.cp : -score.cp) / 100;
  const a = Math.abs(v);
  if (a < 0.5) return 'equal';
  if (a < 1.5) return v > 0 ? 'slightlyBetter' : 'slightlyWorse';
  if (a < 3) return v > 0 ? 'clearlyBetter' : 'clearlyWorse';
  return v > 0 ? 'winning' : 'losing';
}

/** The level in words, in the interface language ("clearly worse" / "desventaja clara"). */
export const evalLevelText = (score, color) => (score ? t(`chess.level.${evalLevel(score, color)}`) : t('chess.advantage.unknown'));
