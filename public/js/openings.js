// Opening names for the interface (design.md §5.2, A2.8-3): without the ECO code ("B90 Sicilian
// Defense: Najdorf Variation" → "Sicilian Defense: Najdorf Variation") and, in other languages,
// translated where the catalog knows the name: whole names first ("Sicilian Defense" → "Defensa
// siciliana"), then the usual endings ("Najdorf Variation" → "variante Najdorf"). Names it does
// not know stay as they are (proper names usually are).
import { language, has, t } from './i18n.js';

const ENDINGS = ['Variation', 'Attack', 'Gambit', 'Countergambit', 'Defense', 'System', 'Line', 'Opening', 'Game', 'Accepted', 'Declined'];

/** "B90 Sicilian Defense: Najdorf Variation" without the ECO code. */
export const withoutEco = raw => String(raw || '').replace(/^[A-E]\d\d\s+/, '');

// Keys cannot contain dots (they separate the catalog path)
const known = part => !part.includes('.') && has(`chess.opening.name.${part}`);

function translatePart(part) {
  if (known(part)) return t(`chess.opening.name.${part}`);
  const m = part.match(new RegExp(`^(.+) (${ENDINGS.join('|')})$`));
  if (m) return t(`chess.opening.ending.${m[2]}`, { name: known(m[1]) ? t(`chess.opening.name.${m[1]}`) : m[1] });
  return part;
}

/** The opening's name for the interface language. */
export function openingName(raw) {
  const name = withoutEco(raw);
  if (!name || language() === 'en') return name;
  const colon = name.indexOf(': ');
  const family = colon < 0 ? name : name.slice(0, colon);
  const rest = colon < 0 ? [] : name.slice(colon + 2).split(', ');
  const parts = [family, ...rest].map(translatePart);
  parts[0] = parts[0].charAt(0).toUpperCase() + parts[0].slice(1); // "variante X" can start the name
  return parts[0] + (parts.length > 1 ? `: ${parts.slice(1).join(', ')}` : '');
}
