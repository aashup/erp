# src

Application source: the entry point, top-level routing and providers, and the feature folders.

## Entry and providers

| File | Purpose |
|---|---|
| [`main.tsx`](main.tsx) | Imports `index.css`. Registers the PWA service worker (`virtual:pwa-register`, `immediate: false`) unless running in Electron. Renders `<StrictMode><ThemeProvider><App/></ThemeProvider></StrictMode>`. |
| [`App.tsx`](App.tsx) | `QueryClientProvider` (defaults: `retry: 1`, `staleTime: 30s`, `refetchOnWindowFocus: false`) → `react-hot-toast` `<Toaster>` (top-right, themed) → `BrowserRouter` → routes. Also defines `RequireAuth`, `RequirePermission` and `DocumentTitleManager`. |
| [`index.css`](index.css) | Tailwind v4 import, the `dark` custom variant (class-based), default `--color-primary-*` palette, and the `--font-family` / `--font-size-scale` CSS variables that `ThemeContext` overrides. |
| [`vite-env.d.ts`](vite-env.d.ts) | Vite and PWA client type references. |
| `assets/` | Leftover Vite boilerplate (`hero.png`, `react.svg`, `vite.svg`), none of them referenced. |

Helpers inside `App.tsx`:

- `RequireAuth` redirects to `/login` when there is no token. It is used only for the full-screen POS routes; every other protected route relies on `AppLayout`'s own redirect.
- `RequirePermission` redirects to `/` when `user.permissions` lacks the given permission.
- `DocumentTitleManager` sets `document.title` to `"<page title> | <company name>"` from `usePageTitleStore`.

## Routes

Layout `AuthLayout` (redirects to `/` if already logged in):

| Path | Page |
|---|---|
| `/login` | [auth/Login](pages/auth/README.md) |
| `/register` | [auth/Register](pages/auth/README.md) |

Layout `AppLayout` (requires auth; sidebar + header + footer):

| Path | Page | Guard |
|---|---|---|
| `/` | [dashboard/Dashboard](pages/dashboard/README.md) | |
| `/inventory/item-groups` | inventory/ItemGroups | |
| `/inventory/items` | inventory/Items | |
| `/inventory/items/new`, `/inventory/items/:itemId/edit` | inventory/ItemFormPage | |
| `/inventory/items/:itemId/batches` | inventory/ItemBatches | |
| `/inventory/items/:itemId/movements`, `/inventory/item-movements` | inventory/ItemMovements | |
| `/inventory/batches` | inventory/AllBatches | |
| `/inventory/godowns` | inventory/Godowns | |
| `/inventory/stock-summary` | inventory/StockSummary | |
| `/inventory/stock-ledger` | inventory/StockLedger | |
| `/inventory/stock-transfer` | inventory/StockTransfer | |
| `/inventory/stock-adjustment` | inventory/StockAdjustment | |
| `/inventory/opening-stock` | inventory/OpeningStock | |
| `/parties` | [Parties](pages/README.md#root-level-pages) | |
| `/branches` | Branches | |
| `/users` | Users | |
| `/groups` | Groups (roles) | |
| `/purchase/orders`, `/purchase/orders/new`, `/purchase/orders/:orderId/edit` | [purchase](pages/purchase/README.md) PurchaseOrders / PurchaseOrderFormPage | |
| `/purchase/invoices`, `/purchase/invoices/new`, `/purchase/invoices/:invoiceId/edit` | PurchaseInvoices / PurchaseInvoiceFormPage | |
| `/purchase/invoices/ocr-review` | OcrReviewPage | |
| `/sales/orders`, `/sales/orders/new`, `/sales/orders/:orderId/edit` | [sales](pages/sales/README.md) SalesOrders / SalesOrderFormPage | |
| `/sales/invoices`, `/sales/invoices/new`, `/sales/invoices/:invoiceId/edit` | SalesInvoices / SalesInvoiceFormPage | |
| `/sales/invoices/new-2` | SalesInvoiceFormPage2 | |
| `/accounting/accounts` | [accounting](pages/accounting/README.md) ChartOfAccounts | |
| `/accounting/ledgers` | Ledgers | |
| `/accounting/vouchers` | VouchersHub | |
| `/accounting/vouchers/:type` | VoucherTypeList | |
| `/accounting/vouchers/:type/new` | VoucherEntryForm | |
| `/accounting/payments` | Payments | |
| `/accounting/trial-balance` | TrialBalance | |
| `/accounting/profit-and-loss` | ProfitAndLoss | |
| `/accounting/balance-sheet` | BalanceSheet | |
| `/accounting/audit-trail` | AuditTrail | `audit.view` |
| `/reports/account-books/cash-book`, `bank-book`, `ledger`, `day-book` | [reports](pages/reports/README.md) CashBook / BankBook / LedgerBook / DayBook | |
| `/settings/base` | [Settings](pages/README.md#root-level-pages) (company/profile) | |
| `/settings/theme`, `/settings/invoice`, `/settings/thermal-templates`, `/settings/financial-years`, `/settings/units`, `/settings/inventory`, `/settings/payroll`, `/settings/tally-import`, `/settings/utility`, `/settings/utility/print-qr`, `/settings/utility/print-barcode` | [settings](pages/settings/README.md) | |
| `/payroll/departments`, `/payroll/employees`, `/payroll/runs`, `/payroll/runs/:id` | [payroll](pages/payroll/README.md) | `payroll.view` |
| `/payroll/runs/new` | GeneratePayrollRun | `payroll.create` |

Full-screen (no `AppLayout`, wrapped in `RequireAuth`):

| Path | Page |
|---|---|
| `/pos` | [pos/POSPage](pages/pos/README.md) |
| `/pos2` | [pos2/POSPage2](pages/pos2/README.md) |

Unknown paths have no catch-all route and render nothing inside the layout.

## Folders

[api](api/README.md) · [components](components/README.md) · [config](config/README.md) · [contexts](contexts/README.md) · [hooks](hooks/README.md) · [lib](lib/README.md) · [pages](pages/README.md) · [store](store/README.md) · [types](types/README.md)
