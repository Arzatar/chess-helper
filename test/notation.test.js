// Move notation shown to the user (public/js/notation.js): piece letters follow the interface
// language; squares, captures, checks and castling never change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displaySan, displaySanInText, sanHtml, sanTextHtml, setNotation, notation } from '../public/js/notation.js';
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

test('figurines: the right piece for each move, with the letter kept for copying', () => {
  const fig = (san, lang = 'en') => sanHtml(san, { lang, notation: 'figurines' });
  assert.equal(fig('Nf3'), '<span class="fig" data-piece="n">N</span>f3');
  assert.equal(fig('Nf3', 'es'), '<span class="fig" data-piece="n">C</span>f3');
  assert.equal(fig('Qxe6+'), '<span class="fig" data-piece="q">Q</span>xe6+');
  assert.equal(fig('Kg1', 'es'), '<span class="fig" data-piece="k">R</span>g1');
  assert.equal(fig('Rxa8', 'es'), '<span class="fig" data-piece="r">T</span>xa8');
  assert.equal(fig('Bb5', 'es'), '<span class="fig" data-piece="b">A</span>b5'); // the b-file stays
  assert.equal(fig('e8=Q#'), 'e8=<span class="fig" data-piece="q">Q</span>#');
  for (const san of ['e4', 'exd5', 'O-O', 'O-O-O+']) assert.equal(fig(san), san);
  assert.equal(sanHtml('Nf3', { lang: 'es', notation: 'letters' }), 'Cf3');
});

test('the chosen notation applies to moves inside texts, which stay escaped', () => {
  setNotation('figurines');
  assert.equal(notation(), 'figurines');
  assert.equal(sanTextHtml('Not <b> 4...Ng5 5.Bxg5', { lang: 'en' }),
    'Not &lt;b&gt; 4...<span class="fig" data-piece="n">N</span>g5 5.<span class="fig" data-piece="b">B</span>xg5');
  setNotation('letters');
  assert.equal(sanTextHtml('4...Ng5 & 5.Bxg5', { lang: 'es' }), '4...Cg5 &amp; 5.Axg5');
  setNotation('nonsense');
  assert.equal(notation(), 'letters');
});
