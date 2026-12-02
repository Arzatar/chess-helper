// Interface languages. Every text the user sees lives in the catalogs (public/locales/<lang>/<area>.json),
// never in the code. Keys are "<area>.<path>", e.g. t('practice.hint.mate', { n: 2 }).
// English is the source language and the fallback for a missing key (the tests forbid missing keys).
// The catalogs are JSON modules, so the same code works in the app and in the Node tests.
import enCommon from '../locales/en/common.json' with { type: 'json' };
import enApp from '../locales/en/app.json' with { type: 'json' };
import enExplain from '../locales/en/explain.json' with { type: 'json' };
import enChess from '../locales/en/chess.json' with { type: 'json' };
import enPractice from '../locales/en/practice.json' with { type: 'json' };
import enServer from '../locales/en/server.json' with { type: 'json' };
import enNews from '../locales/en/news.json' with { type: 'json' };
import esCommon from '../locales/es/common.json' with { type: 'json' };
import esApp from '../locales/es/app.json' with { type: 'json' };
import esExplain from '../locales/es/explain.json' with { type: 'json' };
import esChess from '../locales/es/chess.json' with { type: 'json' };
import esPractice from '../locales/es/practice.json' with { type: 'json' };
import esServer from '../locales/es/server.json' with { type: 'json' };
import esNews from '../locales/es/news.json' with { type: 'json' };

export const CATALOGS = {
  en: { common: enCommon, app: enApp, explain: enExplain, chess: enChess, practice: enPractice, server: enServer, news: enNews },
  es: { common: esCommon, app: esApp, explain: esExplain, chess: esChess, practice: esPractice, server: esServer, news: esNews },
};
export const LANGUAGES = ['en', 'es'];
export const DEFAULT_LANGUAGE = 'en';
/** Locale for Intl (numbers, dates, plurals). */
export const INTL_LOCALE = { en: 'en-US', es: 'es' };

let current = DEFAULT_LANGUAGE;
const listeners = new Set();

export const language = () => current;
export const intlLocale = (lang = current) => INTL_LOCALE[lang] || lang;

/** Changes the interface language and notifies the listeners (the UI re-renders). */
export function setLanguage(lang) {
  if (!LANGUAGES.includes(lang) || lang === current) return;
  current = lang;
  for (const cb of listeners) cb(lang);
}
export const onLanguageChange = cb => { listeners.add(cb); return () => listeners.delete(cb); };

/** Raw catalog entry (string, plural object or nested object) or undefined. */
export function lookup(key, lang = current) {
  const [area, ...path] = key.split('.');
  let node = CATALOGS[lang]?.[area];
  for (const part of path) node = node?.[part];
  return node;
}

/**
 * Translated text. Placeholders are written {name} and filled from `values`. An entry can be a
 * plural object ({ one, other } and, for some languages, zero/few/many) chosen by values.count.
 * Missing in the current language → English; missing everywhere → the key itself (visible bug).
 */
export function t(key, values = {}, lang = current) {
  let entry = lookup(key, lang);
  if (entry === undefined && lang !== DEFAULT_LANGUAGE) entry = lookup(key, DEFAULT_LANGUAGE);
  if (entry === undefined) return key;
  if (entry && typeof entry === 'object') {
    const rule = new Intl.PluralRules(intlLocale(lang)).select(Number(values.count ?? 0));
    entry = entry[rule] ?? entry.other;
    if (typeof entry !== 'string') return key;
  }
  return entry.replace(/\{(\w+)\}/g, (m, name) => (values[name] !== undefined ? String(values[name]) : m));
}

/** True if the key exists in the catalog of `lang` (used by the tests). */
export const has = (key, lang = current) => lookup(key, lang) !== undefined;
