// Actualización automática con electron-updater desde GitHub Releases (como Lyricslay):
// busca al abrir y cada 4 horas, descarga sola y ofrece reiniciar; si se elige "Más tarde",
// se instala al cerrar la app.
import { app, dialog } from 'electron';
import { log } from './logger.js';

let autoUpdater = null;
let manualCheck = false; // el usuario pidió buscar desde el menú: hay que responderle siempre
let getWindow = () => null;

const box = opts => dialog.showMessageBox(getWindow(), { title: 'Chess Helper', ...opts });

export async function initUpdater(windowGetter) {
  getWindow = windowGetter;
  if (!app.isPackaged) {
    log('[actualizador] modo desarrollo: no se buscan actualizaciones');
    return;
  }
  // Se carga recién aquí (después de app.whenReady): al importarlo antes, electron-updater
  // consulta app.getVersion() demasiado pronto y falla (lección de Lyricslay)
  ({ autoUpdater } = (await import('electron-updater')).default);
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.disableWebInstaller = true; // se publica el instalador completo, no uno "web"
  autoUpdater.logger = {
    info: m => log('[actualizador]', m),
    warn: m => log('[actualizador:aviso]', m),
    error: m => log('[actualizador:error]', m),
    debug: () => {},
  };

  autoUpdater.on('update-available', info => {
    if (manualCheck) box({ type: 'info', message: `Hay una versión nueva (${info.version}).`, detail: 'Se está descargando; te avisaré cuando esté lista.' });
    manualCheck = false;
  });
  autoUpdater.on('update-not-available', () => {
    if (manualCheck) box({ type: 'info', message: `Tienes la última versión (${app.getVersion()}).` });
    manualCheck = false;
  });
  autoUpdater.on('download-progress', p => getWindow()?.setProgressBar(p.percent / 100));
  autoUpdater.on('update-downloaded', async info => {
    getWindow()?.setProgressBar(-1);
    const { response } = await box({
      type: 'info',
      buttons: ['Reiniciar ahora', 'Más tarde'],
      defaultId: 0,
      cancelId: 1,
      message: `La versión ${info.version} está lista para instalarse.`,
      detail: 'Si eliges "Más tarde", se instalará sola la próxima vez que cierres la app.',
    });
    // Silenciosa y reabriendo la app al terminar: "reiniciar" de verdad es cerrar, actualizar y volver
    if (response === 0) autoUpdater.quitAndInstall(true, true);
  });
  autoUpdater.on('error', err => {
    getWindow()?.setProgressBar(-1);
    log('[actualizador:error]', err?.stack || String(err));
    if (manualCheck) box({ type: 'warning', message: 'No se pudo buscar actualizaciones.', detail: 'Revisa tu conexión a internet e inténtalo de nuevo más tarde.' });
    manualCheck = false;
  });

  // Un poco después de abrir, para no competir con el arranque; y cada 4 horas por si queda abierta
  setTimeout(checkForUpdates, 5_000);
  setInterval(checkForUpdates, 4 * 60 * 60 * 1000);
}

export function checkForUpdates(fromMenu = false) {
  if (!autoUpdater) {
    if (fromMenu) box({ type: 'info', message: 'Las actualizaciones solo funcionan en la app instalada.' });
    return;
  }
  manualCheck = fromMenu;
  autoUpdater.checkForUpdates().catch(err => log('[actualizador:error]', err?.stack || String(err)));
}
