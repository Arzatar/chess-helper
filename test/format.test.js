// Number and evaluation formatting (public/js/format.js): one style for every screen, in the
// interface language ("77.1 · +1.5" in English, "77,1 · +1,5" in Spanish).
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatNumber, formatEval, formatEvalFor, advantageWords, evalLevel, evalLevelText } from '../public/js/format.js';
import { openingName } from '../public/js/openings.js';
import { formatScore } from '../public/js/eval.js';
import { formatClock } from '../public/js/clock.js';

// Same checks in both languages: only the decimal separator changes
const SEP = { en: '.', es: ',' };
const each = fn => { for (const lang of ['en', 'es']) { setLanguage(lang); fn(s => s.replace(/\./g, SEP[lang]), lang); } };

test('numbers use the language\'s decimal separator and a real minus sign, never "−0.0"', () => {
  each(d => {
    assert.equal(formatNumber(77.14), d('77.1'));
    assert.equal(formatNumber(1.5, 1, { sign: true }), d('+1.5'));
    assert.equal(formatNumber(-0.3, 1, { sign: true }), d('−0.3'));
    assert.equal(formatNumber(-0.04, 1, { sign: true }), d('0.0'));
    assert.equal(formatNumber(1500, 0), '1500'); // Elo without thousands separator
    assert.equal(formatNumber(2024, 0), '2024');
    assert.equal(formatNumber(NaN), '–');
  });
  setLanguage('en');
  assert.equal(formatNumber(77.14), '77.1');
  setLanguage('es');
  assert.equal(formatNumber(77.14), '77,1');
});

test('evaluations from White\'s side, mates as "M3"', () => {
  each(d => {
    assert.equal(formatEval({ cp: 154 }), d('+1.5'));
    assert.equal(formatEval({ cp: -30 }), d('−0.3'));
    assert.equal(formatEval({ cp: -1026 }, 2), d('−10.26'));
    assert.equal(formatEval({ mate: 3, win: 'w' }), 'M3');
    assert.equal(formatEval({ mate: -2, win: 'b' }), '−M2');
    assert.equal(formatEval({ mate: 0, win: 'b' }), '0-1');
    assert.equal(formatEval(null), '…');
    assert.equal(formatScore({ cp: 22 }), d('+0.22')); // eval.js keeps its API
  });
});

test('clocks show tenths below 10 seconds', () => {
  each(d => {
    assert.equal(formatClock(8.5), d('0:08.5'));
    assert.equal(formatClock(245), '4:05');
  });
});

test('evaluations and words from the player\'s side', () => {
  each(d => {
    assert.equal(formatEvalFor({ cp: -300 }, 'b'), d('+3.0'));
    assert.equal(formatEvalFor({ mate: 2, win: 'b' }, 'w'), '−M2');
  });
  setLanguage('en');
  assert.equal(formatEvalFor({ mate: 0, win: 'w' }, 'w'), 'won');
  assert.equal(advantageWords({ cp: 20 }, 'w'), 'equal position');
  assert.equal(advantageWords({ cp: -150 }, 'b'), 'you are slightly better');
  assert.equal(advantageWords({ cp: 300 }, 'b'), 'your opponent has a clear advantage');
  assert.equal(advantageWords({ cp: -900 }, 'b'), 'you are winning');
  assert.equal(advantageWords({ mate: 1, win: 'w' }, 'b'), 'your opponent has mate');
  setLanguage('es');
  assert.equal(formatEvalFor({ mate: 0, win: 'w' }, 'w'), 'ganada');
  assert.equal(advantageWords({ cp: 20 }, 'w'), 'igualdad');
  assert.equal(advantageWords({ cp: -150 }, 'b'), 'estás algo mejor');
  assert.equal(advantageWords({ cp: 300 }, 'b'), 'el rival tiene ventaja clara');
  assert.equal(advantageWords({ cp: -900 }, 'b'), 'vas ganando');
  assert.equal(advantageWords({ mate: 1, win: 'w' }, 'b'), 'el rival tiene mate');
});

test('evaluation levels from the player\'s side (design.md §7.6)', () => {
  assert.equal(evalLevel({ cp: 30 }, 'w'), 'equal');
  assert.equal(evalLevel({ cp: 100 }, 'w'), 'slightlyBetter');
  assert.equal(evalLevel({ cp: 100 }, 'b'), 'slightlyWorse');
  assert.equal(evalLevel({ cp: -200 }, 'b'), 'clearlyBetter');
  assert.equal(evalLevel({ cp: -1000 }, 'w'), 'losing');
  assert.equal(evalLevel({ mate: 3, win: 'b' }, 'b'), 'mateFor');
  assert.equal(evalLevel({ mate: -3, win: 'b' }, 'w'), 'mateAgainst');
  setLanguage('es');
  assert.equal(evalLevelText({ cp: -1000 }, 'w'), 'perdiendo');
  setLanguage('en');
  assert.equal(evalLevelText({ cp: 200 }, 'w'), 'clearly better');
});

test('opening names: no ECO code, translated in Spanish where known', () => {
  setLanguage('en');
  assert.equal(openingName('B90 Sicilian Defense: Najdorf Variation'), 'Sicilian Defense: Najdorf Variation');
  setLanguage('es');
  assert.equal(openingName('B90 Sicilian Defense: Najdorf Variation'), 'Defensa siciliana: variante Najdorf');
  assert.equal(openingName('C65 Ruy Lopez: Berlin Defense'), 'Apertura española: defensa berlinesa');
  assert.equal(openingName('A00 Kádas Opening'), 'Apertura Kádas');
  assert.equal(openingName('A00 Global Opening'), 'Apertura Global');
  assert.equal(openingName(''), '');
  setLanguage('en');
});
