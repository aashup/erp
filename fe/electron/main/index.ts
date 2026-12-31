import { app, BrowserWindow, ipcMain, Menu, nativeTheme, net, protocol, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { APP_ORIGIN, createHandler, DEFAULT_SERVER_URL, normalizeServerUrl } from './server.ts';

const DEV_ORIGIN = 'http://localhost:3000';
const origin = app.isPackaged ? APP_ORIGIN : DEV_ORIGIN;
const settingsFile = () => path.join(app.getPath('userData'), 'desktop-settings.json');

let mainWindow: BrowserWindow | null = null;
let serverUrl = DEFAULT_SERVER_URL;

// Gives app:// what an https:// page has: its own storage, fetch and crypto
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

function readServerUrl(): string {
  try {
    return normalizeServerUrl(String(JSON.parse(readFileSync(settingsFile(), 'utf8')).serverUrl)) ?? DEFAULT_SERVER_URL;
  } catch {
    return DEFAULT_SERVER_URL; // not chosen yet
  }
}

/** Messages count only from the app's own page, never from a print window or another site. */
const fromApp = (event: IpcMainEvent | IpcMainInvokeEvent) =>
  event.sender === mainWindow?.webContents && !!event.senderFrame && new URL(event.senderFrame.url).href.startsWith(`${origin}/`);

function registerMessages() {
  ipcMain.on('server-url', (event) => {
    event.returnValue = fromApp(event) ? serverUrl : '';
  });

  ipcMain.handle('set-server-url', async (event, input: unknown) => {
    if (!fromApp(event)) return 'invalid';
    const url = normalizeServerUrl(String(input));
    if (!url) return 'invalid';
    try {
      const answer = await net.fetch(`${url}/up`, { signal: AbortSignal.timeout(10_000), credentials: 'omit' });
      if (!answer.ok) return 'unreachable';
    } catch {
      return 'unreachable';
    }
    writeFileSync(settingsFile(), JSON.stringify({ serverUrl: url }));
    serverUrl = url;
    return 'saved';
  });

  // Title bar, menus and scroll bars follow the theme chosen in the app
  ipcMain.on('set-theme', (event, theme: unknown) => {
    if (fromApp(event) && (theme === 'light' || theme === 'dark' || theme === 'system')) nativeTheme.themeSource = theme;
  });
}

function openInBrowser(url: string) {
  if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'ERP X',
    show: false,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#111827' : '#f9fafb',
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // keeps syncing while minimised
    },
  });
  const { webContents } = mainWindow;

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });

  webContents.setWindowOpenHandler(({ url }) => {
    // The app prints invoices, receipts and labels by filling an empty window
    if (url === 'about:blank' || url === '') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: '#ffffff', webPreferences: { preload: undefined } },
      };
    }
    openInBrowser(url);
    return { action: 'deny' };
  });

  webContents.on('will-navigate', (event) => {
    if (event.url.startsWith(`${origin}/`)) return;
    event.preventDefault();
    openInBrowser(event.url);
  });

  webContents.on('context-menu', (_event, { isEditable, selectionText }) => {
    if (isEditable) Menu.buildFromTemplate([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' }]).popup();
    else if (selectionText.trim()) Menu.buildFromTemplate([{ role: 'copy' }]).popup();
  });

  void mainWindow.loadURL(`${origin}/`);
}

// Two copies would share, and could damage, the same offline data
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });

  app.on('activate', () => {
    if (app.isReady() && !mainWindow) createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  void app.whenReady().then(() => {
    serverUrl = readServerUrl();
    protocol.handle('app', createHandler({
      distDir: path.join(import.meta.dirname, '../../dist'),
      serverUrl: () => serverUrl,
      fetch: (url, init) => net.fetch(url, init),
    }));
    session.defaultSession.setPermissionRequestHandler((_contents, permission, allow) =>
      allow(permission === 'fullscreen' || permission === 'clipboard-sanitized-write'));
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
    ]));
    registerMessages();
    createWindow();
  });
}
