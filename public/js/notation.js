// How moves are shown: standard algebraic notation (SAN, always English inside the app, in PGN and
// FEN) turned into what the user reads. Letters follow the interface language (Ng5 / Cg5); only
// the piece letter changes, never the square. "figurine" shows piece symbols (♘g5) instead.
import { language } from './i18n.js';

const LETTERS = {
  en: { K: 'K', Q: 'Q', R: 'R', B: 'B', N: 'N' },
  es: { K: 'R', Q: 'D', R: 'T', B: 'A', N: 'C' },
};
const FIGURINES = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };

/**
 * SAN as shown to the user. style: 'letters' (default, by language) or 'figurine'.
 * Piece letters are the uppercase K Q R B N (files are lowercase, castling is O-O).
 */
export function displaySan(san, { lang = language(), style = 'letters' } = {}) {
  if (typeof san !== 'string') return san;
  const map = style === 'figurine' ? FIGURINES : LETTERS[lang] || LETTERS.en;
  return san.replace(/[KQRBN]/g, p => map[p]);
}

/** Replaces every SAN move inside a text (e.g. an explanation line "28.Rxa8 Kxa8"). */
export function displaySanInText(text, opts) {
  if (typeof text !== 'string') return text;
  // A SAN token: optional piece letter, optional origin, optional capture, square, promotion, check
  return text.replace(/\b([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|O-O(?:-O)?[+#]?)/g, m => displaySan(m, opts));
}
