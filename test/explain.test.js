// Move explanations (public/js/explain.js) on real moves from the reference games, in both
// interface languages: Spanish must read exactly as before the translation, English must be
// natural English (articles, plurals), and neither may show catalog keys or placeholders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage, language } from '../public/js/i18n.js';
import { analyzeGame } from '../public/js/eval.js';
import { explainMove } from '../public/js/explain.js';
import { loadFixture, openingBook, REFERENCE_GAMES } from './helpers.js';

const book = openingBook();
// Each reference game is loaded and classified once (the explanations themselves are not cached)
const games = new Map();
function fixture(id) {
  if (!games.has(id)) {
    const f = loadFixture(id);
    games.set(id, { ...f, info: analyzeGame(f.game, f.results, book).info });
  }
  return games.get(id);
}
function explain(id, ply) {
  const { game, results, history, info } = fixture(id);
  const m = game.moves[ply];
  return explainMove({ fenBefore: history[ply].before, uci: m.uci, color: m.color, cls: info[ply].cls, before: results[ply], after: results[ply + 1] });
}
/** Runs fn with the interface in `lang`, restoring the previous language afterwards. */
function inLanguage(lang, fn) {
  const before = language();
  setLanguage(lang);
  try { return fn(); } finally { setLanguage(before); }
}
const es = fn => inLanguage('es', fn);
const en = fn => inLanguage('en', fn);

// Positions written by hand (not from the fixtures)
const STALEMATE_W = {
  fenBefore: 'k7/8/1K6/8/8/8/8/2Q5 w - - 0 1', uci: 'c1c7', color: 'w', cls: 'blunder',
  before: { score: { mate: 1, win: 'w' }, best: 'c1c8', pv: ['c1c8'] },
  after: { score: { cp: 0 }, pv: [] },
};
const STALEMATE_B = {
  fenBefore: '8/8/8/8/8/1k6/8/K1q5 b - - 0 1', uci: 'c1c2', color: 'b', cls: 'blunder',
  before: { score: { cp: -900 }, best: 'c1b1', pv: [] }, after: { score: { cp: 0 }, pv: [] },
};
// Bxh6 leaves king and bishop against king: a draw
const INSUFFICIENT = {
  fenBefore: '7k/8/7p/8/8/8/8/K1B5 w - - 0 1', uci: 'c1h6', color: 'w', cls: 'blunder',
  before: { score: { cp: 300 }, best: 'a1b2', pv: [] }, after: { score: { cp: 0 }, pv: [] },
};
// A weak move that does not end the game does not talk about a draw
const NOT_A_DRAW = {
  fenBefore: '7k/8/7p/8/8/8/8/K1B5 w - - 0 1', uci: 'a1b1', color: 'w', cls: 'inaccuracy',
  before: { score: { cp: 300 }, best: 'a1b2', pv: [] }, after: { score: { cp: 150 }, pv: [] },
};

// Typical mistake in games won against bots: stalemating the king instead of mating it
test('stalemate: explains why it is a draw and what the mate was', () => {
  es(() => {
    const e = explainMove(STALEMATE_W);
    assert.match(e.bad, /^Ahogas al rey negro: no está en jaque pero no tiene ninguna jugada legal, así que la partida termina en tablas, y tenías mate en 1\./);
    assert.match(e.bad, /revisa que el rey rival siga teniendo alguna casilla libre/);
    assert.match(e.better, /da mate en 1/);
    // With Black and an advantage without a mate in sight
    assert.match(explainMove(STALEMATE_B).bad, /^Ahogas al rey blanco: .* ibas ganando \(\+9,0\)/);
  });
  en(() => {
    const e = explainMove(STALEMATE_W);
    assert.match(e.bad, /^You stalemate Black's king: it is not in check but has no legal moves, so the game ends in a draw, and you had mate in 1\./);
    assert.match(e.bad, /check that your opponent's king still has a free square/);
    assert.match(e.better, /mates in 1/);
    assert.match(explainMove(STALEMATE_B).bad, /^You stalemate White's king: .* you were winning \(\+9\.0\)/);
  });
});

test('a move that leaves no material to mate', () => {
  es(() => {
    assert.equal(explainMove(INSUFFICIENT).bad, 'Después de esta jugada ningún bando tiene piezas para dar mate: la partida termina en tablas, y ibas ganando (+3,0).');
    assert.ok(!/tablas|Ahogas/.test(explainMove(NOT_A_DRAW).bad || ''));
  });
  en(() => {
    assert.equal(explainMove(INSUFFICIENT).bad, 'After this move neither side has enough pieces to give mate: the game ends in a draw, and you were winning (+3.0).');
    assert.ok(!/draw|stalemate/.test(explainMove(NOT_A_DRAW).bad || ''));
  });
});

test('a piece left undefended (4...Ng5)', () => {
  es(() => assert.match(explain('p6', 7).bad, /^Dejas el caballo de g5 sin defensa/));
  en(() => assert.match(explain('p6', 7).bad, /^You leave the knight on g5 undefended, and you lose a knight and a pawn: 4\.\.\.Ng5/));
});

test('a missed mate and the move that gave it (28.Rxa8)', () => {
  es(() => {
    const e = explain('p6', 54);
    assert.equal(e.bad, 'Dejas escapar un mate en 1.');
    assert.match(e.better, /^da mate en 1: 28\.R1e7#/);
  });
  en(() => {
    const e = explain('p6', 54);
    assert.equal(e.bad, 'You miss a mate in 1.');
    assert.match(e.better, /^mates in 1: 28\.R1e7#/);
  });
});

test('Great move: what it achieves (5.Bxg5)', () => {
  es(() => assert.match(explain('p6', 8).good, /^captura el caballo de g5, que estaba sin defensa, y gana un caballo/));
  en(() => assert.match(explain('p6', 8).good, /^captures the knight on g5, which was undefended, and wins a knight and a pawn/));
});

test('allowing a mate (20.d3, 21.Bxf6) and what the best move did', () => {
  es(() => {
    assert.match(explain('p1', 38).bad, /^Permite mate en 7: 20\.\.\.Bb4\+/);
    const e = explain('p1', 40);
    assert.match(e.bad, /^Permite mate en 4:/);
    assert.match(e.better, /^gana la dama: 21\.Qd2/);
  });
  en(() => {
    assert.match(explain('p1', 38).bad, /^This allows mate in 7: 20\.\.\.Bb4\+/);
    const e = explain('p1', 40);
    assert.match(e.bad, /^This allows mate in 4:/);
    assert.match(e.better, /^wins the queen: 21\.Qd2/);
  });
});

test('speeding up a mate that was already coming is explained by comparing the distances', () => {
  es(() => {
    const e = explain('p0', 79); // 40...Kh5
    assert.match(e.bad, /^Ya recibías mate, pero esta jugada lo acelera: mate en 1/);
    assert.equal(e.better, 'resiste más: el mate llega en 3 en vez de 1');
  });
  en(() => {
    const e = explain('p0', 79);
    assert.match(e.bad, /^You were already getting mated, but this move speeds it up: mate in 1/);
    assert.equal(e.better, 'holds out longer: mate in 3 instead of mate in 1');
  });
});

test('material is summed up net (trades cancel out)', () => {
  // 2...exd4 wins a pawn even though bishop and knight are traded in the line
  es(() => assert.match(explain('p5', 3).better, /queda con un peón de ventaja/));
  en(() => assert.match(explain('p5', 3).better, /comes out a pawn up/));
});

test('piece names follow gender and number in each language', () => {
  es(() => {
    assert.match(explain('p2', 20).bad, /^Pones la dama de d4 donde la puede capturar un caballo y pierdes la dama a cambio de un peón:/);
    assert.equal(explain('p3', 67).better, 'pone a salvo la torre de a8, que estaba amenazada');
    assert.match(explain('p1', 46).better, /gana dos torres/);
    assert.match(explain('p3', 18).bad, /^Permites un ataque doble del caballo en c2 contra el rey y la torre y pierdes la dama y un peón a cambio de un caballo/);
  });
  en(() => {
    assert.match(explain('p2', 20).bad, /^You put the queen on d4 where a knight can capture it, and you lose the queen for a pawn:/);
    assert.equal(explain('p3', 67).better, 'saves the rook on a8, which was threatened');
    assert.match(explain('p1', 46).better, /wins two rooks/);
    assert.match(explain('p3', 18).bad, /^You allow the knight on c2 to fork the king and the rook, and you lose the queen and a pawn for a knight/);
    assert.match(explain('p5', 114).good, /comes out a queen up/);
  });
});

test('evaluations use the number format of the language', () => {
  es(() => assert.match(explain('p0', 1).bad, /de −0,3 a −1,2\.$/));
  en(() => assert.match(explain('p0', 1).bad, /from −0\.3 to −1\.2\.$/));
});

test('normal moves get no explanation', () => {
  for (const lang of ['es', 'en']) inLanguage(lang, () => assert.deepEqual(explain('p6', 0), {})); // 1.e4 (Book)
});

test('without engine data it explains nothing and does not fail', () => {
  assert.deepEqual(explainMove({ fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', uci: 'e2e4', color: 'w', cls: 'blunder' }), {});
});

test('betterKind says what the best move achieves, the same in both languages', () => {
  // What Practice used to read from the start of the Spanish text
  const SPANISH_START = [[/^ataca a la vez/, 'fork'], [/^(captura|gana)\b/, 'material'], [/^pone a salvo/, 'save'],
    [/^evita el mate/, 'defend'], [/^da mate/, 'mate'], [/^resiste más/, 'resist']];
  const seen = new Set();
  for (const id of REFERENCE_GAMES) {
    fixture(id).game.moves.forEach((_, ply) => {
      const e = es(() => explain(id, ply));
      const n = en(() => explain(id, ply));
      if (!('bad' in e)) {
        assert.ok(!('betterKind' in e) && !('betterKind' in n), `${id} move ${ply}: betterKind only for mistakes`);
        return;
      }
      const expected = e.better ? (SPANISH_START.find(([re]) => re.test(e.better))?.[1] ?? null) : null;
      assert.equal(e.betterKind, expected, `${id} move ${ply}: "${e.better}"`);
      assert.equal(n.betterKind, e.betterKind, `${id} move ${ply}: "${n.better}"`);
      assert.equal(e.betterKind === null, !e.better, `${id} move ${ply}: kind without text or text without kind`);
      seen.add(e.betterKind);
    });
  }
  assert.deepEqual([...seen].sort(), ['defend', 'fork', 'material', 'mate', 'resist', 'save', null].sort());
});

// Every explanation of the reference games (plus the hand-written positions) in one language
const sentences = e => [e.bad, e.better, e.good].filter(Boolean);
const generated = {};
function allTexts(lang) {
  generated[lang] ??= inLanguage(lang, () => {
    const out = [];
    for (const id of REFERENCE_GAMES) {
      const { game } = fixture(id);
      game.moves.forEach((_, ply) => {
        for (const text of sentences(explain(id, ply))) out.push({ where: `${id} move ${ply}`, text });
      });
    }
    for (const e of [STALEMATE_W, STALEMATE_B, INSUFFICIENT, NOT_A_DRAW]) {
      for (const text of sentences(explainMove(e))) out.push({ where: e.fenBefore, text });
    }
    return out;
  });
  return generated[lang];
}

test('no missing catalog keys or leftover placeholders, in either language', () => {
  for (const lang of ['es', 'en']) {
    const texts = allTexts(lang);
    assert.ok(texts.length > 100, `${lang}: only ${texts.length} explanations were checked`);
    for (const { where, text } of texts) {
      assert.ok(!/explain\./.test(text), `${lang} ${where}: missing key in "${text}"`);
      assert.ok(!/\{\w+\}/.test(text), `${lang} ${where}: placeholder left in "${text}"`);
      assert.ok(!/undefined|null|NaN/.test(text), `${lang} ${where}: "${text}"`);
    }
  }
});

test('Spanish explanations use the contractions "del" and "al"', () => {
  for (const { where, text } of allTexts('es')) assert.ok(!/\bde el\b|\ba el\b/i.test(text), `${where}: ${text}`);
});

test('English explanations use "a" and "an" correctly and contain no Spanish', () => {
  // Nouns that can follow an article in these sentences, by the sound they start with
  const VOWEL_SOUND = ['advantage', 'attack', 'exchange', 'extra', 'undefended', 'open', 'immediate', 'inaccuracy', 'error'];
  const CONSONANT_SOUND = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king', 'mate', 'fork', 'draw', 'free', 'few', 'move', 'threat', 'piece'];
  for (const { where, text } of allTexts('en')) {
    for (const word of VOWEL_SOUND) assert.ok(!new RegExp(`\\ba ${word}\\b`, 'i').test(text), `${where}: "a ${word}" in "${text}"`);
    for (const word of CONSONANT_SOUND) assert.ok(!new RegExp(`\\ban ${word}\\b`, 'i').test(text), `${where}: "an ${word}" in "${text}"`);
    // Any "a" before a vowel-initial word ("a e4" cannot happen: squares follow "on")
    assert.ok(!/\ba [aeiou]\w/i.test(text), `${where}: "a" before a vowel in "${text}"`);
    assert.ok(!/[áéíóúñ¿¡]|\b(?:de|del|al|y|el|la|un|una)\b/i.test(text), `${where}: Spanish in "${text}"`);
    // Counts above one use the plural ("two pawns", never "two pawn")
    assert.ok(!/\b(?:two|three|four|five|six|seven|eight) (?:pawn|knight|bishop|rook|queen)\b/.test(text), `${where}: "${text}"`);
  }
});

test('a mate that is still there but slower is described as such', () => {
  // Black had mate in 4 and after the move still mates, in 9 more moves (10 counting this one)
  const args = {
    fenBefore: '6k1/8/8/8/3p4/6K1/8/r7 b - - 0 33', uci: 'd4d3', color: 'b', cls: 'miss',
    before: { score: { mate: 4, win: 'b' }, best: 'a1f1', pv: ['a1f1'] },
    after: { score: { mate: 9, win: 'b' }, pv: [] },
  };
  assert.equal(es(() => explainMove(args).bad), 'Sigues teniendo mate, pero uno más largo: en 10 jugadas en vez de 4.');
  assert.equal(en(() => explainMove(args).bad), 'You still have mate, but a slower one: in 10 moves instead of 4.');
});
