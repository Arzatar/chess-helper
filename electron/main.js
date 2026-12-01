// App de escritorio: arranca el servidor local (motores + interfaz) dentro de la app y lo muestra
// en una ventana propia. Se actualiza sola desde GitHub Releases.
import { app, BrowserWindow, Menu, dialog, ipcMain, shell } from 'electron';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initLog, log } from './logger.js';
import { initUpdater } from './updater.js';

const here = dirname(fileURLToPath(import.meta.url));
const REPO_URL = 'https://github.com/Arzatar/chess-helper';
// Prueba automática: CHESS_HELPER_SMOKE=<archivo.png> carga la ventana sin mostrarla, guarda una
// captura y cierra la app (sirve para comprobar una versión empaquetada sin abrir ventanas)
const SMOKE = process.env.CHESS_HELPER_SMOKE;
let win = null;
let srv = null;
let logDir = null;

// Pruebas: CHESS_HELPER_USER_DATA=<carpeta> usa otra carpeta de datos (y otra instancia), así se
// puede probar sin tocar el historial ni cerrar la app instalada que esté abierta
if (process.env.CHESS_HELPER_USER_DATA) app.setPath('userData', process.env.CHESS_HELPER_USER_DATA);

// Una sola instancia: abrirla de nuevo solo trae al frente la que ya está abierta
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

function fatal(message) {
  log('[error] fatal:', message);
  dialog.showErrorBox('Chess Helper no pudo continuar', `${message}\n\nEl registro está en:\n${logDir}`);
  app.exit(1);
}

async function start() {
  logDir = initLog(app.getPath('userData'));
  log(`Chess Helper ${app.getVersion()} · Electron ${process.versions.electron} · ${process.platform} ${process.arch}`);

  // En la app instalada, Stockfish viaja como recurso aparte (fuera del .asar, para poder ejecutarlo)
  const enginePath = app.isPackaged
    ? join(process.resourcesPath, 'engine', 'stockfish.exe')
    : join(here, '..', 'engine', 'stockfish.exe');
  try {
    const { startServer } = await import('../server/server.js');
    srv = await startServer({ port: 3777, portFallback: true, enginePath, dataDir: app.getPath('userData'), onFatal: fatal });
  } catch (err) {
    return fatal(`No se pudo iniciar el motor de análisis: ${err.message}`);
  }

  // Sin el menú clásico de Windows: la barra de la app hace de barra de título (ver createWindow)
  Menu.setApplicationMenu(null);
  ipcMain.handle('app:open-logs', () => shell.openPath(logDir));
  ipcMain.handle('app:open-project', () => shell.openExternal(REPO_URL));
  createWindow();
  initUpdater(() => win);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#161512',
    title: 'Chess Helper',
    icon: join(here, '..', 'assets', 'icon.png'),
    // Barra de título propia (como Discord): la barra de la app ocupa todo el ancho y Windows solo
    // dibuja sus botones de minimizar, maximizar y cerrar (con los diseños de Ajustar de Windows 11)
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1f1d1a', symbolColor: '#e6e3df', height: 52 },
    webPreferences: { contextIsolation: true, sandbox: true, preload: join(here, 'preload.cjs') },
  });
  // Los atajos que antes daba el menú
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
      await new Promise(r => setTimeout(r, 4000)); // deja que se conecte al motor y analice
      const { writeFileSync } = await import('node:fs');
      writeFileSync(SMOKE, (await win.webContents.capturePage()).toPNG());
      log('[prueba] captura guardada en', SMOKE);
      app.quit();
    });
  } else {
    win.once('ready-to-show', () => {
      win.maximize();
      win.show();
    });
  }
  // Los enlaces externos (chess.com, Lichess, GitHub) se abren en el navegador, no en la app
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
  win.webContents.on('render-process-gone', (_e, details) => log('[error] la ventana se cerró:', JSON.stringify(details)));
  win.on('closed', () => { win = null; });
  win.loadURL(srv.url);
}

app.on('window-all-closed', () => app.quit());
// Cierra los motores antes de salir (también al instalar una actualización)
app.on('before-quit', () => srv?.stop());
