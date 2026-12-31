# electron

Wraps the web app in [`../src`](../src) as a desktop app for macOS and Windows. All screens come from the web app; only what is here is desktop-only. `tsc -p tsconfig.electron.json` compiles it into `dist-electron/` (not in git).

| File | What it does |
|---|---|
| [`main/server.ts`](main/server.ts) | Answers every request to `app://erp`: files of the built web app, and `/api/*` and `/up` forwarded to the ERP server. So the page has one fixed address (IndexedDB needs that) and no CORS. If the server cannot be reached the page gets a network error and saves offline. No Electron import; tested by [`../tests/server.test.mjs`](../tests/server.test.mjs). |
| [`main/index.ts`](main/index.ts) | Window, single instance, context menu, print popups (`about:blank` only; other links open in the system browser), native theme, and the server address, kept in `desktop-settings.json` in the app's data folder. |
| [`preload/index.cts`](preload/index.cts) | `window.desktop = { serverUrl, setServerUrl, setTheme }`, typed in [`../src/lib/desktop.ts`](../src/lib/desktop.ts). |

## Commands

```bash
npm run dev            # terminal 1: Vite on :3000
npm run dev:electron   # terminal 2: compile and open the app on it
npm run dist:mac       # release/ERP-X-<version>-mac-{arm64,x64}.dmg
npm run dist:win       # release/ERP-X-<version>-win-x64.exe
```

`release/` is not in git. The icon is `build/icon.png`. Raise `version` in `package.json` for each release.

## Server address

New installs use `DEFAULT_SERVER_URL` in `main/server.ts`. The user can change it on the sign-in screen. `https` works anywhere; plain `http` only for localhost and private network addresses, so a server on the shop's own LAN works.

## Offline

See [`../src/lib/README.md`](../src/lib/README.md). The first sign-in needs a connection.

## Not done

- **Signing.** Without an Apple Developer ID and a Windows certificate, macOS and Windows warn on first opening.
- **Automatic updates.** Users install a new version over the old one; their data stays.
