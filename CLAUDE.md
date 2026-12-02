# Chess Helper

Desktop app (Electron + Stockfish) to analyze chess games, play against bots and practice your own mistakes. See README.md for usage, development and how to publish a release.

## Language

The project is English: code, identifiers, file and folder names, comments, docs, tests and commit messages. The UI is English by default with Spanish in Settings; every visible text lives in the catalogs public/locales/{en,es}/*.json and is read with t() from public/js/i18n.js (test/english-code.test.js fails on Spanish left in the code; test/i18n.test.js checks both catalogs match). Numbers go through public/js/format.js and moves shown to the user through public/js/notation.js.

## Design

This app follows the general design standard **guia-diseno-apps** (private repository https://github.com/Arzatar/guia-diseno-apps, cloned on the Desktop next to this folder):

- Rules, values and patterns: ../guia-diseno-apps/GUIA.md (short list of rules in ../guia-diseno-apps/README.md)
- Review before publishing a UI change: ../guia-diseno-apps/LISTA-DE-VERIFICACION.md
- Base CSS values: ../guia-diseno-apps/tokens.css

General rules are fixed in that guide, not here. What is specific to this app (colors, chess terms, screens, board conventions) is in docs/design.md, the phased redesign is in docs/redesign-plan.md, and the reasons behind technical choices (e.g. why the engine uses only the CPU) are in docs/decisions.md.

The people using the app are not programmers: everything must be visible and understandable without explanations (no hidden modes, no prompt() in Electron).

## Tests

- `npm test`: unit tests (Node test runner), also run on GitHub before every release.
- `npm run e2e`: end-to-end tests in headless Chrome against a real server with temporary data seeded from test/fixtures (needs Chrome and engine/stockfish.exe; not run on GitHub). `npm run e2e -- practice` runs only matching files.
