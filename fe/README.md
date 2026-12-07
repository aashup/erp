# fe

Web frontend for the offline-first, GST-compliant ERP (Marg/Tally style) for Indian SMEs. It is a React 19 + Vite + TypeScript single-page app that talks to the Laravel API in [`../api`](../api). The same build also runs as an installable PWA and as an Electron desktop app.

Project-wide guidance lives in [`../claude.md`](../claude.md). Frontend-specific notes are in [`CLAUDE.md`](CLAUDE.md).

## Stack

From [`package.json`](package.json):

| Concern | Library |
|---|---|
| UI | `react` 19, `react-dom` 19 |
| Build | `vite` 8, `@vitejs/plugin-react`, `typescript` ~5.9 |
| Routing | `react-router-dom` 7 (`BrowserRouter`) |
| Server state | `@tanstack/react-query` 5 |
| Client state | `zustand` 5 |
| Forms / validation | `react-hook-form` 7, `@hookform/resolvers`, `zod` 4 |
| Tables | `@tanstack/react-table` 8 |
| Styling | `tailwindcss` 4 (via `@tailwindcss/vite`), `clsx`, `tailwind-merge` |
| Offline storage | `dexie` 4 (IndexedDB); `dexie-react-hooks` is installed but not imported |
| HTTP | `axios` |
| Charts | `chart.js` + `react-chartjs-2` (dashboard). `recharts` is installed but not imported anywhere |
| Icons / toasts | `lucide-react`, `react-hot-toast` |
| Barcode / QR | `jsbarcode`, `qrcode.react` (Settings > Utility) |
| PWA | `vite-plugin-pwa` (Workbox) |
| Desktop | `electron` 33, `electron-builder` 25 |

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server on `0.0.0.0:3000`. Proxies `/api` to `VITE_PROXY_TARGET`, or to `http://localhost:8000` if that is unset. |
| `npm run build` | `tsc -b && vite build`, output in `dist/` |
| `npm run lint` | `eslint .` |
| `npm run preview` | Serves the built `dist/` |
| `npm run profile:react` | Starts the standalone React DevTools |
| `npm run electron:compile` | Compiles `electron/**/*.ts` into `dist-electron/` (via [`tsconfig.electron.json`](tsconfig.electron.json), CommonJS) |
| `npm run dev:electron` | Runs Electron against `dist-electron/main/index.js`. In dev it loads `http://localhost:3000`, so start `npm run dev` first. |
| `npm run build:electron` | Compiles Electron, then builds the web app |
| `npm run dist:electron` | `build:electron` + `electron-builder --config electron-builder.config.cjs` → installers in `release/` |

## Running with Docker

From the repo root, `make start` runs `docker compose up -d`. The `fe` service:

- is built from [`Dockerfile`](Dockerfile) (`node:24-alpine`, `npm install --legacy-peer-deps`, `CMD npm run dev`)
- bind-mounts `./fe` to `/app` so edits apply live; `node_modules` lives in the named volume `fe_node_modules`
- publishes port **3000**
- sets `VITE_PROXY_TARGET=http://api:8000` so the Vite proxy reaches the `api` container

`make rebuild-fe` drops the `node_modules` volume and rebuilds the image. Use it after dependency changes.

## Environment variables

Only names are listed here. See the `.env*` files for values.

| Variable | Where it is read | Purpose |
|---|---|---|
| `VITE_PROXY_TARGET` | [`vite.config.ts`](vite.config.ts), [`electron.vite.config.ts`](electron.vite.config.ts) (dev server only) | Backend origin for the `/api` proxy. Set in `.env.development`, `.env.production` and docker-compose. |
| `VITE_API_URL` | [`src/lib/axios.ts`](src/lib/axios.ts) | When set, axios uses `${VITE_API_URL}/api/v1` instead of the relative `/api/v1`. Needed for the packaged desktop app (see `.env.electron.example`). |

## Electron packaging

- [`electron/`](electron/README.md): main and preload processes.
- [`electron-builder.config.cjs`](electron-builder.config.cjs): appId `com.erp.desktop`, output `release/`. Targets are Windows NSIS (x64), macOS DMG (x64/arm64) and Linux AppImage (x64). It packages `dist/**` and `dist-electron/**`.
- [`electron.vite.config.ts`](electron.vite.config.ts): an `electron-vite` config (main/preload/renderer, no PWA, `base: './'`). No npm script uses it, and `electron-vite` is not in `package.json`. The scripts above use plain `tsc` plus `vite.config.ts` instead.
- The renderer skips service-worker registration when the user agent contains `Electron` ([`src/main.tsx`](src/main.tsx)).

## PWA

`vite-plugin-pwa` is configured in [`vite.config.ts`](vite.config.ts):

- `registerType: 'autoUpdate'`, and the service worker is also enabled in dev (`devOptions.enabled`). [`dev-dist/`](dev-dist) holds the generated dev output.
- Workbox precaches all built assets. `navigateFallbackDenylist` excludes `/api/*`.
- Runtime caching: Google Fonts uses `CacheFirst` (1 year). `GET /api/v1/*` uses `NetworkFirst` with a 10 s timeout, 300 entries and a 24 h max age.

## Folder map

| Path | README |
|---|---|
| `electron/` | [electron/README.md](electron/README.md) |
| `src/` | [src/README.md](src/README.md): entry, routing, providers |
| `src/api/` | [src/api/README.md](src/api/README.md): one module per backend resource |
| `src/components/` | [src/components/README.md](src/components/README.md) ([ui](src/components/ui/README.md), [layout](src/components/layout/README.md), [accounting](src/components/accounting/README.md)) |
| `src/config/` | [src/config/README.md](src/config/README.md): sidebar menu |
| `src/contexts/` | [src/contexts/README.md](src/contexts/README.md): theme provider |
| `src/hooks/` | [src/hooks/README.md](src/hooks/README.md) |
| `src/lib/` | [src/lib/README.md](src/lib/README.md): axios, Dexie, sync engine, thermal renderer, utils |
| `src/store/` | [src/store/README.md](src/store/README.md): Zustand stores |
| `src/types/` | [src/types/README.md](src/types/README.md) |
| `src/pages/` | [src/pages/README.md](src/pages/README.md): all screens, by module |
| `public/` | `favicon.svg`, `icons.svg` |

## Key conventions

- **API modules.** Every backend resource gets an `xxxApi` object in `src/api/` that wraps the shared axios instance. Pages should not build URLs themselves; a few still do (Branches, Users, Settings, POS print).
- **Auth.** The JWT and user are kept in `localStorage` (`token`, `user`) by `authStore`. axios attaches `Authorization: Bearer`. A 401 clears the session and redirects to `/login`.
- **Financial year.** `useFinancialYear()` runs once in `AppLayout` and keeps `fyStore.selectedFY` (persisted as `localStorage.selectedFY`). The axios request interceptor adds `financial_year_id` to every GET that does not already pass one. Changing the FY in the header invalidates every query except `financial-years`, and resets the working date to the FY start.
- **Working date.** `dateStore.selectedDate` is a header-selected "working date", clamped to the FY. Forms use it as their default document date.
- **Query keys.** Report pages should include `selectedFY?.id` in the React Query key. Only TrialBalance and AuditTrail currently do; the header-wide invalidation covers the others.
- **Permissions.** `RequirePermission` (in `App.tsx`) guards audit and payroll routes. The sidebar is filtered by `usePermissions().getVisibleMenuItems`. Pages check `hasPermission('module.action')` inline. `CanAccess` exists but is unused.
- **Offline-first.** Masters and documents are cached in Dexie. Creates made while offline are written with `sync_status: 'pending'` via `buildSyncRecord()`. `useSync` pushes and pulls through `/sync/push` and `/sync/pull`. POS offline checkouts are queued separately. See [src/lib/README.md](src/lib/README.md).
- **Printing.** A4 output comes from server PDF or HTML (`/sales-invoices/{id}/pdf|html`). Thermal output prefers a company thermal template rendered **client-side** by `lib/thermalTemplateRenderer.ts`, and falls back to the server's built-in thermal Blade view.
- **Forms.** `react-hook-form` + `zodResolver`. Entity pickers use `SlideSelect`, a searchable slide-over.
- **Path alias.** `@/` → `src/`.
