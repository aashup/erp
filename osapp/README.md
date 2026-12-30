# osapp

ERP for Mac and Windows, built with [Tauri v2](https://v2.tauri.app). It shows the web app from [`../fe`](../fe) in a native window, so every screen, the themes, Hindi and English, and offline billing are the same code as in the browser. A change in `fe/src` reaches this app with the next build.

## Commands

Needs Node 24 and [Rust](https://rustup.rs), and on Windows also the Visual Studio C++ build tools. Run once: `npm --prefix ../fe ci --legacy-peer-deps && npm ci`.

| Command | What it does |
|---|---|
| `npm run dev` | Opens the app on the Vite dev server (port 3000), with live reload |
| `npm run build:mac` | Builds the `.app` and `.dmg` for this Mac's processor |
| `npm run build:mac-universal` | The same for Apple and Intel Macs in one file. Needs `rustup target add aarch64-apple-darwin x86_64-apple-darwin` |
| `npm run build:win` | Builds the Windows installer. Run it on Windows |
| `npm test` | Tests the part that talks to the server |

Installers land in `src-tauri/target/[<target>/]release/bundle/`. Without a Windows computer, run the **Desktop app** workflow ([`osapp.yml`](../.github/workflows/osapp.yml)) on GitHub, which builds both.

## How it works

| File | What it does |
|---|---|
| [`src-tauri/src/main.rs`](src-tauri/src/main.rs) | The window, settings, downloads and links. |
| [`src-tauri/src/pages.rs`](src-tauri/src/pages.rs) | Answers everything the page asks of `erp://localhost` (`http://erp.localhost` on Windows): the web app from inside the program, and `/api` from the ERP server. |
| [`src-tauri/src/server.rs`](src-tauri/src/server.rs) | Which server addresses are allowed, and passing requests on. |
| [`src-tauri/src/bridge.js`](src-tauri/src/bridge.js) | Runs before the web app. Adds `window.desktop` ([`fe/src/lib/desktop.ts`](../fe/src/lib/desktop.ts)) and browser features a native web view lacks. |
| [`src-tauri/src/print.rs`](src-tauri/src/print.rs) | Print windows for invoices, receipts and labels. |
| [`src-tauri/src/menu.rs`](src-tauri/src/menu.rs) | The Mac menu bar, in English or Hindi. |
| [`scripts/web.mjs`](scripts/web.mjs) | Builds `../fe` into `dist/`. |

- **Offline:** the program contains the whole web app. Data and unsent bills are in the web view's IndexedDB (`fe/src/lib/db.ts`). When the server does not answer, the page gets a 502, saves locally and sends later.
- **Server:** `https://api.xtrox.com` until another is chosen on the sign-in screen. Plain `http://` is accepted only inside the shop's own network.
- **Never change** the `identifier` in `tauri.conf.json` or `SCHEME` in `pages.rs` after release. Both decide where offline data is stored, so users would lose unsent bills.

## Good to know

- The Electron app in `fe/electron` is separate and keeps its own data. Send its unsent bills before moving a computer to this app.
- With `npm run dev` the server comes from `fe/.env.development`, not from the sign-in screen.
- The installers are not signed with a paid certificate. macOS asks to allow the app under System Settings → Privacy & Security, and Windows SmartScreen shows a warning.
- The Windows installer contains WebView2, so it works without internet but is large (about 200 MB more).
