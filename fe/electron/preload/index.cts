import { contextBridge, ipcRenderer } from 'electron';

// The web app's side of this is src/lib/desktop.ts
contextBridge.exposeInMainWorld('desktop', {
  serverUrl: ipcRenderer.sendSync('server-url') as string,
  setServerUrl: (url: string) => ipcRenderer.invoke('set-server-url', url),
  setTheme: (theme: string) => ipcRenderer.send('set-theme', theme),
});
