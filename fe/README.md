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
| Desktop | `electron` 45, `electron-builder` 26 |

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server on `0.0.0.0:3000`. Proxies `/api` to `VITE_PROXY_TARGET`, or to `http://localhost:8000` if that is unset. |
| `npm run build` | `tsc -b && vite build`, output in `dist/` |
| `npm run lint` | `eslint .` |
| `npm run preview` | Serves the built `dist/` |
| `npm run profile:react` | Starts the standalone React DevTools |
| `npm test` | Node tests in `tests/`: offline saving and sending, thermal receipts, and the desktop app's request handler |
| `npm run i18n:check` | Lists texts that have no Hindi |
| `npm run dev:electron` | Compiles and opens the desktop app on the Vite dev server, so start `npm run dev` first |
| `npm run dist:mac`, `dist:win`, `dist:electron` | Builds the installers for macOS, Windows, or both into `release/` |

## Running with Docker

From the repo root, `make start` runs `docker compose up -d`. The `fe` service:

- is built from [`Dockerfile`](Dockerfile) (`node:24-alpine`, `npm install`, `CMD npm run dev`)
- bind-mounts `./fe` to `/app` so edits apply live; `node_modules` lives in the named volume `fe_node_modules`
- publishes port **3000**
- sets `VITE_PROXY_TARGET=http://api:8000` so the Vite proxy reaches the `api` container

`make rebuild-fe` drops the `node_modules` volume and rebuilds the image. Use it after dependency changes.

## Environment variables

Only names are listed here. See the `.env*` files for values.

| Variable | Where it is read | Purpose |
|---|---|---|
| `VITE_PROXY_TARGET` | [`vite.config.ts`](vite.config.ts) (dev server only) | Backend origin for the `/api` proxy. Set in `.env.development`, `.env.production` and docker-compose. |
| `VITE_API_URL` | [`src/lib/axios.ts`](src/lib/axios.ts) | When set, axios uses `${VITE_API_URL}/api/v1` instead of the relative `/api/v1`. Not for the desktop app, which has its own server address setting. |

## Desktop app

See [`electron/README.md`](electron/README.md). [`electron-builder.config.cjs`](electron-builder.config.cjs) sets the targets: macOS DMG (arm64, x64), Windows NSIS (x64) and Linux AppImage. The desktop app does not register the service worker.

## Languages

Every text on screen goes through `tr('English text')` from [`src/i18n`](src/i18n/index.ts); `src/i18n/hi.ts` holds the Hindi, keyed by the English. After adding a text, run `npm run i18n:check`. Put values in the text (`tr('{count} items', { count })`) rather than joining pieces. The switch is in the header and on the sign-in screen.

## PWA

`vite-plugin-pwa` is configured in [`vite.config.ts`](vite.config.ts):

- `registerType: 'autoUpdate'`, and the service worker is also enabled in dev (`devOptions.enabled`). [`dev-dist/`](dev-dist) holds the generated dev output.
- Workbox precaches all built assets. `navigateFallbackDenylist` excludes `/api/*`.
- Theme fonts are bundled (`src/fonts.css`). Runtime caching: `GET /api/v1/*` uses `NetworkFirst` with a 10 s timeout, 300 entries and a 24 h max age.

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
| `public/` | `favicon.svg`, `icons.svg` and the install icons. The logo's source files are in [`../branding`](../branding) |

## Key conventions

- **API modules.** Every backend resource gets an `xxxApi` object in `src/api/` that wraps the shared axios instance. Pages should not build URLs themselves; a few still do (Branches, Users, Settings, POS print).
- **Auth.** The JWT and user are kept in `localStorage` (`token`, `user`) by `authStore`. axios attaches `Authorization: Bearer`. A 401 clears the session and redirects to `/login`.
- **Financial year.** `useFinancialYear()` runs once in `AppLayout` and keeps `fyStore.selectedFY` (persisted as `localStorage.selectedFY`). The axios request interceptor adds `financial_year_id` to every GET that does not already pass one. Changing the FY in the header invalidates every query except `financial-years`, and resets the working date to the FY start.
- **Working date.** `dateStore.selectedDate` is a header-selected "working date", clamped to the FY. Forms use it as their default document date.
- **Query keys.** Report pages should include `selectedFY?.id` in the React Query key. Only TrialBalance and AuditTrail currently do; the header-wide invalidation covers the others.
- **Permissions.** `RequirePermission` (in `App.tsx`) guards audit and payroll routes. The sidebar is filtered by `usePermissions().getVisibleMenuItems`. Pages check `hasPermission('module.action')` inline. `CanAccess` exists but is unused.
- **Offline-first.** Masters and documents are cached in Dexie. Parties, branches, godowns and ledgers are saved with `saveMaster()`, invoices and receipts with `saveDocument()`, POS bills with `saveCheckout()`: on the server if it can be reached, otherwise locally until it can. `useSync` sends and downloads. What the server refused is listed at `/settings/unsent`. See [src/lib/README.md](src/lib/README.md).
- **Printing.** A4 output comes from server PDF or HTML (`/sales-invoices/{id}/pdf|html`). Thermal output prefers a company thermal template rendered **client-side** by `lib/thermalTemplateRenderer.ts`, and falls back to the server's built-in thermal Blade view.
- **Forms.** `react-hook-form` + `zodResolver`. Entity pickers use `SlideSelect`, a searchable slide-over.
- **Path alias.** `@/` → `src/`.
