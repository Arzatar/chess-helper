// Desktop app: starts the local server (engines + interface) inside the app and shows it in its
// own window. It updates itself from GitHub Releases.
import { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, screen, shell } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initLog, log } from './logger.js';
import { initUpdater } from './updater.js';

const here = dirname(fileURLToPath(import.meta.url));
const REPO_URL = 'https://github.com/Arzatar/chess-helper';
// Automatic test: CHESS_HELPER_SMOKE=<file.png> loads the window without showing it, saves a
// screenshot and closes the app (to check a packaged build without opening windows)
const SMOKE = process.env.CHESS_HELPER_SMOKE;
let win = null;
let srv = null;
let logDir = null;

// Tests: CHESS_HELPER_USER_DATA=<folder> uses another data folder (and another instance), so the
// app can be tried without touching the history or closing the installed app if it is open
if (process.env.CHESS_HELPER_USER_DATA) app.setPath('userData', process.env.CHESS_HELPER_USER_DATA);

// A single instance: opening it again only brings the open one to the front
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(start);
}

process.on('uncaughtException', err => log('[error] uncaughtException:', err?.stack || String(err)));
process.on('unhandledRejection', err => log('[error] unhandledRejection:', err?.stack || String(err)));

// Texts for native dialogs, in the interface language: the server saves it in settings.json
// ({ language: 'en' | 'es' }) in the data folder, and the texts are in the page's catalogs.
const readJson = file => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };
const userSettings = () => readJson(join(app.getPath('userData'), 'settings.json')) || {};

function serverTexts() {
  const read = readJson;
  const lang = userSettings().language;
  const catalog = l => read(join(here, '..', 'public', 'locales', l, 'server.json'));
  return (/^[a-z]{2}$/.test(lang || '') && catalog(lang)) || catalog('en') || {};
}
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (m, name) => (values?.[name] !== undefined ? String(values[name]) : m));

/** User-facing text of a server error: its code's catalog entry (e.g. 'engine-crashed') or its message. */
function errorText(texts, err) {
  const entry = err?.code && texts[err.code];
  return typeof entry === 'string' ? fill(entry, err) : (err?.message || String(err));
}

/** Shows the error in a native box and closes the app. `wrap` is an electron.* key around the text. */
function fatal(err, wrap = null) {
  log('[error] fatal:', err?.stack || err?.message || String(err));
  const texts = serverTexts();
  const el = texts.electron || {};
  let message = errorText(texts, err);
  if (wrap && el[wrap]) message = fill(el[wrap], { detail: message });
  const where = el.logLocation ? fill(el.logLocation, { dir: logDir }) : logDir;
  dialog.showErrorBox(el.fatalTitle || 'Chess Helper', `${message}\n\n${where}`);
  app.exit(1);
}

async function start() {
  logDir = initLog(app.getPath('userData'));
  log(`Chess Helper ${app.getVersion()} · Electron ${process.versions.electron} · ${process.platform} ${process.arch}`);

  // In the installed app, Stockfish ships as a separate resource (outside the .asar, so it can run)
  const enginePath = app.isPackaged
    ? join(process.resourcesPath, 'engine', 'stockfish.exe')
    : join(here, '..', 'engine', 'stockfish.exe');
  try {
    const { startServer } = await import('../server/server.js');
    srv = await startServer({ port: 3777, portFallback: true, enginePath, dataDir: app.getPath('userData'), onFatal: fatal });
  } catch (err) {
    return fatal(err, 'startFailed');
  }

  // No classic Windows menu: the app's bar works as the title bar (see createWindow)
  Menu.setApplicationMenu(null);
  ipcMain.handle('app:open-logs', () => shell.openPath(logDir));
  ipcMain.handle('app:open-project', () => shell.openExternal(REPO_URL));
  // The page's theme changed (also "Follow Windows" when Windows switches): recolor the window buttons
  const HEX = /^#[0-9a-f]{6}$/i;
  ipcMain.handle('app:titlebar-colors', (_e, c) => {
    if (!win || win.isDestroyed() || !HEX.test(c?.color || '') || !HEX.test(c?.symbolColor || '')) return false;
    win.setTitleBarOverlay({ color: c.color, symbolColor: c.symbolColor, height: 48 });
    if (HEX.test(c.background || '')) win.setBackgroundColor(c.background);
    return true;
  });
  createWindow();
  initUpdater(() => win);
}

// Colors of the window before the page paints (the same roles as app.css: --bg, --bg-2, --text), so
// there is no flash; the page sends the exact ones on every theme change (app:titlebar-colors)
const WINDOW_COLORS = {
  dark: { background: '#161512', color: '#1f1d1a', symbolColor: '#e6e3df' },
  light: { background: '#f3f1ee', color: '#e9e6e2', symbolColor: '#1f1d1a' },
};
function startTheme() {
  const theme = userSettings().theme;
  if (theme === 'light') return 'light';
  if (theme === 'system') return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  return 'dark';
}

// Size, position and maximized state of the window, remembered between sessions
// (window-state.json in the data folder). A position outside every screen (a monitor that was
// unplugged) is ignored.
const windowStateFile = () => join(app.getPath('userData'), 'window-state.json');
function savedWindowState() {
  const state = readJson(windowStateFile());
  const b = state?.bounds;
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return null;
  const visible = screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x < a.x + a.width - 100 && b.x + b.width > a.x + 100 && b.y >= a.y - 20 && b.y < a.y + a.height - 100;
  });
  return visible ? { bounds: { ...b, width: Math.max(900, b.width), height: Math.max(600, b.height) }, maximized: !!state.maximized } : null;
}
let stateTimer = null;
function saveWindowState() {
  clearTimeout(stateTimer);
  if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
  try {
    writeFileSync(windowStateFile(), JSON.stringify({ bounds: win.getNormalBounds(), maximized: win.isMaximized() }));
  } catch (err) {
    log('[window] could not save its size:', err.message);
  }
}

function createWindow() {
  const colors = WINDOW_COLORS[startTheme()];
  const saved = SMOKE ? null : savedWindowState();
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    ...(saved?.bounds || {}),
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: colors.background,
    title: 'Chess Helper',
    icon: join(here, '..', 'assets', 'icon.png'),
    // Own title bar (like Discord): the app's bar takes the whole width and Windows only draws its
    // minimize, maximize and close buttons (with the Windows 11 Snap Layouts)
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: colors.color, symbolColor: colors.symbolColor, height: 48 }, // 48 px: the bar has tabs (design.md §5.1)
    webPreferences: { contextIsolation: true, sandbox: true, preload: join(here, 'preload.cjs') },
  });
  const later = () => { clearTimeout(stateTimer); stateTimer = setTimeout(saveWindowState, 500); };
  win.on('resize', later);
  win.on('move', later);
  win.on('maximize', later);
  win.on('unmaximize', later);
  win.on('close', saveWindowState);
  // The shortcuts the menu used to give
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    const key = input.key.toLowerCase();
    const wc = win.webContents;
    let handled = true;
    if (ctrl && key === 'r') wc.reload();
    else if (ctrl && input.shift && key === 'i') wc.toggleDevTools();
    else if (input.key === 'F12') wc.toggleDevTools();
    else if (input.key === 'F11') win.setFullScreen(!win.isFullScreen());
    else if (ctrl && (key === '=' || key === '+')) wc.setZoomLevel(wc.getZoomLevel() + 0.5);
    else if (ctrl && key === '-') wc.setZoomLevel(wc.getZoomLevel() - 0.5);
    else if (ctrl && key === '0') wc.setZoomLevel(0);
    else handled = false;
    if (handled) e.preventDefault();
  });
  if (SMOKE) {
    win.webContents.once('did-finish-load', async () => {
      await new Promise(r => setTimeout(r, 4000)); // lets it connect to the engine and analyze
      const { writeFileSync } = await import('node:fs');
      writeFileSync(SMOKE, (await win.webContents.capturePage()).toPNG());
      log('[smoke] screenshot saved to', SMOKE);
      app.quit();
    });
  } else {
    win.once('ready-to-show', () => {
      // The first time it opens maximized; after that, as the user left it
      if (!saved || saved.maximized) win.maximize();
      win.show();
    });
  }
  // External links (chess.com, Lichess, GitHub) open in the browser, not in the app
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(srv.url)) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => log('[error] the window process is gone:', JSON.stringify(details)));
  win.on('closed', () => { win = null; });
  win.loadURL(srv.url);
}

app.on('window-all-closed', () => app.quit());
// Closes the engines before quitting (also when installing an update)
app.on('before-quit', () => srv?.stop());
