// Actualización automática con electron-updater desde GitHub Releases, como Discord: busca al abrir
// y cada hora y descarga sola en segundo plano. Cuando está lista, la interfaz muestra una flecha
// verde junto a los botones de la ventana para instalarla al momento; si no se pulsa, se instala en
// silencio al cerrar la app (sin ventanas), así al volver a abrirla ya está al día. Nunca se fuerza
// un reinicio ni se pregunta con diálogos (estándar: ../guia-diseno-apps, regla 7).
import { app, ipcMain } from 'electron';
import { log } from './logger.js';

let autoUpdater = null;
let getWindow = () => null;
// Estado que ve la interfaz: idle | checking | downloading | ready | none | error
let status = { state: 'idle', version: null, percent: 0 };

function setStatus(changes) {
  status = { ...status, ...changes };
  getWindow()?.webContents.send('update:state', status);
}

export async function initUpdater(windowGetter) {
  getWindow = windowGetter;
  ipcMain.handle('update:state', () => status);
  ipcMain.handle('update:check', () => checkForUpdates());
  ipcMain.handle('update:install', () => installUpdate());

  // Prueba en desarrollo: CHESS_HELPER_FAKE_UPDATE=1.2.3 simula una versión ya descargada
  const fake = process.env.CHESS_HELPER_FAKE_UPDATE;
  if (!app.isPackaged) {
    log('[actualizador] modo desarrollo: no se buscan actualizaciones');
    if (fake) setTimeout(() => setStatus({ state: 'ready', version: fake, percent: 100 }), 2000);
    return;
  }
  // Se carga recién aquí (después de app.whenReady): al importarlo antes, electron-updater
  // consulta app.getVersion() demasiado pronto y falla (lección de Lyricslay)
  ({ autoUpdater } = (await import('electron-updater')).default);
  autoUpdater.autoDownload = true;          // descarga en segundo plano apenas la encuentra
  autoUpdater.autoInstallOnAppQuit = true;  // si no se pulsó la flecha, en silencio al cerrar
  autoUpdater.disableWebInstaller = true;   // se publica el instalador completo, no uno "web"
  autoUpdater.logger = {
    info: m => log('[actualizador]', m),
    warn: m => log('[actualizador:aviso]', m),
    error: m => log('[actualizador:error]', m),
    debug: () => {},
  };

  autoUpdater.on('checking-for-update', () => { if (status.state !== 'ready') setStatus({ state: 'checking' }); });
  autoUpdater.on('update-available', info => setStatus({ state: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => setStatus({ state: 'none', version: null }));
  autoUpdater.on('download-progress', p => setStatus({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', info => setStatus({ state: 'ready', version: info.version, percent: 100 }));
  autoUpdater.on('error', err => {
    log('[actualizador:error]', err?.stack || String(err));
    if (status.state !== 'ready') setStatus({ state: 'error' });
  });

  // Un poco después de abrir, para no competir con el arranque; y cada hora si queda abierta
  setTimeout(() => checkForUpdates(), 5_000);
  setInterval(() => checkForUpdates(), 60 * 60 * 1000);
}

/** Busca ahora. Devuelve el estado al terminar (para responderle al usuario si lo pidió él). */
export async function checkForUpdates() {
  if (!autoUpdater || status.state === 'ready' || status.state === 'downloading') return status;
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    log('[actualizador:error]', err?.stack || String(err));
    setStatus({ state: 'error' });
  }
  return status;
}

function installUpdate() {
  if (status.state !== 'ready') return false;
  log(`[actualizador] el usuario pidió instalar la versión ${status.version}`);
  if (!autoUpdater) return false; // prueba en desarrollo: no hay nada que instalar
  // Silenciosa y reabriendo la app al terminar: cerrar, actualizar y volver
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
  return true;
}
