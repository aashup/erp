# lib

Framework-agnostic infrastructure: the HTTP client, offline database, sync engine, thermal receipt renderer and formatting helpers.

| File | Purpose |
|---|---|
| [`axios.ts`](axios.ts) | The shared axios instance (default export `api`) |
| [`db.ts`](db.ts) | Dexie (IndexedDB) database `erpdb` (export `db`) |
| [`sync.ts`](sync.ts) | Offline saving and the sync engine |
| [`connection.ts`](connection.ts) | Whether the server can be reached: `isOnline()`, `onConnectionChange()`. The desktop app asks `/up` every 15 s while it cannot. |
| [`offlineAnswers.ts`](offlineAnswers.ts) | Answers GET requests while offline: masters and stock from Dexie; on desktop also any page opened before, per user, for 90 days |
| [`desktop.ts`](desktop.ts) | `desktop`: the Electron bridge, or undefined in a browser |
| [`thermalTemplateRenderer.ts`](thermalTemplateRenderer.ts) | Client-side thermal receipt rendering and print window |
| [`batches.ts`](batches.ts) | `batchWarning(line, batches, saleDate)`: the question to ask before selling an expired batch or a batch item with none chosen |
| [`utils.ts`](utils.ts) | Formatting, date, GST and round-off helpers |
| [`crashReport.ts`](crashReport.ts) | Sends crashes to `POST /crash-reports`; keeps them in `localStorage` while offline. `crashReportStart.ts` switches it on and must stay the first import in `main.tsx`. Used by `components/CrashBoundary.tsx`, which wraps the app and each page |
| [`constants.ts`](constants.ts) | `INDIAN_STATES` list of `{ value: '27', label: 'Maharashtra (27)' }`. It holds a **subset** of 20 states/UTs, not all GST state codes. |

## axios.ts

- `baseURL` is `${VITE_API_URL}/api/v1` when that variable is set, otherwise `/api/v1` (served through the Vite proxy in dev and Docker).
- Default headers are JSON `Content-Type` and `Accept`.
- **Request interceptor:**
  - Adds `Authorization: Bearer <localStorage.token>`.
  - Removes `Content-Type` for `FormData` so the multipart boundary is set automatically.
  - On GET requests, adds `financial_year_id` from `localStorage.selectedFY` unless the caller already passed one.
- **Response interceptor:**
  - **401:** clears `token`, `user`, `selectedFY` and `selectedDate` from `localStorage`, then hard-redirects to `/login`.
  - **Server not reached:** GETs get the offline answer if there is one, without a toast.
  - Requests with `silent: true` never show a toast.
  - **Other errors:** shows a global toast. Validation errors (`errors`) are joined into one toast; otherwise it shows `message`, "Network error — you may be offline.", or a generic message.
  - Callers that add their own `onError` toast therefore show two toasts.

## db.ts — Dexie schema

| Version | Tables (indexed fields) |
|---|---|
| 1 | `items` (company_id, name, sku, item_group_id, sync_status), `parties` (company_id, type, name, sync_status), `godowns` (company_id, branch_id), `branches`, `batches` (item_id), `purchaseOrders` (party_id, po_number, status), `purchaseInvoices` (party_id, invoice_number, status), `salesOrders` (party_id, so_number, status), `salesInvoices` (party_id, invoice_number, status), `vouchers` (voucher_number, voucher_type), `paymentReceipts` (party_id, receipt_number), `accountingGroups` (type, code). Every table has `id` as primary key plus `company_id` and `sync_status`. |
| 2 | `ledgers` (company_id, group_id, name, system_key, sync_status) |
| 3 | `itemGroups`, `units`, `financialYears`, `purchaseInvoiceLines`, `salesInvoiceLines`, `poLines`, `soLines`, `voucherLines` |
| 4 | No schema change. The upgrade clears `last_synced_at` to force a full pull, because batches are now included in `/sync/pull`. |
| 5 | `posPendingCheckouts` (id, company_id, created_at): queue of offline POS sales waiting to be replayed |
| 6 | `pendingInvoices` (id, company_id, created_at): queue of sales and purchase invoices saved offline. The upgrade clears `last_synced_at` to force a full pull. |
| 7 | `itemAlternateUnits`, `stockBalances`, and `responses` (saved GET answers, desktop only). The upgrade clears `last_synced_at` to force a full pull. |

## sync.ts — sync engine

Tested by [`tests/offline.test.mjs`](../../tests/offline.test.mjs). The Dexie tables map to API table names (`purchaseOrders` → `purchase_orders`, …).

| Function | Behaviour |
|---|---|
| `pushPendingChanges()` | Collects `sync_status: 'pending'` rows and sends `POST /sync/push { changes: [{ table, records }] }`. Skips the pull-only tables (invoices, vouchers, receipts and their lines), which the server refuses. Rows listed in the response's `failed` array become `conflict`; all others become `synced`. |
| `pullServerChanges()` | Calls `GET /sync/pull` page by page (`next_cursor` while `has_more`) and upserts each record as `synced` (server wins). Records with `deleted_at` are removed. A local row that is still `pending` is marked `conflict` instead, and the server copy is **not** stored. Saves `synced_at` only after the last page. |
| `syncAll()` | Push masters, send waiting bills, invoices and receipts, then pull. Calls made while one runs share it. |
| `bootstrapAllData()` | Clears `last_synced_at` and runs a full pull. Called after login. |
| `clearLocalData()` | Empties the synced tables and `last_synced_at` on logout. Anything not yet on the server stays and is sent when a user of the same company signs in. |
| `buildSyncRecord(data, companyId, existingId?, existingCreatedAt?)` | Builds an offline record: new `crypto.randomUUID()` unless an id is passed, `sync_status: 'pending'`, `updated_at_local`/`created_at`/`updated_at` set to now. |
| `getPendingCount()` | Pending rows in the pushable tables plus queued POS checkouts and invoices. |
| `saveMaster`, `saveDocument`, `saveCheckout` | Save on the server if it can be reached, otherwise queue. The id is made once per form, and the server saves an id only once, so sending again cannot make a second document. Refusals (4xx) are thrown. |
| `sendWaitingDocuments()` | Sends the queues to their own endpoints, oldest first. A refused one keeps its `error` and waits for the user on `/settings/unsent`; an unreachable server stops the run. |

Orchestration (when to sync) lives in [`hooks/useSync.ts`](../hooks/README.md).

## thermalTemplateRenderer.ts

A TypeScript port of the backend `ThermalTemplateRenderer.php`, so thermal receipts can be produced in the browser, including offline.

- `render(templateHtml, invoice, company, { paperSize })`:
  1. Strips `{{-- comments --}}`.
  2. Resolves `{{#if var}}…{{/if}}` blocks (nested, innermost first) against a truthy map: company/customer fields present; CGST/SGST/IGST > 0; non-zero round-off; balance due > 0.
  3. Replaces tokens: `{{company_*}}`, `{{invoice_number}}`, `{{invoice_date}}`, `{{invoice_date_formatted}}`, `{{customer_*}}`, `{{subtotal}}`, `{{cgst_total}}`, `{{sgst_total}}`, `{{igst_total}}`, `{{round_off}}`, `{{grand_total}}`, `{{balance_due}}` (each also as a `*_raw` variant), `{{amount_in_words}}` (Indian numbering), `{{items_table}}` / `{{items_list}}`, `{{gst_summary}}`, `{{paper_width}}` (58mm or 80mm).
  - `grand_total` and `round_off` are the saved amounts, so a slip always agrees with the accounts.
- `buildFallbackReceipt(invoice, company, opts)` builds a minimal monospace receipt, marked "OFFLINE RECEIPT", used for unsent bills when no template is cached.
- `openThermalPrintWindow(html, paperSize, autoPrint = true)` opens a 300px (2") or 380px (3") popup, writes the HTML, and optionally calls `print()` on load. It returns `null` if the popup is blocked.

Used by SalesInvoices (thermal preview and print), both POS pages, and ThermalTemplateEditor (live preview).

## utils.ts

| Function | Purpose |
|---|---|
| `cn(...classes)` | `clsx` + `tailwind-merge` |
| `formatCurrency(n)` | `₹1,23,456.00` (en-IN, INR) |
| `formatDate(d)` | `15 Jan 2024` (en-IN) |
| `formatTime(iso)` | `hh:mm:ss am/pm` |
| `todayLocalDate()` | Local `YYYY-MM-DD` |
| `dateToUtcIso(date)` | `YYYY-MM-DDT00:00:00+05:30`, using the browser's offset. Used when submitting document dates. |
| `apiDateToLocalDate(iso)` | API datetime → local `YYYY-MM-DD` for form inputs |
| `localDateToUtcRange(from, to)` | Local day range → `{ date_from, date_to }` UTC ISO strings (start of day, end of day). Used by report filters. |
| `periodToDateRange(period, selectedDate, fy?)` | `today` / `this_week` (Monday–Sunday) / `this_month` / `this_year` (selected FY if given, else calendar year) → UTC range. Used by dashboard widgets. |
| `fyDateBounds(fy)` | Date parts of `start_date` / `end_date` |
| `calcGST(amount, rate, isInterState)` | IGST, or CGST+SGST split 50/50, each rounded to paise |
| `round2(n)` | Rounds to paise the way the server does |
| `calcRoundOff(total)` | Custom rule: fraction **> 0.60** rounds up, otherwise rounds down. Returns `{ roundOff, netPayable }`. |
