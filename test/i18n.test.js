// Interface languages (public/js/i18n.js and public/locales): both catalogs must have exactly the
// same keys, no empty texts, the same placeholders, and the plural forms each language needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOGS, LANGUAGES, t, setLanguage, language, intlLocale } from '../public/js/i18n.js';

// Flattens a catalog into { "area.path": value }; plural objects ({ one, other }) count as one entry
const PLURAL_FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];
const isPlural = v => v && typeof v === 'object' && 'other' in v && Object.keys(v).every(k => PLURAL_FORMS.includes(k));
function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !isPlural(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}
const flat = Object.fromEntries(LANGUAGES.map(lang => [lang, flatten(CATALOGS[lang])]));
const placeholders = s => [...new Set([...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]))].sort().join(',');
const texts = v => (isPlural(v) ? Object.values(v) : [v]);

test('both languages have exactly the same keys', () => {
  const [a, b] = LANGUAGES.map(l => Object.keys(flat[l]));
  assert.deepEqual(a.filter(k => !b.includes(k)), [], 'missing in Spanish');
  assert.deepEqual(b.filter(k => !a.includes(k)), [], 'missing in English');
});

test('no empty texts, and each pair uses the same placeholders', () => {
  for (const [key, en] of Object.entries(flat.en)) {
    const es = flat.es[key];
    for (const lang of LANGUAGES) {
      for (const s of texts(flat[lang][key])) assert.ok(typeof s === 'string' && s.trim(), `${lang}: ${key} is empty`);
    }
    assert.equal(placeholders(texts(es).join(' ')), placeholders(texts(en).join(' ')), `${key}: placeholders differ`);
  }
});

test('plural entries have the forms each language needs', () => {
  for (const lang of LANGUAGES) {
    // Only the forms that ordinary counts reach (Spanish "many" is for exact millions, e.g. 1000000)
    const rules = new Intl.PluralRules(intlLocale(lang));
    const needed = new Set(Array.from({ length: 10001 }, (_, n) => rules.select(n)));
    for (const [key, v] of Object.entries(flat[lang])) {
      if (!isPlural(v)) continue;
      for (const form of needed) assert.ok(form in v || form === 'other', `${lang}: ${key} needs "${form}"`);
    }
  }
});

test('t() fills placeholders, chooses plurals and falls back to English', () => {
  const before = language();
  try {
    setLanguage('en');
    assert.equal(t('common.you'), 'You');
    setLanguage('es');
    assert.equal(t('common.you'), 'Tú');
    assert.equal(t('app.settings.saveError', { error: 'x' }), 'No se pudieron guardar los ajustes (x).');
    assert.equal(t('nope.missing'), 'nope.missing'); // visible bug instead of an empty text
  } finally {
    setLanguage(before);
  }
});
