// Number and evaluation formatting (public/js/format.js): one style for every screen.
import { setLanguage } from '../public/js/i18n.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatNumber, formatEval, formatEvalFor, advantageWords } from '../public/js/format.js';
import { formatScore } from '../public/js/eval.js';

// These checks use the Spanish texts (until the tests cover both languages)
setLanguage('es');

test('numbers use comma decimals and a real minus sign, never "−0,0"', () => {
  assert.equal(formatNumber(77.14), '77,1');
  assert.equal(formatNumber(1.5, 1, { sign: true }), '+1,5');
  assert.equal(formatNumber(-0.3, 1, { sign: true }), '−0,3');
  assert.equal(formatNumber(-0.04, 1, { sign: true }), '0,0');
  assert.equal(formatNumber(1350, 0), '1350'); // Elo without thousands separator
  assert.equal(formatNumber(NaN), '–');
});

test('evaluations from White\'s side, mates as "M3"', () => {
  assert.equal(formatEval({ cp: 154 }), '+1,5');
  assert.equal(formatEval({ cp: -1026 }, 2), '−10,26');
  assert.equal(formatEval({ mate: 3, win: 'w' }), 'M3');
  assert.equal(formatEval({ mate: -2, win: 'b' }), '−M2');
  assert.equal(formatEval({ mate: 0, win: 'b' }), '0-1');
  assert.equal(formatEval(null), '…');
  assert.equal(formatScore({ cp: 22 }), '+0,22'); // eval.js keeps its API
});

test('evaluations and words from the player\'s side', () => {
  assert.equal(formatEvalFor({ cp: -300 }, 'b'), '+3,0');
  assert.equal(formatEvalFor({ mate: 2, win: 'b' }, 'w'), '−M2');
  assert.equal(advantageWords({ cp: 20 }, 'w'), 'igualdad');
  assert.equal(advantageWords({ cp: -150 }, 'b'), 'estás algo mejor');
  assert.equal(advantageWords({ cp: 300 }, 'b'), 'el rival tiene ventaja clara');
  assert.equal(advantageWords({ cp: -900 }, 'b'), 'vas ganando');
  assert.equal(advantageWords({ mate: 1, win: 'w' }, 'b'), 'el rival tiene mate');
});
