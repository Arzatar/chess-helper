# Chess Helper design

This document covers only what is **specific to Chess Helper**: who it is for, the principles of an app for learning chess, colors that carry chess meaning, the board, each screen, the vocabulary in both languages, sounds and shortcuts. Everything general (spacing, typography, corner radius, loading states, errors, undo, title bar, updates…) lives in the shared guide `../guia-diseno-apps` and is not repeated here: it is cited.

**How to read the references**

- *Guide, rule N*: the 10 rules in `../guia-diseno-apps/README.md`.
- *GUIA.md › Section*: a section of the full guide. The shared guide is a separate project written in Spanish, so its section titles are quoted in Spanish (so they can be searched) with an English gloss.
- *[chesscom §N]*, *[lichess §N]*, *[conv §N]*: research notes in `research_notes/Diseño de apps de ajedrez/` (`chesscom.md`, `lichess.md`, `convenciones.md`). They are local notes and are not in the repository.
- *[A2.4-1]*: the interface audit (`auditoria.md` in the same folder), section 2.4, item 1. *[P3]* is problem 3 in its priority table.

The plan for getting here from the current version is in [redesign-plan.md](redesign-plan.md).

---

## 1. Who it is for

People who play chess for fun, mostly on chess.com, from beginner to intermediate level (roughly 200 to 1500 Elo). They are not programmers. They want three things: understand why they lost a game, stop repeating the same mistakes, and play against an opponent at their level.

What that means for the design:

- **They know chess.com.** Its category names, its colors and its way of reviewing a game are the starting point, not something to reinvent (Jakob's law, GUIA.md › *Lo intuitivo se mide* — "intuitive is measured").
- **They do not know engine jargon.** "Depth", "nodes/s", "threads", "multipv" or "+10.26" mean nothing to them [A2.3-1, A14.5]. Chess vocabulary is used (check, castling, fork), but engine and computer vocabulary stays behind Settings.
- **They use the app in short sessions**, often with the window at half screen next to the browser (about 960 px wide) [A14.4].
- **They read English or Spanish.** The interface is in English by default and can be switched to Spanish in Settings (§7). Everything else about the project (code, file names, documents, tests) is English only.

## 2. Principles of an app for learning chess

These add to the 10 rules of the guide. When two of them clash, the one higher in the list wins.

1. **Don't spoil the move.** While someone is thinking (playing a bot, in Practice, or looking for a move during a review), no evaluation, no engine arrows and no best move are shown. Help is asked for and comes in steps: first the idea, then the piece, finally the move [chesscom §3, §8 lesson 3; lichess §1; conv §7]. No shortcut can skip this: in those modes, keys that reveal the solution are disabled, as Lichess does with the space bar [lichess §1].
2. **Explain only what can be checked.** Every explanation comes from facts the code verifies in Stockfish's lines: an undefended piece, a fork, a mate, a pawn that promotes. If there is no concrete cause, the app says it is a positional matter and gives the evaluation in words. Free text is never invented: a false explanation is worse than none, as DecodeChess showed when it described pieces on squares where they were not [conv §3, §7; chesscom §8 lesson 6]. This holds in both languages: both are built from the same verified facts.
3. **Your own mistakes are the center.** What sets the app apart is turning the user's games into practice: the guided review and Practice. chess.com does not solve this well in its main interface [chesscom §3], and the products that work best with beginners are the personal ones [conv §3]. Every screen should bring the user closer to this loop: play or import, analyze, review, practice.
4. **What they already know, the way they know it.** The app uses chess.com's 10 category names with their colors and symbols, green for the main action, the board on the left with the panel on the right, and the green arrow for the best move [chesscom §1, §5]. It innovates only where chess.com falls short: color blindness, explanations and practice.
5. **Kind to beginners.** Words come before numbers. Texts are neutral ("Exercise complete", never "You failed") [lichess §2]. There are no streaks, lives or rankings against others, because they create pressure without improving learning [conv §4; chesscom §3, §8 lesson 7]. At most there is **one** progress measure tied to learning, for example "Exercises mastered: 12".
6. **Stable and predictable.** A category is shown only when it is final: no provisional "Brilliant" that later disappears [chesscom §8 lesson 5]. The game summary can always be reached without leaving the game [chesscom §8 lesson 1]. Screen areas never move (Guide, rule 8).
7. **Every aid visible and optional.** The engine, the arrows, the hint and the threat are labeled switches or buttons, never options hidden behind a three-dot icon [chesscom §2, §4]. Using an aid is never punished.

## 3. Color

### 3.1 Base

Non-color values (radius, spacing, typography, durations, curves) are those of `../guia-diseno-apps/tokens.css`, unchanged. This section only defines the app's **color roles**, for two themes:

- **Dark** (the default) and **Light**, plus **Follow Windows**, chosen in Settings › General › Theme. The theme changes instantly, without restarting, and the title bar is recolored with it.
- **Documented exception 1:** the guide recommends following the system by default; this app starts in Dark because that is what current users know (owner's decision). "Follow Windows" is one click away.
- **Documented exception 2:** the dark background is a warm gray (`#161512`), slightly lighter than the guide's range (#0F0F0F–#121212). It is the palette Lichess and chess.com use, it fits the board, and the app already uses it. Surfaces get lighter as they rise, as the guide asks [A14.2]. The light theme mirrors this with warm off-whites.

### 3.2 Roles, dark theme

Contrast ratios are computed with the WCAG 2.2 formula against `--panel` unless stated otherwise. The minimums are 4.5:1 for text and 3:1 for controls, borders and graphics.

| Role | Variable | Value | Use | Contrast |
|---|---|---|---|---|
| Background | `--bg` | `#161512` | Window background | — |
| Raised background | `--bg-2` | `#1f1d1a` | Title bar, history panel | — |
| Card | `--panel` | `#262421` | Panel cards, dialogs | — |
| Control | `--panel-2` | `#2f2c28` | Fill of secondary buttons, selects and fields | — |
| Hover | `--surface-hover` | `#3a3632` | Background on mouse hover | — |
| Selected | `--surface-selected` | `#4a5d35` | Active move, open row | Text: 5.65:1 |
| Text | `--text` | `#e6e3df` | Main text | 12.10:1 |
| Text 2 | `--text-2` | `#cfcac3` | Important secondary text | 9.50:1 |
| Muted text | `--muted` | `#9a958e` | Help text, metadata | 5.21:1 (4.67 on `--panel-2`) |
| Divider | `--line` | `#3a3733` | Decorative lines only | 1.31:1 (not valid for controls) |
| Control border | `--control-border` | `#8a857e` | Border of fields, selects and an off switch | 4.23:1 (3.79 on `--panel-2`) |
| Accent | `--accent` | `#7fb04c` | Fill of the main button, active chip and tab | — |
| Accent hover | `--accent-hover` | `#94c560` | Hover of the main button | — |
| Accent text | `--accent-text` | `#7fb04c` | Focus ring, accent borders and text, active tab underline | 6.06:1 (7.14 on `--bg`) |
| Text on accent | `--on-accent` | `#10140c` | Text and icons on the green | 7.29:1 (9.24 on hover) |
| Warning | `--warning` | `#e0a43a` | "Not analyzed", low time on the clock | 7.03:1 |
| Error (text) | `--error-text` | `#ff8a7a` | Error messages, wrong answer | 7.97:1 |
| Danger | `--danger` | `#d9534f` | Border and icon of destructive actions | — |
| Update | `--update` | `#3fbf4f` | Only the green update arrow | 7.03:1 on `--bg-2` |

`--accent-text` is new: in the dark theme it has the same value as `--accent`, but it is a separate role because the light theme needs a darker green for text and focus (§3.3).

### 3.3 Roles, light theme

Same roles, same meaning. Contrast against `--panel` (white) unless stated otherwise; the worst case is listed where it matters. All values were computed with the WCAG 2.2 formula and pass AA.

| Role | Variable | Value | Contrast |
|---|---|---|---|
| Background | `--bg` | `#f3f1ee` | — |
| Raised background | `--bg-2` | `#e9e6e2` | — (title bar and history; slightly darker than the background, as in Windows light apps) |
| Card | `--panel` | `#ffffff` | — |
| Control | `--panel-2` | `#f4f2ef` | — |
| Hover | `--surface-hover` | `#ebe8e4` | — |
| Selected | `--surface-selected` | `#dcebc9` | Text: 13.43:1 |
| Text | `--text` | `#1f1d1a` | 16.81:1 (13.52 on `--bg-2`) |
| Text 2 | `--text-2` | `#45413c` | 10.12:1 (8.14 on `--bg-2`) |
| Muted text | `--muted` | `#6b665f` | 5.69:1 (4.57 on `--bg-2`, the lowest) |
| Divider | `--line` | `#e0dcd6` | 1.37:1 (decorative only) |
| Control border | `--control-border` | `#858079` | 3.92:1 (3.47 on `--bg`, the lowest) |
| Accent | `--accent` | `#7fb04c` | Same green fill as in dark, so the main button looks the same |
| Accent hover | `--accent-hover` | `#6f9f3e` | `--on-accent` on it: 5.95:1 |
| Accent text | `--accent-text` | `#3e6a14` | 6.41:1 (5.15 on `--bg-2`) |
| Text on accent | `--on-accent` | `#10140c` | 7.29:1 on `--accent` |
| Warning | `--warning` | `#8f5b00` | 5.73:1 (4.61 on `--bg-2`) |
| Error (text) | `--error-text` | `#b3261e` | 6.54:1 (5.85 on `--panel-2`) |
| Danger | `--danger` | `#c4362f` | 5.36:1 (4.80 on `--panel-2`) |
| Update | `--update` | `#1e7f30` | 4.08:1 on `--bg-2` (the dark-theme green would give only 2.2:1 here) |

Why `--accent-text` exists: the accent green `#7fb04c` on white gives only 2.56:1, which fails as a focus ring or as text. The light theme therefore keeps the green **fill** (with dark text, 7.29:1) and uses a darker green for anything that must stand out against a light surface.

### 3.4 Usage rules (both themes)

- **The accent is reserved for what can be clicked and what is selected.** A "correct" message does not use the green button style: it uses the ✓ icon, text in `--text` and, at most, a green left border. That way "clickable" is not confused with "well done" [A14.2].
- **Text on the green is dark (`--on-accent`), never white.** White on `#7fb04c` gives 2.56:1 and fails [P1]. Dark text is chosen instead of darkening the green so the color users recognize does not change.
- **Destructive buttons are not filled red.** White on `--danger` gives 3.10:1, so the icon and border use `--danger` and the text uses `--error-text`.
- **Only one thing is bright green in the title bar:** the update arrow (Guide, rule 7).
- No loose colors in the code: everything comes from these variables, including the SVG chart and the category colors (once in `eval.js`, now only `--cls-*` in `app.css`) [A14.1]. Each theme is one block of variables (`:root` for dark, `[data-theme="light"]` for light); `test/styles.test.js` fails on any color, radius, font size or duration outside them, and `test/contrast.test.js` checks the pairs of both themes.
- **Finer roles** used by `app.css` besides the tables above (same values as before Phase 2 in dark; light values in the light block): `--line-soft` (row dividers inside a card), `--line-strong` (hover border of rows, off switch track), `--surface-current` (open game in the history), `--surface-overlay` (toast), `--success-bg` / `--error-bg` (notices and the error banner), `--accent-deep` (start of the progress gradient), `--on-warning` / `--on-danger` (text on the amber and red clocks), `--update-hover` / `--update-hover-bg`, `--side-white` / `--on-side-white` / `--side-black` / `--on-side-black` (evaluation bar, engine evaluations, accuracy boxes, running clock), `--eval-track` / `--eval-edge`, `--king-white-line` / `--king-black-line` (the king icon next to each player), `--time-bar-w` / `--time-bar-b`, `--graph-white` / `--graph-black`, `--switch-knob`, `--scrim` / `--scrim-soft` and `--shadow-flyout` / `--shadow-panel`. The board adds `--board-<color>-light` / `--board-<color>-dark` (§4.1), `--board-light` / `--board-dark` (the board in use), `--piece-black` and `--board-dest-hover`.
- **Windows high contrast (`forced-colors`)** overrides both themes for the interface (§9).

### 3.5 Move categories

The 10 categories use chess.com's names, order and colors, which users already know [chesscom §1; conv §2]. The English names are exactly chess.com's. **Color never stands alone:** every icon carries its symbol (from `icons.js`) and, where there is room, the written name.

| Category (English UI) | Spanish UI | Symbol | Variable | Color | Meaning (legend text) |
|---|---|---|---|---|---|
| Brilliant | Brillante | !! | `--cls-brilliant` | `#26c2a3` | A good piece sacrifice. |
| Great | Genial | ! | `--cls-great` | `#5c8bb0` | The only good move, or the one that changes the result. |
| Best | Mejor | ★ | `--cls-best` | `#81b64c` | The move the engine picks. |
| Excellent | Excelente | thumbs up | `--cls-excellent` | `#96bc4b` | Almost as good as the best. |
| Good | Bien | ✓ | `--cls-good` | `#96af8b` | Does not make your position worse. |
| Book | Libro | book | `--cls-book` | `#a88865` | Known opening theory. |
| Inaccuracy | Imprecisión | ?! | `--cls-inaccuracy` | `#f7c631` | A bit worse than the best. |
| Mistake | Error | ? | `--cls-mistake` | `#ffa459` | Clearly worse. |
| Miss | Omisión | ✗ | `--cls-miss` | `#ff7769` | You did not take advantage of an opponent's mistake. |
| Blunder | Error grave | ?? | `--cls-blunder` | `#fa412d` | Much worse: loses material or the game. |

Rules:

- **The white symbol has a thin dark outline**, like the board coordinates. Without it, white on Inaccuracy yellow gives 1.61:1 and on Excellent green 2.19:1, and the symbol — which is what tells the categories apart without color — gets lost. This was found while writing this document; the audit does not mention it.
- **Dark theme:** every icon has at least 4.26:1 against `--panel`, above the 3:1 required for graphics.
- **Light theme:** the colors stay the same (they are what users recognize), but 7 of the 10 fall below 3:1 on white (Inaccuracy yellow is 1.61:1). So in the light theme each icon gets a 1 px ring in `--cls-ring` (`#5f5a54`, 6.82:1 on white, 6.11:1 on `--panel-2`). In the dark theme `--cls-ring` is transparent.
- **Counts and texts use `--text`**: color stays only in the icon. "Great" and "Blunder" as text do not reach 4.5:1 [A2.8-1].
- **In the chart**, the points for Brilliant, Great, Mistake, Miss and Blunder are drawn with the miniature icon (14 px), not a colored dot.
- The pairs that are hard for red-green color blindness (Best and Blunder, Excellent and Inaccuracy) are told apart by their symbol (★ versus ??) and by lightness. This is checked with Chrome DevTools' color-blindness emulation [conv §5].
- There is an accessible legend ("What does each category mean?") in the summary and in each badge's tooltip [A14.5].

### 3.6 Arrows and marks on the board

Each arrow color means one thing across the whole app. If two kinds of arrow are shown at once, the engine card or the comment card shows a one-line legend [A2.1-2, P14; conv §2].

| Meaning | chessground brush | Style | When it appears |
|---|---|---|---|
| Best move | `green` (#15781B) | Opaque, thick | Comment on a mistake, solution, third hint |
| Opponent's reply or threat | `red` (#882020) | Opaque, thinner, always with a text that names it | Comment on a mistake ("what punishes you"), "Show threat" button |
| Engine lines | `paleBlue` (1st), `paleGrey` (2nd and 3rd) | Translucent, thin | Only with the engine on and "Engine arrows" enabled |
| Your drawings (right click) | `yellow` (#e68f00, orange) | Opaque | When the user draws; erased on the next move |
| Hint piece | `green` circle | Circle on the piece | Second hint in Practice and against a bot |

- Green and red are chess.com's: green is "do this" and red is "danger" [chesscom §1, §4]. The threat is also told apart by thickness and by its text, for people who cannot tell red from green.
- **The user's drawings are never green**, so they are not confused with the best move (today right click draws in green by default). With Ctrl or Alt they can use other colors, as in Lichess [conv §2].
- **In the review** only the green arrow appears. The engine's arrows are behind the "Engine arrows" switch, off by default [A2.1-2].
- **In the starting position and in free analysis** the engine draws no arrows until the user turns it on [A3].
- How the arrows read on each board color is in §4.1.

## 4. Board

| Aspect | Decision | Why |
|---|---|---|
| Board color | **Blue** by default (§4.1), with cburnett pieces as today. Brown and Green are available in Settings › Board. | Owner's decision. Blue gives the black pieces more contrast than brown and keeps arrows and highlights readable. Brown (the current board) stays one click away (Guide, rule 8). |
| Theme contrast | Black pieces stand out on dark squares, knight and bishop are not confused with the pawn, and highlights do not hide the pieces | SparkChess checklist [conv §1]; measured in §4.1 |
| Coordinates | Inside the board, **lowercase** (a–h, 1–8), white with a black outline | Chess convention [A2.1-4]; chessground and Lichess put them inside by default [lichess §3] |
| Coordinates on every square | Option in Settings › Board, off by default | Helps learn square names [lichess §3] |
| Last move | Soft yellow-green tint (the current one) | Convention; a strong highlight is annoying [conv §1] |
| Legal destinations | Dot on empty squares and a ring on pieces that can be captured | chessground convention [conv §1] |
| Check | Red glow on the king **and** the word "Check" in the status line and in the screen-reader announcement | Color cannot be the only signal |
| Category badge | Icon in the top-right corner of the destination square | Already exists and works [A2.1] |
| Moving pieces | Click-click **and** drag, always both | Lichess and chessground do this by default, and clicking is the alternative to dragging (WCAG 2.5.7) [conv §1] |
| Promotion | 4-piece picker over the square, with the queen closest | Convention [conv §1]; no auto-queen |
| Piece animation | 200 ms (`--dur-med`) with the standard curve; 0 with "reduce motion" or with "Piece animation" off | chessground's value [conv §1] within the guide's range |
| Celebrations | None by default. If added (for example on mastering an exercise), they last 300 ms at most and have a switch | GUIA.md › *Cuándo la "chispa" ayuda* ("when the spark helps"); chess.com got complaints for not letting people turn them off [chesscom §5, §8 lesson 4] |
| Sounds | Move, capture and check, while playing and practicing; off by default, with a switch and a volume (§4.3) | Owner's decision; [chesscom §3, §5; conv §1] |
| Orientation | The user's side at the bottom; F flips the board; the evaluation bar flips with it | Convention [conv §2] |
| Size | The board takes the full available height. Pieces are never smaller than 56 px (a board of about 450 px) | Content is the star (GUIA.md › *YouTube*) |

### 4.1 Board colors

The installed chessground package (9.2.1) only ships the brown board (`node_modules/chessground/assets/chessground.brown.css`, alongside `chessground.base.css` and the `chessground.cburnett.css` pieces); there is no blue or green file in it. So the app defines all three boards itself: the six square colors are variables in `app.css` (`--board-blue-light`, `--board-blue-dark`…, the same in both themes), the board is drawn with a CSS gradient from them, and `data-board` on the root picks one (Settings › Board). `test/contrast.test.js` checks the values below. The colors are the ones players already know from Lichess (blue) and chess.com (green).

| Board | Light squares | Dark squares | Origin |
|---|---|---|---|
| **Blue (default)** | `#dee3e6` | `#8ca2ad` | Lichess "blue" board |
| Brown | `#f0d9b5` | `#b58863` | `chessground.brown.css` (today's board) |
| Green | `#eeeed2` | `#769656` | chess.com "green" board |

**Pieces (cburnett: black pieces are black with white details; white pieces are white with a black outline).**

| Check | Blue | Brown | Green |
|---|---|---|---|
| Black piece on a dark square | **7.89:1** | 6.67:1 | 6.27:1 |
| Black outline of a white piece on a light square | 16.24:1 | 15.30:1 | 17.80:1 |
| Light square vs dark square | 2.06:1 | 2.29:1 | 2.84:1 |

**Highlights** (the same chessground values on every board; the blended color is what the eye sees):

| Highlight | On blue light / dark square | Black piece on it |
|---|---|---|
| Last move, `rgba(155,199,0,.41)` | `#c3d888` / `#92b166` | 13.50:1 / 8.70:1 |
| Selected piece, `rgba(20,85,30,.5)` | `#799c82` / `#507c66` | 6.89:1 / 4.42:1 |

The last-move tint changes the square's **hue** (blue to yellow-green) more than its lightness (1.1–1.2:1, the same as on brown today). That is intended: a strong highlight would hide the pieces [conv §1]. On blue the hue change is larger than on brown, so the last move is easier to spot.

**Arrows** (luminance contrast of the arrow against the square it crosses; arrows always cross both colors):

| Arrow | Blue light / dark | Brown light / dark |
|---|---|---|
| Best move (green) | 4.35 / 2.11 | 4.10 / 1.79 |
| Threat (red) | 7.14 / 3.47 | 6.73 / 2.93 |
| Engine line (paleBlue) | 2.18 / 1.81 | 2.18 / 1.78 |
| Your drawings (orange) | 1.96 / 1.05 | 1.84 / 1.24 |

Blue is equal to or better than brown for every arrow that carries meaning. The orange of the user's own drawings has almost the same lightness as the dark blue square, but orange and blue are opposite hues and stay distinct even for red-green color blindness; drawings are the user's own notes, not information the app gives. The engine arrows are translucent on purpose (they are secondary); this is checked with screenshots on all three boards when the blue board is introduced.

### 4.2 Evaluation bar

- It sits to the left of the board. White grows from White's side and the bar flips with the board.
- The label is 12 px and shows the advantage without a sign at the end of the side that is winning ("1.5" in English, "1,5" in Spanish). Mate is written "M3", not "#3" or "#-3" [A2.1-3].
- The tooltip and accessible name say the full sentence: "White's advantage: +1.5 (about one and a half pawns)" / "Ventaja de las blancas: +1,5 (un peón y medio, más o menos)".
- It is hidden when playing a bot and in Practice, but **keeps its space**, so the board does not jump.

### 4.3 Sounds

| Rule | Decision |
|---|---|
| Which sounds | Three: **move**, **capture** and **check**. Castling and promotion use the move sound. One sound per move, by priority: check, then capture, then move. |
| When | When playing (against a bot or in your own games on the Play tab), in Practice, and when you try a move yourself during a guided-review Retry. Both your moves and the opponent's replies. |
| Never | When stepping through a game (arrows, mouse wheel, clicking the move list or the chart), when importing or analyzing, for engine lines, at startup, or for errors. Sound marks a move just made on the board, not navigation. |
| Length and volume | Short (500 ms or less) and soft: they repeat on every move, so they must not tire. Low tones (250–500 Hz) with no bright overtones and a gentle start, never a click or a high note. 100% plays at three quarters of the 1.15.0 level (the owner found that one too loud and too sharp, and half of it too quiet). A new sound cuts the previous one; they never pile up. |
| Switch and volume | Settings › General › Sounds, **off by default** (owner's decision in 1.16.0: they are turned on by whoever wants them), and Sound volume: **100%** · 75% · 50% · 25%. Both apply instantly. |
| Visual equivalent | Always: the piece moves, the capture removes a piece, check shows the red glow and the word "Check" (§9). Nothing is communicated only by sound. |
| Files | Bundled with the app (no download), in a free license compatible with GPL-3.0; the source and license are noted in the README. They are synthesized by `scripts/make-sounds.mjs` (a low felt tock, the same twice, two round notes rising a third), so they are part of the project under GPL-3.0. |

There are no sounds for right or wrong answers, game end or celebrations. These could be added later with the same switch.

## 5. Screens

### 5.1 Common structure

```
┌ Title bar (48 px) ───────────────────────────────────────────────────────────────┐
│ [History]  Chess Helper   Game · Play · Practice   ● Engine ready  [Settings]  [Contact]  ⤓  _ □ ✕ │
├───────────────────────────────────────────────┬──────────────────────────────────┤
│ top player · clock                             │ Card panel                       │
│ ▌ ┌──────────── board ──────────────┐          │ (most important card on top)     │
│ ▌ │                                  │          │                                  │
│ ▌ └──────────────────────────────────┘          │                                  │
│ bottom player · clock                          │                                  │
│ [⏮] [◀] [▶] [⏭] [flip]                         │                                  │
└───────────────────────────────────────────────┴──────────────────────────────────┘
```

- **Board on the left and panel on the right, always.** This is the spatial memory to keep (audit, "What is worth keeping").
- **Tabs:** Game · Play · Practice (Spanish: Partida · Jugar · Practicar). "Play" replaces the old "Nueva partida" tab in the same place, because it holds both the board editor and the bots [A14.5].
- The title bar follows the guide (GUIA.md › *Barra de título* — "title bar"), at 48 px because it has tabs [A1.4]. The engine status is one word ("Engine ready", "Analyzing", "Paused", "Offline") and the technical details go in the tooltip and in Settings [A1.1, A1.6]. The CPU limit leaves the title bar and moves to Settings › Performance [A1.2].
- **One main (green) action per screen** [conv §7].
- **Text length:** Spanish text is often 20–30 % longer than English. Buttons, tabs and labels have no fixed widths and are checked in both languages (§7).

**Window widths** (the window's minimum width is 900 px):

| Width | Layout |
|---|---|
| ≥ 1280 px | Two columns; 380–420 px panel |
| 900–1279 px (includes half screen on a 1920 px monitor, about 960 px) | **Two columns**; 300–340 px panel; the board shrinks. At 960 px the board is about 560 px |
| < 900 px (browser mode only) | One column; the panel goes below the board |

Today, below 1000 px, the whole analysis drops below the board and forces scrolling [A14.4, P10]. That is why the panel orders its cards so that what is being read (the move comment) stays at the top and the main content needs no scrolling.

### 5.2 Game: analysis

For imported games, finished games and free analysis.

Panel order, top to bottom:

1. **Game header.** For an imported game it is a read-only line, for example "Imported from chess.com · yourname (White) vs opponent · 10 min", and it replaces the two "You / You" selectors [A2.2-1, P7]. In free analysis it is titled "Free analysis" [A3].
2. **Analysis.** Before analyzing it shows the "Analyze" button with the chosen quality ("Analysis: normal") and, during analysis, the progress bar with an estimate and "Cancel" [A2.4-2, A2.4-4]. Afterwards it becomes the **compact summary**: each side's accuracy, the count of key moments and the main button "Review key moments (N)". The summary takes the place where the user already looked for "Analyze", so nothing moves [chesscom §1, §8 lesson 1].
3. **Mode notice**, if any, with its button inside: "You are viewing move 7 · [Go to end]" or "You are in a variation · [Back to the game]" [A2.2-2].
4. **Move comment**: a title with an icon ("7… Qxe6 is a blunder"), the cause in one sentence, the best move with its reason, and "Show line" as a secondary button [A2.5].
5. **Advantage chart**, at least 100 px tall [A2.6-1, P4].
6. **Move list.**
7. **Engine**: a collapsible card with the switch, the lines and "Engine arrows". Technical options go to Settings [A2.3-1].
8. **Full summary** (table by category), opened from the compact one with "See full summary".

### 5.3 Guided review ("Review key moments")

It follows Lichess's "Learn from your mistakes" loop combined with chess.com's "key moments": the review walks through the important moments of **both players**, in game order [lichess §1; chesscom §1]. The review card takes the place of the comment and has a header "Review · 2 of 9" with "Exit review".

**Which moves are key moments**

| Kind of moment | Categories | What the card offers |
|---|---|---|
| Your mistake | Mistake, Miss, Blunder by you | The explanation, then **Retry** (find a better move), Show best, Next |
| Opponent's mistake | Mistake, Miss, Blunder by the opponent | What they should have played and why; if you then failed to punish it, the card says so and links to that move. Show line, Next |
| Great move | Brilliant or Great by either player | Why it was the right move ("the only move that keeps the advantage"). Show line, Next |

- Inaccuracies are not key moments (there are too many of them and they distract from what matters). An optional chip to include them is an open question in the plan.
- The header has two chips: **All** (default) · **Only my mistakes**, for people who want to go straight to practice.
- The compact summary shows the breakdown under the button: "Your mistakes 3 · Opponent's mistakes 4 · Great moves 2".
- **Whose side is "yours":** the side whose name matches the user's chess.com/Lichess name, or the side marked "You". If the app cannot tell (for example a game between two other players), the texts say "White"/"Black" and Retry is offered for both sides' mistakes.

**States of a Retry (your mistakes only)**

| State | Text | Actions |
|---|---|---|
| Explained | (category icon) "You played 18… Qxe6, a blunder: your queen was left undefended." | **Retry** (main) · Show best · Next |
| Searching | (king icon of the side) "Find a better move for Black." | Hint · Show best · Skip |
| Checking | "Checking your move…" with a progress bar | — |
| Wrong | ✗ "You can do better. Try another move." | Hint · Show best · Skip |
| Right | ✓ "Well played!" and why it was better | **Next** (main) |
| Solution shown | "The best was Nf3", with the green arrow and the explanation | **Next** |
| Left the review | "You left the review" | Back to the review |
| End | "Review finished: you found 3 of 5 of your mistakes." or "No key moments in this game." | Repeat · Practice these mistakes · Back to the game |

- **Any move almost as good as the best is accepted**, not only the engine's: Lichess accepts losses of less than 4 % winning chance, and Practice already does this [lichess §1].
- **Retrying is optional.** "Show best" and "Next" are always visible for people who want to go fast, because forcing users to solve annoyed people on chess.com [chesscom §3, §8].
- While searching: no evaluation bar, no arrows, no lines, and L does not turn the engine on (principle 1).
- The wrong move the user tries is removed afterwards, so the game is not cluttered [lichess §1].
- Opponent's mistakes and great moves never hide anything: there is nothing to guess, so the best move and its arrow are shown right away.

### 5.4 Playing a bot

- In the player labels: the bot's avatar (an illustration or an initial in a circle, not an emoji [A4.3]), its name and a level in words: Beginner (400–700), Intermediate (1000–1350), Advanced (1650–1950), Master (2250 or more) [chesscom §4; A4.4].
- In the panel: the turn status ("Your move", "Clara is thinking…"), announced to screen readers, and Hint · Undo · Resign with icon and text.
- The engine and analysis cards collapse to one line while playing: "Engine off while you play · Turn on" [A4.5]. Turning it on is the user's choice and stays visible.
- **Two-step hint**, as in Practice: first the idea in text (with the same logic as `explain.js`), then the piece marked with a green circle. "Hint" behaves the same across the app [A4.2, A14.5].
- **Resign acts at once** and shows "You resigned · Undo" (Guide, rule 5) [A4.1].
- Sounds for move, capture and check (§4.3).
- When the game ends: a result card ("You won · checkmate"), the main button "Analyze the game" and "Play again".

### 5.5 Play (board editor and bots)

The tab is called **Play** (Spanish: **Jugar**). It keeps the structure that works: numbered steps ("1 Set up the board", "2 Who plays each side?") and a single large main button, "Start game" [A5].

- The piece palette is made of **buttons** with accessible names ("Place white queen") and can be used with the keyboard [A5.5].
- The "Move" and "Eraser" tools use SVG icons, and their active state is an accent border, not a green fill, so they do not compete with "Start game" [A5.3].
- The piece counter appears only near Stockfish's limit [A5.1]. Problems are explained in one sentence with the fix ("Remove 7 white pieces to be able to play") and the detail is behind "Why?" [A5.2; conv §6].
- A disabled "Start game" looks neutral (not a faded green) and the reason appears next to it [A5.4].
- Below the board, instead of the navigation controls, go the editor actions (Flip, Starting position, Clear), without gaps [A5.7].

### 5.6 Practice

- Header: "Due today: 6 · Mastered: 12", plus the filters as chips (All · Checkmate · Win material · Defend · Convert advantages).
- Spaced repetition: a solved exercise comes back in 1 day, then 3 days, 1 week, 2 weeks and 1 month (mastered); a failed one goes back to the start and comes back the same day. When nothing is left for the day, the card says when the next review is and offers "Keep practicing".
- Convert advantages: from the last position of a game you did not win where you were winning (+3), you play on against a bot at your opponent's level; it is passed by winning or by keeping the advantage for 10 moves, and the card says after each move how it is going, in words.
- Exercise card: where it comes from ("From your game on May 12, 2025 · move 34"), the task ("You play Black. Find the best move.") and the answer inline, with ✓/✗ and text, without blaming the user [A6].
- Buttons: Hint (secondary) · Show solution (secondary) · **Next** (main, only once solved). Skip is a secondary button with an icon: as a tertiary button it looked like loose text (owner, 1.14) [A6.5].
- "Open the game at this move" is a secondary button, not a link [A6.4].
- The evaluation bar is hidden but keeps its space; flipping the board is still available [A6.7].
- Sounds for move, capture and check (§4.3).
- When solved, the message speaks from the user's side and in words: "With that move you are still winning, but there is no mate any more", never "+10.2" [A6.1].

### 5.7 History

- A side panel on the left, 360 px wide, with a scrim behind it. When closed it is `inert` and cannot receive focus [A7.1, P2].
- It opens with "History" or H, and Ctrl+F opens it with the search box focused. Esc closes it and returns focus to the button [A7.2, A7.3].
- Each row is a button that opens the game and shows the title, the opponent, the result from the user's side (Win · Loss · Draw, with an icon), the accuracy or "Not analyzed", and the date [A7.5, A7.8]. Rename and delete are 32×32 icon buttons with accessible names [A7.6].
- **Delete acts at once**: "Game deleted · Undo", and the game can be recovered for 30 days [A7.4, P6].
- When empty: "Your games are saved here" and the [Import games] button [A7.7].

### 5.8 Import

- A native dialog with an 8 px radius (GUIA.md › *Forma* — "shape") and tabs chess.com · Lichess · PGN file · Text (PGN or FEN).
- The username field has a visible label. Errors appear below the field and suggest a fix ("We couldn't find 'x' on chess.com. Check the spelling, without @") [A8.2, A8.3].
- **An invalid PGN does not close the dialog**: the error appears below the text area with a hint [A8.1, P3].
- Results are button rows with Win · Loss · Draw (text plus a colored border), plus "Import all (N)" [A8.5].
- Analyzing several games uses the existing floating bar, with "About 3 min left" and "Stop" as a secondary button [A10].

### 5.9 Settings

A page with categories, a search box at the top and instant changes (GUIA.md › *Ajustes como página que se busca y enseña* — "settings as a page you search and that teaches"). It opens with the "Settings" button in the title bar or with Ctrl+,. Every option applies at once (no Save button) and has "Reset".

| Category | Option | Choices (default in bold) |
|---|---|---|
| **General** | Language | **English** · Español. Changes the whole interface instantly, including the move letters. Only the interface: saved games, PGN files and names are not translated. |
| | Theme | **Dark** · Light · Follow Windows |
| | Sounds | On · **Off** (move, capture and check while playing and practicing) |
| | Sound volume | **100%** · 75% · 50% · 25% (100% is already soft) |
| **Board** | Board color | **Blue** · Brown · Green, shown as small board previews |
| | Move notation | **Letters** (Ng5 in English, Cg5 in Spanish) · Figurines (♞g5), with a live example |
| | Coordinates on every square | On · **Off** |
| | Piece animation | **On** · Off (always off when "Reduce motion" is on) |
| **Analysis** | Analysis quality | Fast · **Normal** · Deep, with how long each takes |
| | Engine lines | 1 · 2 · **3** · 5 |
| | Engine depth (live engine) | 24 · **30** · 40 · Unlimited, with one sentence on what depth means |
| | Engine arrows | On · **Off** |
| **Performance** | Maximum processor use | 50 % · **75 %** · 90 %. Moved here from the title bar. This is the one place where threads and memory are explained, one sentence each, as Lichess does [lichess §1]. |
| **Accessibility** | Reduce motion | **Follow Windows** · On · Off |
| | Single-key shortcuts (F, H, L, X) | **On** · Off (WCAG 2.1.4, for voice-control users) |
| **About** | — | Version, check for updates, open the logs folder, copy diagnostic information |

## 6. Components

The general parts (buttons, fields, menus, dialogs, toasts) follow the guide. Only what is specific to this app goes here.

| Component | Use in Chess Helper | Own rules |
|---|---|---|
| Card | Each panel block | `--panel`, `--radius-card`, no shadow; never shrinks to 0 height (`flex-shrink: 0`) [A2.6-1] |
| Main button | One action per screen: Analyze, Review key moments, Start game, Next, Retry | Green with `--on-accent`; when disabled it looks neutral |
| Secondary button | Hint, Show line, Show solution, Stop | `--panel-2` fill with `--control-border`; at least 32 px tall |
| Tertiary button | Skip, Copy PGN | No fill, `--text-2` text; at least 28 px tall [A13] |
| Icon button | Navigation, flip, rename, delete, close | 32×32, 20 px SVG icon, `aria-label` and the shortcut in the tooltip |
| Chip | Practice filters, review filter | Pill; active with accent fill and `--on-accent` |
| Switch | Engine, engine arrows, Settings options | Accessible name; off state with a `--control-border` border; applies instantly |
| Inline notice | Variation mode, editor problems, Practice answer, form errors | One component with 4 types (info, success, warning, error), always with icon and text [A14.7] |
| Persistent banner | Errors with no field of origin (saving, reading a file, engine error) | Stays until the user closes it; "Details" for the technical text |
| Toast | Confirmations only: "PGN copied", "Game deleted · Undo" | Top right, never covering the board navigation; pauses under the pointer; `aria-live` [A9] |
| Contact button | Top right, labeled "Contact"; opens the GitHub issues page in the browser. A plain link, not a menu (the Help menu was removed in 1.17.0: its items live in Settings). The update arrow appears to its right and moves it left | Owner's decision |
| Evaluation bar | Advantage in the position | See §4.2 |
| Move list | Game and variations | Two columns (number, White, Black); each move is a focusable button; category icon on the right; time column at 12 px [A2.7]; notation per §7.4 |
| Engine line | Engine card | Evaluation + clickable moves at least 24 px tall [A2.3-3] |
| Advantage chart | Below the comment | Light area on top = White's advantage; visible "Advantage" label; the move list is its keyboard alternative [A2.6-2; conv §2] |
| Player label | Above and below the board | Piece icon (white or black king) instead of the circle that looks like a radio button; name, Elo, accuracy and clock [A2.1-1] |
| Clock | Imported games with time | Amber when low and red when critical, always with the seconds visible |
| Category badge | Board, list, comment, summary | Icon from `icons.js` with an outlined symbol and, in the light theme, a ring (§3.5) |
| Analysis progress | Analysis of one game and of several | Bar with estimate and Cancel from 10 s (Guide, rule 4) |
| Empty state | Move list, history, Practice | Headline + one sentence + main button [A3, A6.3, A7.7, P13] |
| "Start here" | Top of Game, only while there is no saved game and the board is empty | Headline, one sentence and [Import my games] (main) · [Play a bot] · [Set up a position]; the analysis and moves cards wait until there is something to show [A3] |
| "What's new" card | Top of Game, once after an update | Title with the version, a short list (texts in `public/locales/<lang>/news.json`, one entry per version) and a close button; a version without notes shows nothing [A1.7] |
| One-time tip | Game panel, above the chart | One line with a lightbulb and "Got it"; at most one per session; it goes for good when closed or when the user does what it says [A12] |
| Board preview | Settings › Board color | A 4×4 mini board in each color, as a radio button with the color's name |

**Icons:** a single SVG family (Lucide, 2 px stroke) for everything except the categories, replacing today's Unicode characters and emojis [A14.6, P9]. The category icons stay custom. The logo becomes an SVG [A1.5].

## 7. Language

### 7.1 Two interface languages

- **English is the default.** Spanish is chosen in Settings › General › Language and applies instantly, without restarting. The choice is remembered. (Which language people who already use the app see after the update is still open: see the plan's "Still open" section.)
- **The language setting applies to the interface only:** texts, number and date formats, and the piece letters in moves. Saved games, player names, PGN/FEN files and logs are not translated.
- **Everything else is English only:** code, identifiers, file and folder names, comments, documents, tests and commit messages.
- **All interface text lives in two catalogs** (one per language). No text is written directly in the code. English is the source; the Spanish catalog starts from today's Spanish texts.
- **Every screen is designed for the longer language.** Spanish is often 20–30 % longer; no fixed widths, and every screen is checked in both languages.
- The page's `lang` attribute follows the language, so screen readers pronounce it correctly.
- **Opening names** come from Lichess's opening database, which is in English. The English UI shows them without the ECO code ("Sicilian Defense: Najdorf Variation"). The Spanish UI translates the common family names ("Defensa siciliana: variante Najdorf") and falls back to the English name when there is no translation [A2.8-3].

### 7.2 Tone

| | English | Spanish |
|---|---|---|
| Address | "you", direct and friendly | "tú" |
| Buttons | Start with a verb: "Analyze", "Show best", "Import games" | Infinitive: "Analizar", "Ver la mejor", "Importar partidas" |
| Capitals | Sentence case: only the first word ("Review key moments") | Same: only the first word ("Repasar momentos clave") |
| Spelling | US English (analyze, color) | Neutral Spanish |

(GUIA.md › *Las palabras también son diseño* — "words are design too".)

### 7.3 Glossary

English is the term in the English UI; Spanish is the term in the Spanish UI.

| English | Spanish | Avoid | Note |
|---|---|---|---|
| game | partida | match, juego | |
| move | jugada | turn, half-move, ply; movimiento, turno, media jugada | "12. Nf3 Nc6" are two moves: White's 12th and Black's 12th |
| position | posición | | |
| White / Black | blancas / negras | the white side; blanco / negro, bando | Capitalized in English: "You play Black" / "Juegas con negras" |
| king, queen, rook, bishop, knight, pawn | rey, dama, torre, alfil, caballo, peón | reina | |
| check, checkmate, draw, resign | jaque, mate, tablas, rendirse | abandonar | "Checkmate" in buttons and results, "mate" in sentences ("mate in 3"). Result: "Black wins (resignation)" / "Ganan las negras (abandono)" |
| castle kingside / queenside, en passant, promote | enroque corto / largo, captura al paso, coronar | promoción | |
| undefended | sin defensa | hanging; colgada, colgando | "Your knight on f3 was left undefended" / "Tu caballo de f3 quedó sin defensa" |
| fork | ataque doble | double attack; horquilla, fork | Each language uses its own common term |
| threat | amenaza | | What the opponent would do if it were their turn |
| advantage | ventaja | evaluation; evaluación (in user texts) | "Evaluation" only in Settings and tooltips |
| engine | motor | Stockfish (as a common noun), AI; engine (in Spanish) | "Stockfish" only as a proper name in About |
| line | línea | PV, principal variation, multipv; variante principal | A sequence of moves the engine suggests |
| variation | variante | branch, sideline; rama, sublínea | Moves you try outside the game |
| analyze / analysis | analizar / análisis | review (for engine work); revisar, revisión | What the engine does [A14.5] |
| review | repasar / repaso | game review (for engine work); revisar, retry | What the user does with an analyzed game |
| key moment | momento clave | | A move shown in the review (§5.3) |
| retry | reintentar | try again (as a button) | Looking for a better move after one of your mistakes |
| accuracy | precisión | ACPL | |
| import | importar | load, fetch; cargar, traer | [A14.5] |
| exercise | ejercicio | puzzle, problem; puzzle, problema | In Practice; they come from your own games |
| hint / show solution | pista / ver solución | help, answer; ayuda, respuesta | "Hint" works the same across the app |
| history | historial | library, archive; biblioteca, archivo | |
| opening | apertura | | Without ECO code (§7.1) |
| bot | bot | computer, AI; computadora, IA | |
| Elo | Elo | rating; puntuación | Always with a level in words |
| PGN, FEN | PGN, FEN | | Only in Import and More options, with an explanation |
| Settings | Ajustes | Options, Preferences; Opciones, Configuración | |
| Play (tab) | Jugar | New game; Nueva partida | |
| Practice (tab) | Practicar | Training, Puzzles | |

**Category names** are fixed in both languages (§3.5): Brilliant / Brillante, Great / Genial, Best / Mejor, Excellent / Excelente, Good / Bien, Book / Libro, Inaccuracy / Imprecisión, Mistake / Error, Miss / Omisión, Blunder / Error grave. As a standalone label they are capitalized ("Blunder", "Error grave"); inside a sentence they are lowercase ("is a blunder", "es un error grave").

**Levels and results:** Beginner / Principiante, Intermediate / Intermedio, Advanced / Avanzado, Master / Maestro. Win / Victoria, Loss / Derrota, Draw / Tablas.

### 7.4 Move notation

| Setting | English UI | Spanish UI |
|---|---|---|
| **Letters** (default) | K Q R B N: "Ng5", "Qxe6", "e8=Q+" | R D T A C: "Cg5", "Dxe6", "e8=D+" |
| **Figurines** | ♞g5, ♛xe6, e8=♛+ | Same as English (figurines have no language) |

Rules:

- Pawns have no letter in either language ("e4", "exd5"). Castling is "O-O" and "O-O-O" in both.
- **Only the piece letter changes**, never the square: "Bb5" becomes "Ab5", not "Aa5".
- Letters follow the interface language automatically; the Settings option only chooses between letters and figurines.
- **Figurines** are drawn as small SVGs from the board's own piece set (cburnett), at the size of the text and in the text color, the same shape for both sides (the column already says who moved). For copying and for screen readers they carry the letter of the interface language.
- Notation applies to the move list, engine lines, comments, the review and Practice.
- **PGN and FEN** are always imported, exported and copied in standard English notation, whatever the language or the notation setting.
- The "Type your move" field accepts both languages' letters (§9).

### 7.5 Numbers and formats

Everything is formatted by one function that uses `Intl.NumberFormat` and `Intl.DateTimeFormat` with the interface language, and replaces the hyphen with the minus sign. Today the period and comma are mixed [A2.1-5].

| Data | Format | English | Spanish |
|---|---|---|---|
| Decimals | Locale separator | 77.1 | 77,1 |
| Negative sign | Typographic minus (−) in both | −1.5 | −1,5 |
| Evaluation | Sign and one decimal | +1.5 · −0.3 · 0.0 | +1,5 · −0,3 · 0,0 |
| Mate | M and number | M3 (in text: "mate in 3") | M3 (in text: "mate en 3") |
| Accuracy | One decimal, no % | Accuracy 77.1 | Precisión 77,1 |
| Percentages | Locale rule | 75% | 75 % |
| Elo and years | No thousands separator | 1500 · 2024 | 1500 · 2024 |
| Thousands from 5 digits | Locale separator | 12,500 games | 12.500 partidas |
| Clock | m:ss (h:mm:ss if needed); tenths below 10 s | 4:05 · 0:08.5 | 4:05 · 0:08,5 |
| Time per move | s or min | 8.5 s · 45 s · 1 min 5 s | 8,5 s · 45 s · 1 min 5 s |
| Date | Locale order, short month | May 12, 2025 · today · yesterday | 12 may 2025 · hoy · ayer |
| Move number | "12." for White, "12…" for Black | 12… Nxe4 | 12… Cxe4 |

### 7.6 Evaluations from the player's side

- **Numbers follow the universal convention**: positive = White's advantage. This applies to the evaluation bar and engine lines, where people who know other apps expect it [conv §2].
- **Every text addressed to the user speaks from their side and in words**: comments, Practice, the review and the summary. If a number is added, it goes in parentheses and from their side.

| For the player | English | Spanish |
|---|---|---|
| between −0.5 and +0.5 | equal | igualada |
| +0.5 to +1.5 / −0.5 to −1.5 | slightly better / slightly worse | un poco mejor / un poco peor |
| +1.5 to +3 / −1.5 to −3 | clearly better / clearly worse | ventaja clara / desventaja clara |
| above +3 / below −3 | winning / losing | ganando / perdiendo |
| mate for / against | you have mate in N / you can be mated in N | tienes mate en N / te pueden dar mate en N |

Example: "You go from equal to losing (−10)" / "Pasas de igualada a perdiendo (−10)". The thresholds are a starting point and are adjusted with testing. They match the way `explain.js` already speaks.

### 7.7 Microcopy

- **Grammar per language** is handled by small helper functions, not by hand in each text:
  - Spanish: contractions "del caballo" and "al rey", never "de el" or "a el" [A2.5-1]; pieces carry their article and gender ("el caballo", "la dama").
  - English: "a" or "an" by sound ("an f-pawn", "a knight").
- **Comment title:** move + category ("7… Qxe6 is a blunder"). **Cause:** one concrete sentence with pieces and squares ("Your knight on f3 was left undefended"). **Best move:** "The best was Nf3: it wins the bishop on g5."
- **Actions named after the tactic** when possible: "Show the fork", "Show the mate" rather than a generic "Show line" [chesscom §1].
- **Result** always in words: "0-1 · Black wins (resignation)" [A2.7-3].
- **Practice and review texts**: short, imperative, with at most two actions per state [lichess §1, §2].

## 8. Keyboard shortcuts

Shortcuts appear in each button's tooltip ("Flip board (F)") and in a shortcut sheet (GUIA.md › *Navegación, atajos y paleta de comandos* — "navigation, shortcuts and command palette"). None work while typing in a text field. **The keys are the same in both languages**, so help texts and screenshots match.

| Key | Action | Status | Reference |
|---|---|---|---|
| ← / → | Previous / next move | Exists | Lichess and chess.com |
| ↑ / ↓ | Go to start / end | Exists | Keeps what users learned (in Lichess ↑↓ switch variations) |
| Home / End | Go to start / end | Exists | Lichess |
| Wheel over the board | Previous / next move | Exists | |
| F | Flip the board | Exists | Lichess |
| H | Open or close the history | Exists | Without `preventDefault` it currently types an "h" in the search box [A7.3] |
| Ctrl+F | Search the history | Exists | Guide |
| Ctrl+Z | Undo the last move in your games, or undo the last deletion while its notice is shown | Exists | Guide |
| L | Turn the engine on or off | Exists | Lichess; disabled while searching in the review and in Practice |
| X | Show the opponent's threat | Exists | Lichess; optional aid |
| Enter | Next (review and Practice, when the button is active) | Exists | Requested by Lichess users [lichess §1] |
| Esc | Close the panel, dialog or menu; leave the variation; drop the editor brush | Partial | |
| Ctrl+O | Import from a PGN file | Exists | Desktop convention |
| Ctrl+, | Settings | Exists | Desktop convention |
| ? or Ctrl+/ | Shortcut sheet | Exists | Lichess (?), Discord (Ctrl+/). Detected by the typed character, so it works on Spanish keyboards too; also in Settings › Accessibility (See the shortcuts) |
| Ctrl+= / Ctrl+− / Ctrl+0 | Zoom | Exists | Guide |

**The space bar does not play the engine's move**, unlike Lichess: in an app for learning, revealing the solution with a key that is easy to hit by accident goes against principle 1.

The single-letter shortcuts (F, H, L, X) can be turned off in Settings › Accessibility, as WCAG 2.1.4 asks for voice-control users.

## 9. Board accessibility

The general part (contrast, focus, targets, reduce motion, screen reader) is in the guide (rule 9). This is what is specific to the board:

- **Moving with the keyboard:** a "Your move" field below the board (in the board controls row, with "Threat" and "Describe"; one message line under the row is shared by the three) that accepts English and Spanish letters ("Nf3", "Cf3", "e4", "O-O") in either interface language, and says inline when the move is not legal [conv §5; lichess §5]. It is the keyboard alternative to dragging and clicking. The letter R means rook in English and king (rey) in Spanish: the interface language is tried first, and the field always shows the move in words before it is played ("Knight from g1 to f3"), so the user can see what will happen.
- **Announcing what happens** in a discreet `aria-live` region, in the interface language: each move in words ("Black: knight from c6 to e5, check"), the turn, the exercise answer ("Correct") and the end of the game [lichess §5].
- **Board name:** "Board. White to move." and a "Describe" button ("Describe the position" in its tooltip) that reads the pieces by side. It is the cheap version of Lichess's blind mode; replicating it fully is out of scope [lichess §5].
- **Navigable move list:** each move is a button and the arrow keys move within the list (a single tab stop) [A2.7-2].
- **Never color alone:** check with text, categories with a symbol, results with a word, the clock with seconds, sounds with a visual equivalent.
- **Targets:** editor palette 44×44, board navigation at least 32 px, engine-line moves at least 24 px tall [A13].
- **Windows high contrast (`forced-colors`):** the interface uses system colors, but the board and the category icons keep theirs (`forced-color-adjust: none`), because without them the squares cannot be told apart.
- **Reduce motion:** no piece animation (chessground turns it off below 70 ms [conv §1]), and the history opens instantly. The last-move highlight still says what moved.
- **Size:** the board scales with the window and with zoom (Ctrl+=). Checked at 200 %.

---

*This document describes the target design. What does not exist yet is marked "New" or is in the plan. When a decision in the plan is taken, it is updated here.*
