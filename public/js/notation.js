// How moves are shown: standard algebraic notation (SAN, always English inside the app, in PGN and
// FEN) turned into what the user reads. Letters follow the interface language (Ng5 / Cg5); only
// the piece letter changes, never the square. With "Figurines" (Settings › Board › Move notation,
// docs/design.md §7.4) the piece letter is drawn as the board's own piece (app.css `.fig`), while
// the text underneath is still the letter of the interface language, for copying and screen readers.
import { language } from './i18n.js';

/** Piece letters of each interface language, from the English SAN letter. */
export const LETTERS = {
  en: { K: 'K', Q: 'Q', R: 'R', B: 'B', N: 'N' },
  es: { K: 'R', Q: 'D', R: 'T', B: 'A', N: 'C' },
};
const FIGURINES = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
export const NOTATIONS = ['letters', 'figurines'];

let style = 'letters';
/** The style used by sanHtml and sanTextHtml when none is given ('letters' or 'figurines'). */
export const setNotation = value => { style = NOTATIONS.includes(value) ? value : 'letters'; };
export const notation = () => style;

// A SAN token: optional piece letter, optional origin, optional capture, square, promotion, check
const SAN_IN_TEXT = /\b([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|O-O(?:-O)?[+#]?)/g;
const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

/**
 * SAN as plain text. style: 'letters' (default, by language) or 'figurine' (Unicode symbols, for
 * places that cannot hold markup). Piece letters are the uppercase K Q R B N (files are lowercase,
 * castling is O-O).
 */
export function displaySan(san, { lang = language(), style: s = 'letters' } = {}) {
  if (typeof san !== 'string') return san;
  const map = s === 'figurine' ? FIGURINES : LETTERS[lang] || LETTERS.en;
  return san.replace(/[KQRBN]/g, p => map[p]);
}

/** Replaces every SAN move inside a text (e.g. an explanation line "28.Rxa8 Kxa8"). */
export function displaySanInText(text, opts) {
  if (typeof text !== 'string') return text;
  return text.replace(SAN_IN_TEXT, m => displaySan(m, opts));
}

/**
 * SAN as HTML (already escaped), in the chosen notation. With figurines each piece letter becomes
 * <span class="fig" data-piece="n">C</span>: the letter stays in the text, the piece is drawn over it.
 */
export function sanHtml(san, { lang = language(), notation: n = style } = {}) {
  if (typeof san !== 'string') return esc(san);
  if (n !== 'figurines') return esc(displaySan(san, { lang }));
  const map = LETTERS[lang] || LETTERS.en;
  return esc(san).replace(/[KQRBN]/g, p => `<span class="fig" data-piece="${p.toLowerCase()}">${map[p]}</span>`);
}

/** A text with SAN moves inside, as HTML (escaped), with the moves in the chosen notation. */
export function sanTextHtml(text, opts) {
  if (typeof text !== 'string') return esc(text);
  let out = '', last = 0;
  for (const m of text.matchAll(SAN_IN_TEXT)) {
    out += esc(text.slice(last, m.index)) + sanHtml(m[0], opts);
    last = m.index + m[0].length;
  }
  return out + esc(text.slice(last));
}
