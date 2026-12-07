# dashboard

The home page (`/`).

| Page | Route | What it does | API |
|---|---|---|---|
| [`Dashboard.tsx`](Dashboard.tsx) | `/` | Shows a welcome header, then: a count row (items, parties, purchase orders, sales invoices, using each list's `total` from a `per_page=1` query, or `per_page=5` for invoices); six financial KPI widgets; a sales/purchase chart; Quick Actions; sync status; low-stock alerts; and the 5 most recent sales invoices. | `itemsApi.list`, `partiesApi.list`, `purchaseOrdersApi.list`, `salesInvoicesApi.list`; widgets call `dashboardApi`, `reportsApi.profitAndLoss` and `stockLedgerApi.reorderAlerts` |

Notes:
- The PO and invoice count queries include `selectedFY?.id` in their keys. The item and party counts do not, since those are not FY-scoped.
- `useSync()` runs here as well as in the Header, so the dashboard has its own sync timers and pending count.

Widgets are documented in [widgets/README.md](widgets/README.md).
