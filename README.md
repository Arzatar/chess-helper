# Chess Helper

Desktop app for Windows that analyzes your chess games with **Stockfish 19** on your own PC, free and without any paid service. The game review mimics chess.com's: it classifies every move and calculates your accuracy.

## Installation

1. Go to the [latest release](https://github.com/Arzatar/chess-helper/releases/latest) and download **`ChessHelper-Setup-X.Y.Z.exe`**.
2. Open it and follow the installer. It creates shortcuts on the Desktop and in the Start menu.
3. If Windows shows **"Windows protected your PC"**, click **"More info" → "Run anyway"**. It appears because the installer does not have a paid digital signature.

There is nothing else to install: Stockfish is included.

### Language

The app is in **English** by default. To switch to **Spanish** (Español), open **Settings** (the button in the title bar, or Ctrl+,) and choose it under **General › Language**. The change applies at once and is remembered. Saved games and PGN files are not affected. People who already used an earlier, Spanish-only version keep Spanish.

### Updates

The app **updates itself**, like Discord. When it opens, every hour while it stays open, and when you come back to the window or the PC wakes up (at most once every 15 minutes), it looks for a new version and downloads it in the background: usually a small download, because only what changed is fetched. When it is ready, a **green arrow** appears at the top right, next to the minimize and close buttons. Clicking it closes the app, updates it and opens it again. If you do not click it, the update installs silently when you close the app, and the next time you open it, it is up to date. It never forces a restart or interrupts you with questions. You can also check by hand at any moment in **Settings › About → Check for updates**.

## What it does

- **Games**: each side is played by you or by a bot, in any combination — play against a bot, move both sides to study, or watch two bots play (with pause). The bot can be changed in the middle of a game.
- **Set up any board you want**: in the **Play** tab the board is edited directly. Choose a piece and click squares to place it (as many as you like), drag it from the palette, move the ones already there or remove them with the eraser. Start from the initial position, from just the two kings or from the game you are viewing, or paste a FEN. You choose who moves first (and castling rights, in "More options"). Then set each side to "You" or a bot and click **Start game**.
  - **Stockfish's limit**: it only accepts positions that could come from promoting pawns. Besides 1 queen, 2 rooks, 2 bishops and 2 knights, each side can have up to 8 extra pieces, and each pawn left on the board takes one away (for example: king and 9 queens, or 10 knights). The editor keeps count and, if a position cannot be played, says why.
- **History**: every game you play, import or analyze is saved automatically (**☰ History** or the H key). Open it to keep playing or analyzing where you left off, or delete it. To rename it, click the title above the moves (or ✎ in the history) and type. Each game is a single entry even if you analyze it several times or change bots.
- **Analyze as you go**: play a few moves, click "Analyze", keep playing and analyze again — only the new moves are processed.
- **Live analysis**: evaluation, several engine lines, arrows and an evaluation bar. Click any move in a line to explore it as a variation. Against a bot it starts switched off, so you do not see the solution.
- **Import**: bring in your games from chess.com or Lichess with just your username, or paste a PGN or a FEN.
- **Many games at once**: in Import → PGN / FEN, **📂 Open .pgn file…** loads a file with as many games as you like (for example, the one chess.com downloads with your whole archive). They are all saved to the history, sorted by the date they were played and seen from your side, without repeating the ones already there. With **Import and analyze them** they are analyzed one after another while you keep using the app; a bar at the bottom right shows the progress and **Stop** stops it. Whatever is left can be continued later with **★ Analyze the missing ones** in the history.
- **Game review**: classifies each move like chess.com (Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder), calculates each player's accuracy, recognizes the opening and draws an advantage graph. "Show line" shows what should have been played.
- **Review key moments**: once a game is analyzed, the summary shows each side's accuracy, the opening and **Review key moments (N)**. The review walks through the important moves of both players in game order: your mistakes (with **Retry** to find a better move yourself: any move almost as good as the best counts, and the engine stays hidden while you look), your opponent's mistakes (what they should have played, and whether you punished it) and the great and brilliant moves of either side. **Only my mistakes** goes straight to yours; Enter moves on; at the end **Practice these mistakes** opens Practice with that game's exercises. On the board the best move is a green arrow and the reply that punishes a mistake a red one; your own drawings (right click) are orange.
- **Why**: for every inaccuracy, mistake or miss it explains what went wrong and what the best move achieved, with the concrete line: "You leave the knight on g5 undefended: 4...Ng5 5.Bxg5", "Allows mate in 2", "You let your opponent promote a pawn", "The best was R1e7#: mate in 1". The explanations come from the lines Stockfish calculates; when there is no concrete cause (something positional), it says so with the evaluation.
- **Time**: in games imported from chess.com or Lichess that were played with a clock, each player's clock appears next to their name and changes as you step through the moves (orange when low on time, red when in time trouble). The move list shows how long each move took, with a bar. The comment on each move says how much time it used and whether it was played short on time, and the summary counts each player's moves and mistakes made short on time. "Short on time" depends on the time control: with 3 minutes it is 18 seconds or less; with 10 minutes, 1 minute or less.
- **Practice**: the **Practice** tab builds exercises from your own mistakes. They come from your analyzed games, at the positions where there was something concrete (a mate, a piece to win, a double attack, a piece to save or a mate to stop) and something else was played. You move on the board: if you find another equally good move, Stockfish accepts it; in mates the opponent replies and you have to go all the way. There are two hints (what to look for and which piece to move), **Show solution** and **Open the game at this move**. The ones you get wrong come back first and your progress is saved. You can choose the kind: give mate, win material or defend.
- **Bots**: from ~400 Elo up to Stockfish's full strength, or an exact Elo. Includes undo, resign and a hint in steps (what to look for, which piece, the move).
- **Going back**: in your own games, playing something else from an earlier position replaces the continuation; in imported games it opens a variation and the real game is left untouched.
- **Under the board**: **Threat** (or X) draws as a red arrow what your opponent would play if it were their turn, with its name in words. **Your move** lets you play by typing (Nf3, e4, O-O; English or Spanish letters in either language), and says the move in words before you press Enter. **Describe** lists the pieces of each side. Moves just played, the end of a game and the answers in Practice are also read out to screen readers.
- **Sounds**: a short sound for a move, a capture or a check while you play, in Practice and when you retry a mistake; never while you step through a game. They are low and soft, and off by default: Settings › General turns them on and sets their volume.

Shortcuts: ← → to move through the moves, ↑ ↓ (or Home / End) to go to the start or the end, F to flip the board, H for the history, L to turn the engine on or off, X to show the threat, Ctrl+F to search your games, Ctrl+Z to undo, Ctrl+O to open a .pgn file, Ctrl+, for Settings, and the mouse wheel over the board. Press ? (or Ctrl+/, or Settings › Accessibility › See the shortcuts) for the full list. The single-key ones can be turned off in Settings › Accessibility.

**Contact**, at the top right, opens the project's [issues page on GitHub](https://github.com/Arzatar/chess-helper/issues), where you can report a problem or suggest an idea.

**Settings** (Ctrl+,) has the theme (Dark, Light or Follow Windows), sounds and their volume, the board color (Blue, Brown or Green), the move notation (letters of the interface language, or figurines drawn with the board's pieces), the analysis and engine options, the processor limit and About. Every option applies at once and has Reset. Deleting a game or resigning acts at once and shows **Undo**; deleted games stay in a `trash` folder in the data folder for 30 days.

### How close it is to chess.com

chess.com does not publish its accuracy formula, so the app approximates it. With 150 real chess.com games (Elo from ~300 to ~3000), the app's accuracy is on average **~3.5 points** away from chess.com's on games that were not used to tune it. In low-level games the difference can be larger.

## Resource use

The app does not use a fixed amount of CPU: it adapts to what your PC has free.

- Stockfish runs at **low priority**: your games and other programs always come first.
- Every second and a half it measures how much CPU the other programs use and gives Stockfish only what is left, **never going over the cap** (75% by default; it can be changed in Settings › Performance).
- RAM adapts too, and at least 4 GB are always left free.

## If something goes wrong

In **? → Open log folder** (next to the app name, at the top left) there is the file `chess-helper.log` with everything that happened in the last session (and `chess-helper.old.log` with the one before). If the app does not open, the log is in `%APPDATA%\Chess Helper\logs`.

## Development

Requires [Node.js](https://nodejs.org/) 20 or later.

```
npm install
npm run setup     # downloads Stockfish into engine/
npm start         # opens the desktop app
npm run web       # or the same app in the browser (http://localhost:3777)
```

Other commands: `npm test` (unit tests), `npm run e2e` (end-to-end tests), `npm run update-engine` (updates Stockfish), `npm run build-openings` (rebuilds the openings database), `npm run icon` (rebuilds the icon) and `npm run dist` (builds the installer in `dist/`).

Saved games go in `%APPDATA%\Chess Helper\games` in the installed app, and in `data/games` with `npm run web`.

The code, comments, docs and tests are in English. Every text the user sees lives in the catalogs `public/locales/en/` and `public/locales/es/` (English is the source); the server sends error codes, not sentences, and the page translates them.

### Tests

`npm test` runs the unit tests with Node's test runner. They cover the review (the reference games in `test/fixtures` must give the same categories and accuracy), the explanations, the game model (moves, bot changes, incremental analysis), the position editor, the clocks, importing many games (without repeating the ones already there), the Practice exercises, the history (saving twice does not duplicate), the saved-data migration and the language catalogs (English and Spanish must have the same keys and placeholders). They run on GitHub on every change and before publishing a release: if any fails, nothing is published. If a change to the review is intentional, `node test/update-expected.mjs` updates the expected values.

`npm run e2e` runs the end-to-end tests in headless Chrome against a real server with temporary data seeded from `test/fixtures`. They need Chrome and `engine/stockfish.exe`, so they do not run on GitHub. `npm run e2e -- practice` runs only the matching files.

### Publishing a release

1. If the version brings something users should know about, add its "What's new" list to `public/locales/en/news.json` and `public/locales/es/news.json` (`notes["X.Y.Z"]`, same number of sentences in both). Installed apps show it once after updating; a version without an entry shows nothing.
2. Bump `version` in `package.json` and commit.
3. Create and push the matching tag: `git tag vX.Y.Z` and `git push origin vX.Y.Z`.

The GitHub Actions workflow (`.github/workflows/release.yml`) builds the installer with Stockfish included and publishes it on GitHub Releases. Installed apps detect it by themselves. Without the tag nothing is published.

## License and credits

Chess Helper is distributed under the [GPL-3.0](LICENSE) license.

- [Stockfish](https://stockfishchess.org/) — chess engine, GPL-3.0. Its license ships next to the executable.
- [chessground](https://github.com/lichess-org/chessground) (Lichess) — board, GPL-3.0. Its "cburnett" pieces (Colin M.L. Burnett, GPL-2.0-or-later) are also used for figurine notation (`public/css/figurines.css`).
- Move sounds (`public/sounds`) — made for this project by `scripts/make-sounds.mjs` (synthesized, not recorded), GPL-3.0 like the rest of the app.
- [chess.js](https://github.com/jhlywa/chess.js) — chess rules, BSD-2-Clause.
- [Lichess openings database](https://github.com/lichess-org/chess-openings) — public domain (CC0).
- [Electron](https://www.electronjs.org/), [electron-updater](https://www.electron.build/), [Express](https://expressjs.com/) and [ws](https://github.com/websockets/ws) — MIT.
