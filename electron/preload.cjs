// Bridge between the desktop window and the interface: the only things the page can ask the app
// for (updates, help and the title bar colors). In the browser (npm run web) it does not exist and those buttons are hidden.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  /** Update state now: { state, version, percent }. */
  updateState: () => ipcRenderer.invoke('update:state'),
  /** cb(state) on every change: 'checking' | 'downloading' | 'ready' | 'none' | 'error' | 'idle'. */
  onUpdate: cb => ipcRenderer.on('update:state', (_e, s) => cb(s)),
  /** Checks for a new version now (from Help). */
  checkUpdates: () => ipcRenderer.invoke('update:check'),
  /** Closes, installs the downloaded version and reopens the app. */
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openLogs: () => ipcRenderer.invoke('app:open-logs'),
  openProject: () => ipcRenderer.invoke('app:open-project'),
  /** Recolors the window buttons (minimize, maximize, close) with the theme: { color, symbolColor, background }. */
  setTitleBarColors: colors => ipcRenderer.invoke('app:titlebar-colors', colors),
  /** Versions for the diagnostic information in Settings › About. */
  versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
});
