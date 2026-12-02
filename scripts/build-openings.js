// Builds public/data/openings.json from Lichess's openings database
// (https://github.com/lichess-org/chess-openings, public domain / CC0).
// It only needs to run to update the database: the generated file ships with the app.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/';

// Position key: board, side to move, castling and en passant (without the move counters)
const key = fen => fen.split(' ').slice(0, 4).join(' ');

const names = [];
const book = {}; // key -> name index, or -1 for an intermediate position without a name of its own
for (const file of ['a', 'b', 'c', 'd', 'e']) {
  const res = await fetch(BASE + file + '.tsv');
  if (!res.ok) throw new Error(`${file}.tsv: ${res.status}`);
  const rows = (await res.text()).trim().split('\n').slice(1);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    const c = new Chess();
    for (const san of pgn.replace(/\d+\.\s*/g, ' ').trim().split(/\s+/)) {
      c.move(san);
      const k = key(c.fen());
      if (!(k in book)) book[k] = -1;
    }
    names.push(`${eco} ${name}`);
    book[key(c.fen())] = names.length - 1;
  }
}

mkdirSync(join(root, 'public', 'data'), { recursive: true });
const out = join(root, 'public', 'data', 'openings.json');
writeFileSync(out, JSON.stringify({ source: 'lichess-org/chess-openings (CC0)', names, book }));
console.log(`${names.length} openings, ${Object.keys(book).length} positions → ${out}`);
