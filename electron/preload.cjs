// Puente entre la ventana de escritorio y la interfaz: lo único que la página puede pedirle a la
// app (actualizaciones y ayuda). En el navegador (npm run web) no existe y esos botones no aparecen.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  /** Estado de la actualización ahora: { state, version, percent }. */
  updateState: () => ipcRenderer.invoke('update:state'),
  /** cb(estado) cada vez que cambia: 'checking' | 'downloading' | 'ready' | 'none' | 'error' | 'idle'. */
  onUpdate: cb => ipcRenderer.on('update:state', (_e, s) => cb(s)),
  /** Busca una versión nueva ahora (desde Ayuda). */
  checkUpdates: () => ipcRenderer.invoke('update:check'),
  /** Cierra, instala la versión descargada y vuelve a abrir la app. */
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openLogs: () => ipcRenderer.invoke('app:open-logs'),
  openProject: () => ipcRenderer.invoke('app:open-project'),
});
