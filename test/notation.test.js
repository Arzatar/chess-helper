// Move notation shown to the user (public/js/notation.js): piece letters follow the interface
// language; squares, captures, checks and castling never change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displaySan, displaySanInText } from '../public/js/notation.js';
import { setLanguage } from '../public/js/i18n.js';

test('Spanish piece letters, English unchanged', () => {
  const es = san => displaySan(san, { lang: 'es' });
  assert.equal(es('Nf3'), 'Cf3');
  assert.equal(es('Qxe6'), 'Dxe6');
  assert.equal(es('Bb5'), 'Ab5'); // the b-file is untouched
  assert.equal(es('Rxe1'), 'Txe1');
  assert.equal(es('Kg1'), 'Rg1');
  assert.equal(es('e8=Q+'), 'e8=D+');
  assert.equal(es('Nbd7'), 'Cbd7');
  for (const san of ['O-O', 'O-O-O#', 'exd5', 'e4']) assert.equal(es(san), san);
  assert.equal(displaySan('Qxe6', { lang: 'en' }), 'Qxe6');
});

test('figurines and moves inside a text', () => {
  assert.equal(displaySan('Nxf7+', { style: 'figurine' }), '♘xf7+');
  assert.equal(displaySanInText('Dejas el caballo de g5 sin defensa: 4...Ng5 5.Bxg5', { lang: 'es' }), 'Dejas el caballo de g5 sin defensa: 4...Cg5 5.Axg5');
  assert.equal(displaySanInText('28.R1e7# and 29.Qh8+', { lang: 'es' }), '28.T1e7# and 29.Dh8+');
});

test('by default the letters follow the interface language', () => {
  setLanguage('en');
  assert.equal(displaySan('Nf3'), 'Nf3');
  assert.equal(displaySanInText('The best was Bxg5'), 'The best was Bxg5');
  setLanguage('es');
  assert.equal(displaySan('Nf3'), 'Cf3');
  assert.equal(displaySanInText('La mejor era Bxg5'), 'La mejor era Axg5');
});
