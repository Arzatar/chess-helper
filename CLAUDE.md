# Chess Helper

Desktop app (Electron + Stockfish) to analyze chess games, play against bots and practice your own mistakes. See README.md for usage, development and how to publish a release.

## Language

The project is English: code, identifiers, file and folder names, comments, docs, tests and commit messages. The UI is English by default with a Spanish option (being migrated: see docs/redesign-plan.md, Phase 1 — until then the UI and much of the code are still Spanish).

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
