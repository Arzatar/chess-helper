// Automatic updates with electron-updater from GitHub Releases, like Discord: it checks on start,
// every hour, and when the user comes back to the window or the PC wakes up (at most once every
// 15 minutes), and downloads in the background by itself. When ready, the interface shows a green
// arrow next to the window buttons to install it at once; if it is not clicked, it installs silently
// when the app closes (no windows), so the next start is already up to date. A restart is never
// forced and no dialogs ask anything (standard: ../guia-diseno-apps, rule 7).
import { app, ipcMain, powerMonitor } from 'electron';
import { log } from './logger.js';

let autoUpdater = null;
let getWindow = () => null;
// State the interface sees: idle | checking | downloading | ready | none | error
let status = { state: 'idle', version: null, percent: 0 };
let lastCheck = 0; // when it last asked GitHub (ms)
const MIN_GAP = 15 * 60 * 1000; // automatic checks on focus or wake-up wait at least this long

function setStatus(changes) {
  status = { ...status, ...changes };
  getWindow()?.webContents.send('update:state', status);
}

export async function initUpdater(windowGetter) {
  getWindow = windowGetter;
  ipcMain.handle('update:state', () => status);
  ipcMain.handle('update:check', () => checkForUpdates());
  ipcMain.handle('update:install', () => installUpdate());

  // Development test: CHESS_HELPER_FAKE_UPDATE=1.2.3 fakes a version already downloaded
  const fake = process.env.CHESS_HELPER_FAKE_UPDATE;
  if (!app.isPackaged) {
    log('[updater] development mode: not checking for updates');
    if (fake) setTimeout(() => setStatus({ state: 'ready', version: fake, percent: 100 }), 2000);
    return;
  }
  // Loaded only here (after app.whenReady): imported earlier, electron-updater asks for
  // app.getVersion() too soon and fails (lesson learned in Lyricslay)
  ({ autoUpdater } = (await import('electron-updater')).default);
  autoUpdater.autoDownload = true;          // downloads in the background as soon as it finds one
  autoUpdater.autoInstallOnAppQuit = true;  // if the arrow was not clicked, silently on quit
  autoUpdater.disableWebInstaller = true;   // the full installer is published, not a "web" one
  autoUpdater.logger = {
    info: m => log('[updater]', m),
    warn: m => log('[updater:warn]', m),
    error: m => log('[updater:error]', m),
    debug: () => {},
  };

  autoUpdater.on('checking-for-update', () => { if (status.state !== 'ready') setStatus({ state: 'checking' }); });
  autoUpdater.on('update-available', info => setStatus({ state: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => setStatus({ state: 'none', version: null }));
  autoUpdater.on('download-progress', p => setStatus({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', info => setStatus({ state: 'ready', version: info.version, percent: 100 }));
  autoUpdater.on('error', err => {
    log('[updater:error]', err?.stack || String(err));
    if (status.state !== 'ready') setStatus({ state: 'error' });
  });

  // A little after opening, so it does not compete with the start; and every hour while open
  setTimeout(() => checkForUpdates(), 5_000);
  setInterval(() => checkForUpdates(), 60 * 60 * 1000);
  // Also when the user comes back to the window or the PC wakes up from sleep (the hourly timer
  // does not run while asleep), so a version published meanwhile is found soon
  const ifDue = reason => {
    if (Date.now() - lastCheck < MIN_GAP) return;
    log(`[updater] checking (${reason})`);
    checkForUpdates();
  };
  app.on('browser-window-focus', () => ifDue('window focused'));
  powerMonitor.on('resume', () => ifDue('woke up'));
  powerMonitor.on('unlock-screen', () => ifDue('screen unlocked'));
}

/** Checks now. Returns the state when done (to answer the user if they asked). */
export async function checkForUpdates() {
  if (!autoUpdater || status.state === 'ready' || status.state === 'downloading') return status;
  lastCheck = Date.now();
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    log('[updater:error]', err?.stack || String(err));
    setStatus({ state: 'error' });
  }
  return status;
}

function installUpdate() {
  if (status.state !== 'ready') return false;
  log(`[updater] the user asked to install version ${status.version}`);
  if (!autoUpdater) return false; // development test: nothing to install
  // Silent, and reopening the app when done: close, update and come back
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
  return true;
}
