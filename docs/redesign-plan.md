# Redesign plan

How to bring Chess Helper (version 1.8.2) in line with the shared guide (`../guia-diseno-apps`) and [design.md](design.md), in phases. Each phase is a version that is released on its own, can be used without waiting for the next one, and does not break what already works.

References use the same notation as `design.md`: *[A7.1]* is item 1 of section 7 of the audit, *[P3]* is problem 3 in its priority table, and *[chesscom §N]*, *[lichess §N]* and *[conv §N]* are the research notes. The shared guide is written in Spanish, so its section titles are quoted in Spanish with an English gloss.

**Sizes:** S = 1–2 work sessions · M = 3–5 sessions · L = 6–10 sessions.

## Summary

| Phase | Goal | Size | Suggested version | Status |
|---|---|---|---|---|
| 0 | Fix the audit's defects and accessibility failures | S–M | 1.8.3 | **Done** |
| 1 | English codebase and i18n: code in English, interface in English or Spanish | L | 1.9.0 | **Done** |
| 2 | Tokens and visual base: same look, no loose values, light theme prepared | L | 1.10.0 | **Done** (in review) |
| 3 | Layout, navigation and Settings: full Settings page, blue board, themes, narrow window, keyboard, undo | L | 1.11.0 | **Done** (in review) |
| 4 | Guided review of both players' key moments | M–L | 1.12.0 | **Done** (in review) |
| 5 | Practice: spaced repetition and "Convert advantages" | M | 1.13.0 | **Done** |
| 6 | First run and empty states | S–M | 1.14.0 | **Done** |
| 7 | Polish: sounds, figurine notation, high contrast, board accessibility | M–L | 1.15.0 or later | **Done** (in review) |

The order has a reason. First, what is broken gets fixed (Phase 0). Then the code moves to English and every text goes into a catalog (Phase 1): every later phase writes new texts, and writing them once in two catalogs is far cheaper than translating them afterwards. Then come the tokens, so everything new is built on them. New features come last. Phase 6 is cheap and can move earlier if testing with people shows someone gets lost at the start.

## What does not change in any phase

This is the "evolve, don't revolutionize" rule (Guide, rule 8; GUIA.md › *Los errores de rediseño que provocan rechazo* — "redesign mistakes that cause rejection"):

- The board on the left and the panel on the right. The three tabs in the same place: Game · Play · Practice. Only the middle tab's name changes ("Nueva partida" becomes "Play" / "Jugar"), in Phase 1.
- The history as a panel on the left, with its button and the H key.
- Navigation with ← → ↑ ↓, the mouse wheel and F.
- The green accent and the warm dark background as the default look. The board becomes blue by default (owner's decision), with today's brown one click away in Settings (Phase 3).
- The names, colors and icons of the 10 categories.
- **Classification and accuracy.** They are calibrated against chess.com, and the tests with `test/fixtures` must keep giving the same values. No design phase touches `eval.js` except to move colors out of it, and the Phase 1 renames must not change a single number.
- What the audit asks to keep: plain-language explanations, the two-level hint, the multi-game analysis bar that does not block, the "engine off while you play" notice, and the green update arrow.
- No target gets smaller.
- **Saved games and practice progress keep working** across every update (see Phase 1).

## How each phase is tested

1. **Unit tests** with `npm test` (Node's test runner, `test/*.test.js`), which also run on GitHub before each release. Each phase adds its own, listed below.
2. **End-to-end tests** with `npm run e2e` (puppeteer-core and the installed Chrome, scripts in `test/e2e/`), against `npm run web` and a temporary data folder. They run at 1600×1000, 1280×800, 960×1000 (half screen) and 900×700 (the window minimum). Any `prompt`, `confirm` or `alert` dialog counts as a failure. They do not run on GitHub because they need Chrome. **From Phase 1 on, the whole end-to-end suite runs twice: once in English and once in Spanish.**
3. **By hand, in the installed app (Electron):** what the browser cannot reproduce, such as the title bar, Snap Layouts and native dialogs. That is how it was discovered that `prompt()` does not exist in Electron.
4. **The guide's checklist** on the screens that were touched.
5. **Testing with people** at the end of Phases 3 and 5 (Guide, rule 10): 3 to 5 people, including the app's second user, with written tasks and without helping them, and with at least one person using each language. For example: "Import your last game and find out which was your worst move" or "Solve three exercises". The three most serious problems are fixed before moving on.

---

## Phase 0 · Quick fixes — done

**Status:** implemented. New code from this phase is already written in English: the shared formatting module `public/js/format.js` with its test `test/format.test.js`, and the end-to-end tests in `test/e2e/` (run with `npm run e2e`). The rest of the code it touched is still in Spanish and is migrated in Phase 1.

**Goal:** fix the real defects and the accessibility failures that need no redesign. No area moves.

**Tasks**

1. **Main button contrast.** Text on the green becomes `--on-accent` (`#10140c`, 7.29:1). This affects the main button, active chips, the editor's active tool and the step numbers. The disabled main button looks neutral [P1, A2.4-1, A5.4, A14.3].
2. **Collapsed chart.** `flex-shrink: 0` on the panel cards and a minimum height of 100 px for the chart [P4, A2.6-1].
3. **History and keyboard.** When closed it is `inert`. Esc closes it even with focus in the search box, and on close focus returns to the "History" button. H no longer types an "h" in the search box [P2, A7.1–A7.3].
4. **Rows that open with the keyboard.** History rows and Import results become `<button>` elements [P5, A7.5].
5. **Own visible focus:** a 2 px outline in the accent across the whole app [A12, A14.4].
6. **Accessible names.** `aria-label` on every icon button (⏮ ◀ ▶ ⏭ ⇅ ✕ ✎ 🗑 ?), a label on the six `<select>` elements, and a name and visible border (`--control-border`) on the engine switch [A14.4, A2.3-2, A8.3].
7. **Errors out of the toasts.** The PGN is validated before the dialog closes and the error appears below the text area. Errors when saving, reading a file or from the engine go to a banner that is closed by hand (a minimal version of the component). Toasts are announced with `aria-live`, pause under the pointer and move to the top-right corner so they do not cover the board navigation [P3, A8.1, A9.1–A9.3].
8. **"You / You" in imported games.** The card is replaced by a read-only line: "Imported from chess.com · name (White) vs name" [P7, A2.2-1].
9. **Microcopy and numbers:**
   - "de el" becomes "del" and "a el" becomes "al" [A2.5-1];
   - a single formatting function (`format.js`) with a decimal comma and the − sign for accuracy, evaluations, lines and the clock [A2.1-5, P15]; Phase 1 makes it follow the interface language;
   - mate is written "M3" [A2.1-3];
   - in Practice, the evaluation is given from the user's side and in words [A6.1], and the task is not recalculated while a wrong answer is shown [A6.2];
   - the editor counter appears only near the limit [A5.1];
   - coordinates are lowercase [A2.1-4].
10. **Minimum sizes.** Nothing below 12 px (evaluation bar label and time per move) [A2.1-3, A2.7-1]. `button.small` at least 28 px tall and engine-line moves at least 24 px [A13].
11. **Summary counts** in `--text`; color stays only in the icon [A2.8-1].
12. **Reduce motion:** the block from `tokens.css` is added [A14.1].
13. **End-to-end tests in the repository.** The puppeteer scripts from earlier phases lived outside the project. They move to `test/e2e/` with an `npm run e2e` command, which does not run on GitHub because it needs Chrome.

**What stays the same:** the whole look, except the green button's text, which goes from white to dark.

**How it is tested**

- *Unit:*
  - new `format.test.js` (decimals, − sign, mate, clock, Elo without separator);
  - in `explicaciones.test.js` (renamed in Phase 1), no explanation generated from the `test/fixtures` games contains "de el" or "a el";
  - in `practica.test.js` (renamed in Phase 1), messages are given from the user's side;
  - a contrast test (`contrast.test.js`) that reads the variables in `app.css` and requires 4.5:1 for text and 3:1 for controls for each pair in `design.md` §3.2. If it did not ship with Phase 0, it is added in Phase 2 together with the light theme.
- *End-to-end:*
  - the chart is taller than 0 px at 1600×1000 and 1280×800;
  - 30 presses of Tab never enter the closed history;
  - H opens the history without typing and Esc closes it;
  - a saved game is opened with the keyboard only;
  - an invalid PGN leaves the dialog open with the error visible;
  - an `aria-live` region exists.

---

## Phase 1 · English codebase and i18n

**Status:** implemented in 1.9.0. Notes on what differs from the plan below:
- Catalogs are split by area (`public/locales/{en,es}/{common,app,chess,practice,explain,server}.json`) so several parts could be translated in parallel; keys are "<area>.<path>".
- Opening names stay as in the Lichess database (English) in both languages for now.
- First start of 1.9.0: people with saved games keep Spanish; fresh installs start in English (`settings.json` in the data folder).
- `explainMove` also returns `betterKind` (a language-independent code), which Practice uses to classify exercises.
- Verified on a copy of real 1.8.x data: folders renamed, all games open, practice progress kept, Spanish kept.

**Goal:** the whole project is in English, and the interface can be shown in English (default) or Spanish. For the user the visible change is the language; nothing moves and nothing is lost.

### What "English codebase" means

| Area | Rule |
|---|---|
| Code | Identifiers, file and folder names, and comments in English |
| Tests | Test files, test names and messages in English |
| Documents | README, CLAUDE.md and `docs/` in English (the docs already are) |
| Commits and releases | Commit messages and release notes in English from this phase on |
| Interface | No text written in the code: every text lives in the catalogs `en` and `es` |
| User data | Saved games and files keep working (see "Saved data") |

### File renames

`public/js/explain.js`, `app.js`, `engine.js`, `eval.js`, `icons.js` and the new `format.js` keep their names. The rest:

| Current name | New name |
|---|---|
| `public/js/partida.js` | `public/js/game.js` |
| `public/js/posicion.js` | `public/js/position.js` |
| `public/js/reloj.js` | `public/js/clock.js` |
| `public/js/importar.js` | `public/js/import.js` |
| `public/js/practica.js` | `public/js/practice.js` |
| `server/historial.js` | `server/history.js` |
| `scripts/sin-regulacion.ps1` | `scripts/no-throttling.ps1` (also update the two entries in `package.json` › build) |
| `test/partida.test.js` | `test/game.test.js` |
| `test/posicion.test.js` | `test/position.test.js` |
| `test/reloj.test.js` | `test/clock.test.js` |
| `test/importar.test.js` | `test/import.test.js` |
| `test/practica.test.js` | `test/practice.test.js` |
| `test/historial.test.js` | `test/history.test.js` |
| `test/motor.test.js` | `test/engine.test.js` |
| `test/explicaciones.test.js` | `test/explain.test.js` |
| `test/revision.test.js` (tests `eval.js`: categories, accuracy, opening book) | `test/eval.test.js` |
| `test/actualizar-esperados.mjs` | `test/update-expected.mjs` |
| `test/fixtures/esperados.json` | `test/fixtures/expected.json` |
| `test/fixtures/pN-analisis.json` | `test/fixtures/pN-analysis.json` (the `pN.pgn` files keep their names) |
| `docs/diseno.md`, `docs/plan-rediseno.md` | `docs/design.md`, `docs/redesign-plan.md` (already done) |

New files added in this phase: `public/js/i18n.js`, `public/js/notation.js`, `public/locales/en.json`, `public/locales/es.json`, and the tests listed below. Later phases also use English names (for example the guided review is `public/js/review.js` with `test/review.test.js`).

Renames are done with `git mv` so the history of each file is kept, and in a separate commit from content changes, so each step is easy to review.

### Saved data

The data on disk belongs to the user and must keep working. What exists today:

| What | Where | Plan |
|---|---|---|
| Games folder | `%APPDATA%\Chess Helper\partidas\` (one JSON file per game) | On first start of 1.9.0, rename the folder to `games\` (a single, instant rename on the same disk). If `games\` already exists or the rename fails, keep using `partidas\` and log it. The code keeps reading `partidas\` as a fallback for several versions. |
| Practice progress | `%APPDATA%\Chess Helper\practica.json` | Same approach: rename to `practice.json`, with the old name as fallback. |
| Fields inside a game file | Already English (`id`, `moves`, `sides`, `headers`, `analysis`, `result`…) | No change. |
| Result reason | Stored today as Spanish text ("Jaque mate", "Te rendiste"…) | New games store a code (`checkmate`, `resigned`, `stalemate`, `timeout`, `repetition`, `fifty-moves`, `insufficient-material`, `agreement`) that each language translates. When reading an old file, known Spanish texts are mapped to their code; an unknown text is shown as it is. The game's `version` goes from 1 to 2 when saved; version 1 files are still read. |
| Exercise kinds | Already English codes (`mate`, `material`, `fork`, `save`, `defend`) | No change; their hint texts move to the catalogs. |
| Browser storage keys | `user-chesscom`, `user-lichess`, `maxCpu` | Already English; kept. |
| Internal API routes | `/api/partidas`, `/api/practica` | Renamed to `/api/games` and `/api/practice`. The app and its server always ship together, so no compatibility is needed. |
| App data folder | `%APPDATA%\Chess Helper\` | Unchanged. |
| Opening names stored in game summaries | Already English (from Lichess's database) | Unchanged; the Spanish UI translates them when showing them (`design.md` §7.1). |

Before release, the migration is tried on a **copy** of real data from 1.8.x.

### The i18n layer

1. **Catalogs:** `public/locales/en.json` and `es.json`, with keys grouped by screen (`review.retry`, `history.empty.title`…). English is the source. The Spanish catalog starts from today's Spanish texts, so Spanish users read the same words as before.
2. **`i18n.js`:** `t(key, values)` with placeholders (`{n}`, `{piece}`), plural forms via `Intl.PluralRules`, the current language, and an English fallback for a missing key (which the tests forbid anyway).
3. **Static HTML:** texts and accessible names in `index.html` are marked with `data-i18n` attributes and filled at start and on each language change. `<html lang>` follows the language.
4. **Numbers and dates:** `format.js` (from Phase 0) takes the language and uses `Intl.NumberFormat` and `Intl.DateTimeFormat` (`design.md` §7.5): "77.1 · +1.5" in English, "77,1 · +1,5" in Spanish.
5. **Notation:** `notation.js` turns standard moves into what is shown: English letters (Ng5) or Spanish letters (Cg5) by language. Only the piece letter changes, never the square. PGN and FEN stay in standard English. (Figurines come in Phase 7.)
6. **Explanations:** `explain.js` keeps building sentences from verified facts, but through templates per language with small grammar helpers: Spanish articles, gender and "del/al"; English "a/an".
7. **Server and Electron messages:** the server returns error codes (`user-not-found`) instead of Spanish sentences, and the page translates them. Native dialogs and title-bar tooltips use the same catalogs. Logs stay in English for diagnosis.
8. **Language switch:** a first version of the Settings page (opened with a "Settings" button in the title bar and Ctrl+,) with **General › Language: English · Español**. It applies instantly and is remembered. Phase 3 completes the page.
9. **Default language:** English. People who already had saved games keep Spanish after the update (decision 12).
10. **Tab rename:** the middle tab becomes "Play" (Spanish: "Jugar"), in the same place.
11. **Translate README and CLAUDE.md.** CLAUDE.md points to `docs/design.md` and states the rule: code, comments, docs, tests and commits in English; interface texts only in the catalogs.
12. Also in English: `package.json` description, the installer and the release notes.

**Suggested order inside the phase** (tests pass after each step): first the catalogs and `i18n.js` with Spanish only (nothing changes on screen); then the renames and English comments; then the English catalog, the switch and English as default.

**What stays the same:** every screen, position and behavior; the Spanish wording; the classification and accuracy numbers.

**How it is tested**

- *Unit:*
  - new `i18n.test.js`: both catalogs have exactly the same keys, no empty texts, the same placeholders in each pair, and the plural forms each language needs;
  - `format.test.js` covers every case in both languages (77.1 / 77,1; +1.5 / +1,5; −0.3 / −0,3; M3; 0:08.5 / 0:08,5; 75% / 75 %; 12,500 / 12.500; Elo 1500 without separator in both; May 12, 2025 / 12 may 2025);
  - new `notation.test.js`: Nf3 → Cf3, Qxe6 → Dxe6, Bb5 → Ab5 (the b-file is untouched), Rxe1 → Txe1, Kg1 → Rg1, e8=Q+ → e8=D+, O-O-O and exd5 unchanged;
  - `explain.test.js` generates the explanations for the fixture games in both languages: no missing keys or leftover `{placeholders}`, no "de el"/"a el" in Spanish, correct "a/an" in English;
  - `eval.test.js` (the former `revision.test.js`) passes with `expected.json` unchanged: proof that the renames changed no numbers;
  - new `saved-data.test.js`: a 1.8.x game file and practice file (copied into the fixtures with names replaced) load correctly; the `partidas` → `games` and `practica.json` → `practice.json` migration works in a temporary folder, including the fallback when the rename fails; old Spanish result reasons become codes;
  - new `english-code.test.js`: scans `public/js`, `server`, `electron`, `scripts` and `test` and fails on Spanish leftovers (accented letters, ¿ ¡ ñ) outside `es.json` and a short list of justified exceptions (the migration's mapping of old Spanish texts).
- *End-to-end:*
  - the whole suite in English and again in Spanish;
  - switching the language in Settings changes visible texts, accessible names, `lang`, move letters and number formats without reloading, and the choice survives a restart;
  - at 960×1000 and 900×700, in both languages, no button, tab or label overflows or is cut off;
  - after starting with a copy of 1.8.x data, every old game opens and practice progress is intact.
- *By hand (Electron):* title-bar tooltips, update arrow label, native file dialogs and an error banner coming from the server (user not found), in both languages.

---

## Phase 2 · Tokens and visual base

**Status:** implemented (to be released as 1.10.0 after the owner's review). Notes on what differs from the plan below:
- **No "Update" label** next to the green arrow (owner's decision, Decided #10): only the bare green arrow, shown only when an update is ready. Its appear animation is now 300 ms.
- Interface icons are Lucide 1.86.0, copied into `public/js/ui-icons.js` with its license notice (nothing is downloaded at runtime). Buttons use `data-icon` / `data-icon-end` (a CSS mask, so the icon survives text changes); the king next to each player and the bot avatars are inline SVG. Bot avatars: egg, turtle, cat, bird, dog, feather, flame, crown, bot; the custom bot uses sliders. Emojis were removed from the select options (they cannot hold icons).
- The Windows app icon (`assets/icon.png`, made by `npm run icon`) keeps the filled ♞ glyph: Lucide icons are outlines, which read poorly at taskbar size. The in-app logo and the favicon are the Lucide knight.
- Category colors live only in `app.css` (`--cls-*`); `eval.js` no longer has colors, and the icons and the chart use `var(--cls-*)` directly, so there is nothing to read back from JS.
- A few roles beyond `design.md` §3.2 were needed to keep the look (row dividers, notice backgrounds, the White/Black boxes, chart, shadows, scrims); they are listed in `design.md` §3.4 and defined for both themes.
- Secondary buttons keep the `--line` border they had (`design.md` §6 asks for `--control-border`): with it every button gains a visible light outline, which is a restyle, not a tidy-up. Fields and selects do use `--control-border`. Revisit in Phase 3 with the Settings work.
- The practice hint is now an *info* notice (gray border and an info icon); before it had an amber border, which now means *warning*.
- Light theme: defined and checked with screenshots and `contrast.test.js`, but not offered in Settings until Phase 3. The evaluation bar gets a thin outline there so it does not vanish against the light background.

**Goal:** `app.css` uses only variables from the guide and from `design.md`, with a result that **looks nearly identical**. It is a tidying phase, not a style phase. Both theme color sets are defined here, though the light theme is only offered in Phase 3.

**Tasks**

1. Copy `tokens.css` to `public/css/tokens.css`, load it before `app.css`, and add the color roles from `design.md` §3.2 (dark) and §3.3 (light), including the new `--accent-text` and `--cls-ring` roles.
2. Replace the 92 loose hex colors and 17 loose `rgba()` values [P8, A14.1]. Category colors become `--cls-*` in CSS with a single source of truth for the JS. The SVG chart uses variables [A2.6].
3. Radius 4 / 8 / 12 (the dialog goes from 12 to 8 px), spacing in multiples of 4, type scale 12/14/18/20/28 with weights 400 and 600 (no 700 or 800) and the "Segoe UI Variable Text" font [A14.1, A2.8-2].
4. Durations and curves from the guide. The update arrow animation drops to 300 ms or less, and the board animates at 200 ms [A14.1].
5. **Icons:** a single SVG family (Lucide) instead of Unicode characters and emojis. This includes the bot avatars, the circle next to the player's name (becomes a king icon), the logo and the favicon [P9, A14.6, A4.3, A2.1-1, A1.5, A6.6].
6. **Category icons:** a thin dark outline on the white symbol, and the `--cls-ring` ring for the light theme (`design.md` §3.5; a new finding, not in the audit).
7. 48 px title bar ~~and the "Update" label next to the green arrow~~ (dropped: Decided #10) [A1.4, A1.7].
8. Unify the button variants (main, secondary, tertiary, icon) and create the inline notice component with its 4 types [A14.7]. "Show line" and "Stop" become secondary buttons [A2.5-3, A10.2]. Fields and selects get `--control-border` [A14.3].

**What stays the same:** the position of everything, the recognizable colors, the category icons and the target sizes.

**How it is tested**

- *Unit:* new `styles.test.js`, which walks `app.css` and fails on any color, radius, duration or font size outside the theme blocks (with a short list of justified exceptions, such as chessground's own colors). `contrast.test.js` covers every role in **both themes** and the category icons against `--panel` (3:1 or more, with the ring in light).
- *End-to-end:*
  - in the three views, no computed text is smaller than 12 px and no weight other than 400 or 600;
  - every button has an accessible name;
  - every target is at least 24×24;
  - before/after screenshots at the 4 widths, compared by eye: the change should not be noticeable except for the icons;
  - screenshots with the light theme forced, at the 4 widths, to check nothing is unreadable before it is offered.

---

## Phase 3 · Layout, navigation and Settings

**Status:** implemented (to be released as 1.11.0 after the owner's review). Notes on what differs from the plan below:
- **Settings** is the Phase 1 dialog grown into a page-size dialog (categories on the left, a search box on top that ignores accents and capitals, instant changes). Each option has its own "Reset", shown only when it is not at its default, plus "Reset all" in About with Undo. The options and defaults live in `public/js/settings.js` (shared by the page, the server and the tests); `settings.json` only stores what the user chose. The old `maxCpu` value in the browser storage is carried over once and removed.
- **Board colors** are variables in `app.css` (`--board-blue-light` …) drawn with a CSS conic gradient, not a separate `board-themes.css` with SVG patterns, so `contrast.test.js` can check the values of `design.md` §4.1. `chessground.brown.css` is no longer loaded. The one-time tip is a notice with a "Board settings" button, shown when `settings.json` comes from a version before 1.11 (no `boardTipSeen`) and no board was chosen; fresh installs get `boardTipSeen: true` on their first start.
- **Panel order:** the engine card stays where it was (owner's rule: keep the location of existing cards) instead of moving to 7th place as in `design.md` §5.2. The mode notice ("You are viewing move 12… · Go to the end", "You are in a variation · Back to the game") goes between the analysis card and the comment. At 960×1000 the comment is still fully visible next to the board without scrolling (end-to-end test). The narrow layout uses a 320–340 px panel (not 300) so the editor's six 44 px pieces still fit; at 960 px the board is 560 px.
- **Engine card:** the lines and depth selectors moved to Settings › Analysis; the card has an "Engine arrows" switch instead. As `design.md` §3.6 says, engine arrows are **off by default**, which changes what current users see (one click to turn them back on). The analysis quality selector stays next to Analyze (used every day) and is kept in sync with Settings › Analysis.
- **Engine status** words: Connecting, Engine ready, Analyzing, Paused (engine switched off) and Offline; the details are in the tooltip and in Settings › Performance.
- **Help menu** is labeled ("Help") next to the name, also in the browser (desktop-only items hidden there): Keyboard shortcuts, About (opens Settings › About), Check for updates, Open the logs folder, Project page. The Settings button moved to the right of the engine status, as in `design.md` §5.1.
- **Undo:** deleting moves the game to `trash/` in the data folder (`deletedAt` stored in the file; purged after 30 days when the history is listed, at most once an hour; `POST /api/games/:id/restore`). Undo lives in the toast (8 s, pauses under the pointer or with focus) and in Ctrl+Z. Resigning shows "You resigned · Undo". No `confirm()` is left.
- **Keyboard:** besides the planned shortcuts, L turns the engine on and off (X waits for "Show threat" in Phase 7); single-key shortcuts that can be turned off are F, H, L and ?. Esc also leaves a variation.
- **Reduce motion:** "On" forces it from the app; "Off" brings back the piece animation, but the guide's `tokens.css` rule still shortens interface transitions when Windows asks for it (the file is kept unchanged).
- **Bot level in words:** Beginner up to 850, Intermediate up to 1500, Advanced up to 2100, Master above.
- **Editor:** the Eraser and Move tools are a row under the palettes (they no longer fit beside them in a 320–420 px panel); Starting position and Clear board moved below the board next to Flip; Copy from the game stays in the card.
- **Desktop:** the window's size, position and maximized state are saved in `window-state.json` (ignored if off every screen); the window starts with the saved theme's colors, and the page recolors the title bar buttons through `app:titlebar-colors` on every theme change, including Windows switching under "Follow Windows". A processor limit given when starting the server (tests, `MAX_CPU`) now wins over the Settings value, so the end-to-end tests never raise it.
- **Not checked yet (by hand, Electron):** the title bar recolor, Follow Windows when Windows switches, and the remembered window position. Testing with people is still to do. The version in `package.json` was not changed.

**Goal:** everything can be found and used without a mouse, the app works at half screen, nothing is lost with one click, and the owner's appearance choices (board, theme) are in place.

**Tasks**

1. **Full Settings page** (`design.md` §5.9), building on the first version from Phase 1. Categories and a search box:
   - *General:* Language (from Phase 1), Theme (**Dark** · Light · Follow Windows; the title bar is recolored with it).
   - *Board:* Board color (**Blue** · Brown · Green, with previews), coordinates on every square, piece animation.
   - *Analysis:* analysis quality with a label, engine lines, engine depth, engine arrows.
   - *Performance:* maximum processor use (leaves the title bar; the old `maxCpu` value is carried over).
   - *Accessibility:* reduce motion, single-key shortcuts on/off.
   - *About:* version, check for updates, logs, copy diagnostics.

   Each option applies instantly and has "Reset" [P11, A1.2, A2.3-1, A2.4-2]. Options from later phases (Sounds, Move notation) are added to this page when they arrive.
2. **Blue board by default.** A small stylesheet with the Blue and Green boards (chessground only ships brown); colors and checks in `design.md` §4.1. Because this changes what existing users see, a one-time tip after the update says: "The board is now blue. You can switch back to brown in Settings › Board." (Guide, rule 8: leave a way back.)
3. **Engine status in words** in the title bar, with details in the tooltip and in Settings [A1.1, A1.6].
4. **Help menu**, labeled and navigable with arrow keys, with Keyboard shortcuts, About (version, logs, copy diagnostics) and Check for updates [A1.3, A11].
5. **Narrow window:** two columns from 900 px, with a 300–340 px panel [P10, A14.4]. The panel order is that of `design.md` §5.2, with the mode notice and its button inside [A2.2-2].
6. **Analysis of a game:** can be cancelled and shows how long is left. "Game analyzed ✓" is a state, not a disabled button, and "Analyze 1 new move" only appears when needed [P12, A2.4-3, A2.4-4, A10.1].
7. **Undo instead of confirm.** Deleting a game acts at once and shows "Game deleted · Undo", with a 30-day trash (a `trash` folder). Resigning shows "You resigned · Undo". Every `confirm()` disappears [P6, A4.1, A7.4].
8. **History:** each game's result from the user's side, Ctrl+F to search, and a more opaque scrim [A7.8, A7.9].
9. **Against a bot:** the engine and analysis cards collapse during the game, and the bot's level is given in words [A4.4, A4.5].
10. **Editor (Play tab):** the palette becomes keyboard-friendly buttons, the tools' active state is a border, problems are explained in one sentence with "Why?", and the editor actions go below the board [A5.2, A5.3, A5.5, A5.7].
11. **Keyboard:**
    - the move list can be walked with the keyboard [A2.7-2];
    - the new shortcuts from `design.md` §8: Home/End, Ctrl+Z, Ctrl+F, Ctrl+O, Ctrl+,, ? and Ctrl+/;
    - a shortcut sheet;
    - a switch to turn off single-letter shortcuts.
12. **Remember** the window's size, position and last view [A14.8].

**What stays the same:** the tabs, the history on the left, the H key, all the arrow keys and the location of existing cards. Settings gathers options but does not remove buttons used every day.

**How it is tested**

- *Unit:* in `history.test.js`, delete, restore and empty the trash after 30 days with a simulated clock. Settings are saved and reset; the old `maxCpu` value is carried over.
- *End-to-end (both languages):*
  - at 960×1000, the move comment is visible next to the board without scrolling;
  - a change in Settings applies without reloading and is still there after reloading;
  - theme: Dark, Light and Follow Windows (emulated) change colors instantly; contrast is checked in both;
  - board color: Blue is the default on a fresh data folder; Brown and Green apply instantly;
  - delete then Undo brings the game back; resign then Undo gives the turn back;
  - a full keyboard-only journey: open the history, open a game, walk the moves, open Settings and come back.
- *By hand (Electron):* the title bar is recolored when the theme changes, including Follow Windows when Windows switches.
- **Testing with people, first round.**

---

## Phase 4 · Guided review of key moments

**Status:** implemented (to be released as 1.12.0 after the owner's review). Notes on what differs from the plan below:
- **Compact summary** sits at the bottom of the analysis card (accuracy of each side, the opening, "Review key moments (N)" and the breakdown). The full summary is closed by default and opens with "See full summary". While the compact summary is shown, Import stops being a primary button, so there is one main action.
- **Review card** (`#keyReviewCard`) takes the place of the comment while the review is on screen; in "Left the review" and "End" the normal comment comes back. Any navigation on the main line (arrows, move list, chart) leaves the review; "Show line" opens a variation without leaving it. Enter triggers the card's main button (focus moves to it after each step); Tab reaches the others.
- **States** live in `public/js/review.js` (pure): `keyMoments`, `startReview`, `retry`, `tryMove`, `verdict`, `hint`, `showBest`, `next`, `jump`, `leave`, `back`, `repeat`, `score`. A Retry's wrong move never touches the game: it is only drawn while it is checked. The acceptance rule is Practice's `judge` (6 points of winning chance), called with a non-mate kind, so any mate for you is accepted.
- **Whose side** uses the same rule as Practice (`myColors`: the side marked "You", the import username, or the only human side). Unknown: texts say White/Black, the chip reads "Only mistakes" and every mistake can be retried; "Practice these mistakes" is only offered when the side is known (Practice needs it).
- **Opponent's mistakes**: "They should have played…", the green arrow for their best move and the red arrow for your punishing reply; if your next move was a Miss, the card says so with "See that move".
- **Arrows:** chessground's right-click `green` brush is now orange (`--arrow-mine`); the app draws with its own `best` (green) and `threat` (red, thinner) brushes, colors in `app.css`. The red arrow is drawn after a Mistake or Blunder (the reply that punishes it), in the comment and in the review, with a one-line legend when both are on the board. The legend for engine arrows plus the green arrow is not done.
- **Comment:** a line with the change in evaluation in words from the mover's side ("You go from equal to losing (−10)", `format.js` `evalLevel`, thresholds of §7.6), only when the level changes. The "Show line" button is named after the tactic (`explain.js` now also returns `goodKind`). The result reads "0-1 · Black wins (resignation)". Opening names drop the ECO code everywhere they are shown and, in Spanish, families and common variations are translated from `chess.json` (`public/js/openings.js`); unknown names stay in English.
- **Bot hint:** three steps on the same button: what to look for (Practice's texts, from `explain.js` `bestMoveKind`), "Which piece?" (green circle) and "Show the move" (green arrow), with the text under the buttons.
- **Not done:** the checking state has text but no progress bar (an indeterminate bar would need a looping animation outside the guide's durations).

**Goal:** after analyzing, the user has a clear path: see the summary, walk through the game's key moments — their own mistakes, the opponent's mistakes and the great moves of both — retry their own mistakes, and practice them. It is chess.com's "summary first, then walk-through" with its key moments [chesscom §1], combined with the retry loop of Lichess's "Learn from your mistakes" [lichess §1].

**Tasks**

1. **Compact summary** in the place of "Analyze": each side's accuracy, the breakdown ("Your mistakes 3 · Opponent's mistakes 4 · Great moves 2") and the main button "Review key moments (N)". The full summary opens from there [chesscom §8 lesson 1; A2.8-4].
2. **Key moments** (`design.md` §5.3): Mistake, Miss and Blunder by **either** player, plus Brilliant and Great by either player, in game order. Inaccuracies are not included. Chips in the header: **All** · Only my mistakes.
3. **Review** as a pure module (`public/js/review.js`) with the states of `design.md` §5.3. Your mistakes offer **Retry** (explained, searching, checking, wrong, right, solution shown); the opponent's mistakes and the great moves show the explanation and the best move with "Show line" and "Next". Shared states: left the review, end. It shares with `practice.js` the rule for accepting moves almost as good as the best.
4. **Whose side is yours:** taken from the import username or the side marked "You"; if unknown, texts say White/Black and Retry is offered for both sides.
5. **Arrows:**
   - in the review, only the green arrow;
   - the engine's arrows, behind "Engine arrows";
   - the opponent's reply, in red with its text;
   - the user's drawings, in orange;
   - a legend when two kinds are shown at once [P14, A2.1-2].
6. **Comment:** the change in evaluation is given in words and from the side of whoever moved [A2.5-2]. Buttons carry the tactic's name ("Show the fork") [chesscom §1]. The result is given in words [A2.7-3] and the opening without ECO code, translated in the Spanish UI [A2.8-3].
7. **The hint against a bot** gets two steps with text, like Practice's [A4.2].
8. At the end of the review, "Practice these mistakes" opens Practice filtered to that game.

**What stays the same:** each move's comment as it is, free navigation through the game (the review is an option, not a forced mode) and the classification.

**How it is tested**

- *Unit:* new `review.test.js`:
  - which moments are chosen in the `test/fixtures` games, for each player, and with the "Only my mistakes" filter;
  - "yours" when the side is known and when it is not;
  - every transition of a Retry (searching → wrong → right, show the solution, skip, leave and come back, end);
  - opponent moments and great moves never enter a searching state;
  - the wrong move is removed from the game;
  - the threshold for accepting a move.

  `eval.test.js` must keep passing unchanged.
- *End-to-end (both languages):* a full review with the keyboard only (Enter for Next), going through at least one moment of each kind. While searching, no evaluation bar or arrows are visible and L does not turn the engine on.

---

## Phase 5 · Practice

**Status:** implemented (to be released as 1.13.0 after the owner's review). Notes on what differs from the plan below:
- **Schedule** (`practice.js`): each exercise saves `{ level, due, tries, last }`, with `due` as a local day (`YYYY-MM-DD`), so "today" follows the user's calendar, not 24-hour periods. A clean solve (no wrong move, no second hint, no solution) moves it up one level (1 → 3 → 7 → 14 → 30 days); anything else sends it back to level 0, due today. Mastered exercises (level 5) still come back a month later, and solving them keeps them mastered. Skip records nothing.
- **Header:** "Due today: N · Mastered: N" as decided; "Due today" counts only exercises already tried whose day has come. A smaller line below adds the total and how many were never tried ("12 exercises · 5 not tried yet"), because a first-time user would otherwise read "Due today: 0" with nothing else. Order: due ones (the longest-waiting first), then new ones at random.
- **Nothing left for today:** instead of repeating solved exercises as before, the card says "You are done for today. The next review is tomorrow: 3 exercises." with a **Keep practicing** button that serves those not due yet (soonest first) without changing their dates.
- **Migration:** progress from before 1.13 (`{ tries, streak, last }`) is converted when Practice loads it and saved in the new form with the next attempt. Solved (streak ≥ 1, including the old "mastered") → level 1, due the day after its last attempt; failed → level 0, due today. Nothing is dropped.
- **Mastered notice:** a line in the success message ("Mastered! It will come back in a month…"), not a separate toast. Every solve says when the exercise comes back ("It will come back in 3 days").
- **Convert advantages** (`convertFrom`, `judgeConvert`, `convertBotElo`). The open points were settled like this (owner can change them; they are constants in `practice.js`):
  - *Which position:* per game you did not win (loss or draw; unfinished games are left out), the **last** position where it was your turn and you were winning (+3 or more, the "winning" level of §7.6, or a mate for you), the moment the advantage started to slip. One per game and side.
  - *Passing:* checkmate, or **10 of your moves** with the advantage kept. *Failing:* after any of your moves Stockfish (depth 14) sees that you gave away more than **15 points of winning chance** compared with the start (from +3 the limit is about +1.1; from +5, about +2.5; from +8, about +3.8), or allowed a mate, or the game ends in a draw or a loss. A relative limit was chosen over a fixed one so that going from +8 to +3.5 counts as letting it slip, while normal swings of a few tenths do not.
  - *Bot:* your **opponent's rating in that game**, never below 1000 (weaker bots hand pieces back and nothing is learned); 1350 (Intermediate) if unknown; full Stockfish above 2850. The card says it: "Your opponent: a bot at 1000 (Intermediate)."
  - *Help:* Hint gives the general idea first, then marks the piece to move in the current position; "Show a good move" (in the place of Show solution) draws Stockfish's move as the green arrow. Either one (second hint or a shown move) makes the result count as not clean, so it comes back today. When it ends: "Try again" and Next, and a line recalling what was played in the real game and how it ended.
  - It needs Stockfish to check every move: while the games are being analyzed, the move is taken back and the card says why.
- **Empty state:** [Import games] and, when there are history games not analyzed yet, [Analyze the missing ones (N)], which uses the same batch analysis as the history; Practice looks for exercises again when it ends.
- **Buttons:** Next appears (as the main button) only when the exercise is over; until then Skip is a tertiary button. "Open the game at this move" is a secondary button with an icon. The board controls row stays in Practice with only Flip usable (the move-navigation buttons keep their space but are hidden); Flip and F turn only the exercise board.
- **Not done:** sounds wait for Phase 7, as planned. Testing with people, second round, is still to do. The version in `package.json` was not changed.

**Goal:** exercises come back when it is time to review them, and there is a module for learning to win games that were already won.

**Tasks**

1. **Spaced repetition,** adapting Chessable's schedule [conv §3]. Each exercise moves up a level when solved (1 day → 3 days → 1 week → 2 weeks → 1 month) and goes back to the start when failed. Reaching "1 month" marks it as mastered. The header says "Due today: N · Mastered: N", and the ones due today come first, then new ones. Existing progress is migrated without loss: what was solved starts at level 1 and what was failed is due today.
2. **"Convert advantages"** (new filter). It takes positions from the user's games where they were winning (more than +3 from their side) and did not win, and plays them from there against Stockfish. The exercise is passed by winning or by keeping the advantage for a fixed number of moves. It is Aimchess's "Advantage Capitalization" module [conv §3] and reuses the bots.
3. The empty state has buttons: [Import games] and [Analyze the missing ones] [A6.3, P13].
4. **Buttons:** Next is the main button only after solving, and Skip becomes tertiary [A6.5]. "Open the game at this move" is a button [A6.4]. The board controls stay visible [A6.7].
5. When an exercise is mastered, a discreet notice. No streaks, lives or scores (`design.md`, principle 5).

**What stays the same:** the two-level hint, the inline answer with ✓/✗, the filters, each exercise's origin, and accepting equally good moves.

**How it is tested**

- *Unit:* in `practice.test.js`:
  - the schedule with simulated dates;
  - back to the start on failure;
  - migration of old progress;
  - which `test/fixtures` positions enter "Convert advantages".
- *End-to-end (both languages):* solve an exercise and check it does not come back before its date; fail it and check it comes back today; play a "Convert advantages" exercise to the end.
- **Testing with people, second round.**

---

## Phase 6 · First run and empty states

**Status:** implemented (to be released as 1.14.0 after the owner's review). Notes on what differs from the plan below:
- **Empty states** share one shape (`emptyState` in `app.js`: headline, sentence, button). Move list: "No moves yet" with [Open the history] when there are saved games, [Import games] when there are none. History: "Your games are saved here" with [Import games] (it closes the history and opens the dialog); the search box is hidden while there is nothing to search. Practice keeps the Phase 5 buttons ([Import games], [Analyze the missing ones (N)], Keep practicing) and only gained a headline ("No exercises yet", "None of this kind yet", "You are done for today") over a plain sentence in body text, like the others.
- **"Start here"** is a card at the top of Game, shown while the history is empty and the board is the blank free analysis (no moves, no position of your own, no bot). While it is there the analysis and moves cards are hidden, so it holds the only main button. [Play a bot] opens Play with a bot against you (Intermediate by default) and focus on "Start game"; [Set up a position] opens Play on the first piece of the palette. It goes as soon as a game is saved (importing, or the first move) and comes back only if every game is deleted.
- **Free analysis:** the players card is titled "Free analysis" for your own board without a bot. Engine arrows were already off by default (Phase 3). Undo is hidden (not disabled) while there are no moves.
- **"What's new"** is a card at the top of Game (a card, not a modal: checklist › Desktop). Its texts live in a new catalog, `public/locales/<lang>/news.json`, with one list per version (`notes["1.14.0"]`); a version without an entry (a small fix) shows nothing. `settings.json` keeps `seenVersion` (same pattern as `boardTipSeen`): it is written as soon as the card is on screen, so it appears once; a fresh install gets its own version on the first start and never sees it. The rule (newest notes newer than the version seen and not newer than the one running) is `whatsNewVersion` in the new pure module `public/js/onboarding.js`. The server takes a `version` option only so the tests can simulate an update.
- **After a game against a bot** (added from the owner's feedback: after resigning there was no clear way to play again): when the game is over (resigned, mate, time…), the players card shows **Play again** (main button: a new game with the same sides and starting position) and **Another bot or position** (opens Play); Resign and Hint are hidden then. The finished game stays on the board to explore, and Import stops being a main button so there is one. In a bot game without moves the move list says "The moves of this game will appear here as you play."
- **Skip in Practice** is a secondary button with an icon again (owner's feedback: as a tertiary button it looked like loose text); Next is still the only main button.
- **Notes for 1.14.0** (proposed, editable in `news.json`): Play again after a game against a bot; Import all; the category legend; the tips.
- **Category legend:** "What does each category mean?" is a closed `<details>` at the bottom of the full summary with the ten categories, their icon and the meaning of `design.md` §3.5 (`chess.json` › `class.<cls>.meaning`); every category icon's tooltip says "Name: meaning". It stays open while moving through the game.
- **Import:** a "user not found" error names the user ("We couldn't find "x" on chess.com. Check the spelling (without @)…"), no games found says so and points to the PGN / FEN tab, and a leading @ is removed by itself. The results start with "N games found" and **Import all (N)**, which saves them without analyzing (the history then offers "Analyze the rest"). The PGN tab already said "Import the N games…" and is unchanged.
- **One-time tips** (wheel over the board, clicking the chart, right-click to draw): one line with a lightbulb and "Got it" above the chart in Game, at most one per session, never while playing a bot or in the review. Order: wheel (2+ moves), chart (when the chart is shown), drawing (2+ moves). Each goes for good when closed or when the user does it (`tipWheelSeen`, `tipChartSeen`, `tipDrawSeen` in `settings.json`; "Reset all" keeps them).
- **Language question:** closed as option b (decision 12).
- **Tests:** `onboarding.test.js` (versions, notes in both languages, tip order, flags kept by Reset all), the first start in `settings.test.js`, and a new end-to-end suite `firstrun.e2e.mjs` in both languages (every empty state and its button, "Start here" and its three buttons, gone after Import all, the tips, the legend, import errors with chess.com answers faked in the page, and "What's new" once, closed, not back, and nothing for a version without notes). Suites that opened Import from an empty folder now use the "Start here" button when it is shown.
- **Not done:** testing with people. The version in `package.json` was not changed.

**Goal:** someone who opens the app for the first time knows what to do without being told. There will be no card tutorial (GUIA.md › *Estados vacíos y primera ejecución* — "empty states and first run").

**Tasks**

1. **Empty states** with a headline, a sentence and a button in the move list, the history and Practice [P13, A3, A7.7].
2. **First time in Game:** a "Start here" block with [Import my games] · [Play a bot] · [Set up a position]. It disappears as soon as there is a game.
3. The empty board is called "Free analysis", the engine draws no arrows until asked, and "Undo" is not shown without moves [A3].
4. **"What's new" card** after an update: it can be closed and appears only once [A1.7, A14.8].
5. **Category legend** ("What does each category mean?") [A14.5].
6. **Import:** errors suggest a fix and the results list has "Import all (N)" [A8.2, A8.5].
7. **One-time tips** for what is hidden today: the wheel over the board, clicking the chart, and right-click to draw [A12].

**What stays the same:** the help texts of the editor and of Practice, which the audit marks as good.

**How it is tested**

- *End-to-end* (both languages) with an empty data folder: each empty state has a button that goes to the right place; "Start here" disappears after importing; "What's new" appears once after a version change and does not return after closing it.

---

## Phase 7 · Polish

**Status:** implemented (to be released as 1.15.0 after the owner's review). Notes on what differs from the plan below:
- **Sounds** (`public/js/sounds.js`): the three files in `public/sounds` are synthesized by `scripts/make-sounds.mjs` (a soft wooden tock, two quick knocks for a capture, a two-note chime for check; 120–300 ms), so they are the project's own work under GPL-3.0 and nothing had to be downloaded or licensed (README › License and credits). They play at 60 % of the system volume and a new one cuts the one still playing. They sound for a move that changes your own game (free analysis, the Play tab, against a bot), for the bot's reply, in Practice (your moves and the replies, Convert advantages included) and for your move in a Retry. Exploring a variation or an imported game is analysis, not playing: no sound there, as when stepping through a game.
- **Figurine notation:** Settings › Board › Move notation (**Letters** · Figurines) with a live example ("1. e4 e5 2. Nf3 Nc6 3. Bb5 Qe7 4. O-O"). The pieces are chessground's own cburnett pieces (the white set, copied into `public/css/figurines.css`) painted as a mask in the text color, so both sides share one shape; the letter of the interface language stays in the text, for copying and screen readers (`notation.js` `sanHtml` / `sanTextHtml`). It applies to the move list, the variation, the engine lines, the comment, the review, Practice, the bot hint and the "You are viewing move…" notice. Plain-text places (tooltips, toasts, the screen-reader announcements, the "Your move" messages) keep the letters.
- **Windows high contrast:** a `forced-colors` block in `app.css`. The board, the evaluation bar, the board previews and the category icons keep their colors; icons, figurines and switches stay painted in the system colors (a switch that is on uses Highlight); cards, buttons and fields get a 1 px border, and the active tab, chip or pressed button an outline.
- **Your move, Describe and Threat** sit in the board controls row, after Flip, with **one message line** under the row shared by the three (the preview "Knight from g1 to f3. Press Enter to play it.", the errors, the threat and the description). To make room the board is 24 px shorter (208 px of height around it instead of 184). Below 960 px wide "Threat" and "Describe" show only their icon (their word stays as the accessible name, the tooltip says what they do), so the row never wraps at the minimum window. In the editor the three are hidden; in Practice only Threat is.
- **Typed moves** (`public/js/board-access.js`, pure): besides SAN in either language it accepts squares ("g1f3", "g1-f3"), "0-0", a missing "x", the promotion without "=", and a lowercase piece letter that is not a file ("nf3"). Two pieces that can go to the same square give "More than one move fits: Nbd2, Nfd2. Add the column…". Enter when it is not your turn says so instead of playing.
- **Announcements:** an `aria-live` region says each move made on the board (yours, the bot's, the replies in Practice: "Black: Knight from c6 to e5, check."), the result when a game ends, and Correct / Not that move in Practice. Stepping through a game is not announced (the move list is already a navigable list). The board is `role="img"` named "Board. White to move."
- **Show threat** (X or the button): Stockfish (depth 14) looks at the position as if the side to move passed; the answer is the red arrow and a line "Black threatens Nxe5: Knight from f3 takes on e5." The button reads "Hide threat" while it is shown (`aria-pressed`), and it goes when the position changes. In check it says the threat is already on the board; while games are being analyzed or the bot is thinking it says the engine is busy. It is offered in Game (also against a bot, like the hint: it teaches to look at the opponent's ideas), never in Practice, and it is disabled while searching in the review, like L.
- **"What's new" in 1.15.0** (proposed, editable in `news.json`): sounds, figurines, Threat, typing moves and Describe.
- **Tests:** `board-access.test.js` (typed moves in both languages, R by language, illegal, unknown and ambiguous input, moves and positions in words), `sounds.test.js` (priority, none while navigating, a new sound cuts the previous, the files exist), figurines in `notation.test.js`, the new defaults in `settings.test.js`; end-to-end `phase7.e2e.mjs` in both languages (sounds through the audio calls while playing, none while stepping or with sounds off, the bot's reply sounds and is announced, a whole game typed to mate, Describe, Threat with X, figurines applied at once, saved and reset, and the board with `forced-colors` and reduced motion emulated).
- **Not checked yet (by hand, Electron):** Snap Layouts, 200 % zoom, real Windows high contrast (a dark and a light theme), a real screen reader (Narrator or NVDA) for the announcements, the sound volume on real speakers, and typing in "Your move" right after closing Settings with Esc (in headless Chrome the focus came back to the field but the keys did not write until it was clicked). Testing with people is still to do. The version in `package.json` was not changed.

**Goal:** add the remaining decided options and finish the checklist and board accessibility.

**Tasks**

1. **Sounds** (`design.md` §4.3): move, capture and check while playing, in Practice and during a Retry; never while navigating. Settings › General › Sounds, **on by default**. Files bundled with the app under a license compatible with GPL-3.0, noted in the README.
2. **Figurine notation** (`design.md` §7.4): Settings › Board › Move notation: **Letters** · Figurines, with a live example. Figurines are drawn with the board's piece set; copying and screen readers get the letter of the interface language.
3. **Windows high contrast** (`forced-colors`) [A14.2], with the board and category icons keeping their colors.
4. "Type your move" field (English and Spanish letters in either language, with a preview in words), screen-reader announcements of each move, and "Describe the position" (`design.md` §9).
5. "Show threat" button (X), with the red arrow [chesscom §4; lichess §1].
6. Check Snap Layouts and 200 % zoom by hand (checklist › Desktop).

**How it is tested**

- *Unit:* the typed-move parser accepts "Cf3", "Nf3", "e4" and "O-O", resolves "R" by interface language (rook in English, king in Spanish), and rejects illegal moves with a message. Notation with figurines produces the right piece for each move. One sound per move, with the right priority (check > capture > move), and none while navigating.
- *End-to-end:*
  - with sounds on, playing a bot triggers the move/capture/check sounds (checked through the audio calls); stepping with the arrow keys triggers none; with sounds off, none;
  - the notation setting changes the move list, lines and comments instantly and is remembered;
  - with `forced-colors` and `prefers-reduced-motion` emulated, the board is still visible and there are no transitions;
  - a whole game played by typing the moves, in each language.

---

## Decisions

### Decided

| # | Topic | Decision | Where it applies |
|---|---|---|---|
| 1 | Language | Whole project in English. Interface in English by default, with Spanish in Settings (interface only). | Phase 1; `design.md` §7 |
| 2 | Move notation | Letters by interface language (Ng5 / Cg5) by default; figurines (♞g5) as an option. PGN/FEN always in standard English. | Phase 1 (letters), Phase 7 (figurines); `design.md` §7.4 |
| 3 | Default board color | Blue, with Brown and Green in Settings. | Phase 3; `design.md` §4.1 |
| 4 | Light theme | Yes: Dark (default), Light, Follow Windows. | Phase 2 (colors), Phase 3 (option); `design.md` §3.3 |
| 5 | Sounds | Move, capture and check while playing and practicing; on by default, with a switch. | Phase 7; `design.md` §4.3 |
| 6 | Guided review scope | Key moments of both players (both sides' mistakes, plus Brilliant and Great moves), with Retry for your own mistakes. | Phase 4; `design.md` §5.3 |
| 7 | Settings page | Yes, a page with categories, search and instant changes. | Phase 1 (first version), Phase 3 (complete); `design.md` §5.9 |
| 8 | "Nueva partida" tab | Renamed "Play" (Spanish: "Jugar"), same place. | Phase 1; `design.md` §5.5 |
| 9 | Phase 0 | Implemented as planned; new code written in English. | Done |
| 10 | Update indicator | Only the bare green arrow next to the window buttons, no box and no "Update" label, shown only when an update is ready. | Phase 2 |
| 11 | Inaccuracies in the review | Not key moments: the guided review leaves them out (owner's decision). | Phase 4; `design.md` §5.3 |
| 12 | Language for people already using the app | New installs start in English; installs that already had saved games keep Spanish after the update (option b, applied since Phase 1 and confirmed by the owner). | Phase 1; `server/settings.js` |

### Still open

None.
