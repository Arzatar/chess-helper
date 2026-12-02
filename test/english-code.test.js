// The project is English (CLAUDE.md): code, identifiers, comments and test names. Spanish belongs
// only in public/locales/es. This scans the sources for leftovers: accented letters anywhere in
// the app code, and common Spanish words in comments and test names. Quoted words in comments
// ("del", `partidas`) are examples of Spanish texts, not Spanish comments, so they are ignored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SPANISH_CHARS = /[áéíóúüñÁÉÍÓÚÜÑ¿¡]/;
const SPANISH_WORDS = /\b(que|para|los|las|del|una|partida|partidas|jugada|jugadas|tablero|blancas|negras|porque|cuando|pero|cada|sin|con)\b/i;

function files(dir, exts) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p, exts));
    else if (exts.some(e => name.endsWith(e))) out.push(p);
  }
  return out;
}
const rel = p => relative(ROOT, p).replaceAll('\\', '/');

// Justified exceptions: reading data saved by Spanish-only versions
const ALLOWED = [
  { file: 'public/js/game.js', line: /^\s*'[^']+': '(checkmate|resigned|stalemate|insufficient-material|repetition|draw)',$/ },
];
const allowed = (file, line) => ALLOWED.some(a => a.file === file && a.line.test(line));

const unquote = text => text.replace(/"[^"]*"|`[^`]*`/g, '""');
const isCommentLine = line => /^\s*(\/\/|\/\*|\*)/.test(line);
/** Comment text of a line, without quoted examples; null if the line has no comment. */
function comment(line) {
  if (isCommentLine(line)) return unquote(line.trim());
  const i = line.indexOf(' // ');
  return i >= 0 ? unquote(line.slice(i)) : null;
}
/** Code part of a line (without its comment). */
const code = line => (isCommentLine(line) ? '' : line.split(' // ')[0]);
const spanishIn = text => !!text && (SPANISH_CHARS.test(text) || SPANISH_WORDS.test(text));

test('app, server, desktop and scripts have no Spanish', () => {
  const problems = [];
  const sources = [
    ...files(join(ROOT, 'public/js'), ['.js']), ...files(join(ROOT, 'server'), ['.js']),
    ...files(join(ROOT, 'electron'), ['.js', '.cjs']), ...files(join(ROOT, 'scripts'), ['.js', '.mjs', '.ps1']),
  ];
  for (const f of sources) {
    readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => { // CRLF on Windows checkouts
      if (allowed(rel(f), line)) return;
      if (SPANISH_CHARS.test(code(line)) || spanishIn(comment(line))) problems.push(`${rel(f)}:${i + 1}: ${line.trim().slice(0, 90)}`);
    });
  }
  assert.deepEqual(problems, []);
});

test('test files: comments and test names in English (expected Spanish texts are allowed)', () => {
  const problems = [];
  const testFiles = files(join(ROOT, 'test'), ['.js', '.mjs']).filter(p => !p.includes('fixtures') && !p.endsWith('english-code.test.js'));
  for (const f of testFiles) {
    readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => {
      const name = line.match(/^\s*test\((['"`])(.*?)\1/)?.[2];
      for (const text of [comment(line), name && unquote(name)]) {
        if (spanishIn(text)) problems.push(`${rel(f)}:${i + 1}: ${text.slice(0, 90)}`);
      }
    });
  }
  assert.deepEqual(problems, []);
});

test('the page has no hard-coded Spanish', () => {
  const html = readFileSync(join(ROOT, 'public/index.html'), 'utf8');
  const found = html.split(/\r?\n/).map((l, i) => [i + 1, l]).filter(([, l]) => SPANISH_CHARS.test(l) && !/>Español</.test(l));
  assert.deepEqual(found.map(([n, l]) => `index.html:${n}: ${l.trim().slice(0, 90)}`), []);
});
