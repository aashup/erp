# hooks

Custom React hooks.

| File | Exports | What it does |
|---|---|---|
| [`useFinancialYear.ts`](useFinancialYear.ts) | `useFinancialYear()` | Called **once** in `AppLayout`. Fetches `financialYearsApi.list({ per_page: 50 })` (key `['financial-years']`), stores the list in `fyStore.allFYs`, and keeps the stored `selectedFY` if it still exists. Otherwise it selects the `is_current` FY, or the first one. Returns `{ selectedFY, allFYs }`. |
| | `useSelectedFYId()` | Returns `selectedFY?.id`. Voucher forms use it to send `financial_year_id` on create. |
| | `useFYBounds()` | Returns `{ start, end, label }` (YYYY-MM-DD) for the selected FY, used to set date-input min/max on document forms. The doc comment says "+1 day is applied", but the code just takes the date part (`fyDateBounds`) and applies no shift. |
| [`useBatches.ts`](useBatches.ts) | `useBatches(lines, saleDate)` | Batches for the batch-tracked lines of a sale (`batchesOf(itemId)`) and the `warnings` to ask about. Used by both POS screens and both sales invoice forms. |
| [`useOfflineQuery.ts`](useOfflineQuery.ts) | `useOfflineListQuery({ table, queryKey, apiFn, offlineFilter?, enabled? })` | `useQuery` wrapper with a Dexie fallback. **Online:** calls `apiFn` and `put`s every returned row into the Dexie `table` as `synced`. **Offline:** reads all rows for the user's `company_id` from Dexie, applies `offlineFilter`, and returns a fake single-page `PaginatedResponse`. Appends `'online'`/`'offline'` to the query key. Used by Parties, Branches, Items, Godowns, Purchase/Sales Orders and Invoices list pages. |
| [`useOnlineStatus.ts`](useOnlineStatus.ts) | `useOnlineStatus()` | `navigator.onLine` plus `online`/`offline` window events. |
| [`useSync.ts`](useSync.ts) | `useSync()` | Drives the sync engine in [`lib/sync.ts`](../lib/README.md). `doSync()` runs `syncAll()` (push, replay queued bills, then pull). Triggers: going online while authenticated and a 30-minute interval. Returns `{ isOnline, isSyncing, pendingCount, lastSync, doSync }`. Each caller (Header, Dashboard) gets its own state and timers. |
| [`usePermissions.ts`](usePermissions.ts) | `usePermissions()` | `hasPermission('module.action')` checks `authStore.user.permissions` (a flat string array from login or `/me`). `getVisibleMenuItems(items)` filters `MENU_CONFIG` recursively and removes empty parent groups. **When the user has no permissions loaded, `hasPermission` returns `false`**, so only Dashboard shows. The in-code comment claims the opposite ("show everything"). |
| [`usePageTitle.ts`](usePageTitle.ts) | `usePageTitle(title)`, `usePageTitleStore` | Zustand store holding the current page title. `DocumentTitleManager` in `App.tsx` writes it to `document.title`. |
| [`useDebounce.ts`](useDebounce.ts) | `useDebounce(value, delay)` | Generic debounce. **Not imported anywhere**; `SlideSelect` filters client-side without it. |
