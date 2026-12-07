# electron

Electron main and preload processes that wrap the web build as a desktop app. They are compiled with `tsc -p tsconfig.electron.json` into `dist-electron/` (CommonJS), which `package.json` `main` points to.

| File | Process | What it does |
|---|---|---|
| [`main/index.ts`](main/index.ts) | Main | Creates a 1280×800 `BrowserWindow` (minimum 900×600) with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: false` and the compiled preload. It opens external links in the system browser (`setWindowOpenHandler` → `shell.openExternal`, which denies in-app popups). **Dev** (`!app.isPackaged`): loads `http://localhost:3000` and opens DevTools. **Packaged**: loads `../../dist/index.html`. After the first `did-finish-load` it waits 60 s, then sends an IPC `sync-trigger` every 30 minutes. Quits on `window-all-closed` except on macOS. |
| [`preload/index.ts`](preload/index.ts) | Preload | Exposes `window.electron = { isElectron: true, onSyncTrigger(cb), removeSyncTrigger() }` via `contextBridge`. [`useSync`](../src/hooks/useSync.ts) subscribes to `onSyncTrigger` to run a full sync. |

## Running

```bash
npm run dev               # terminal 1: Vite on :3000
npm run electron:compile  # compile main/preload
npm run dev:electron      # terminal 2: launch Electron
npm run dist:electron     # build installers into release/
```

For packaged builds, set `VITE_API_URL` (copy `.env.electron.example`) so axios calls the real API host instead of the relative `/api/v1`.

## Caveats

- `setWindowOpenHandler` denies every `window.open`, including the blank popups used for invoice and thermal printing (`openThermalPrintWindow`, the Sales Invoice print action). Those print flows will open nothing in Electron.
- The packaged app loads `dist/index.html` over `file://`. The web build uses Vite's default `base: '/'` and `BrowserRouter`, so asset paths and client-side routes probably break when packaged. Only the unused `electron.vite.config.ts` sets `base: './'`.
- `PayrollRunDetail` downloads payslips with `fetch('/api/v1/...')`, a relative URL that ignores `VITE_API_URL`.
- The compiled `dist-electron/` output is committed to git.
