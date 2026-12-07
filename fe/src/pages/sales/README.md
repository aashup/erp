# sales

Sales orders, sales invoices and invoice printing. APIs come from [`api/sales.ts`](../../api/sales.ts).

| File | Route | What it does | API | Notes |
|---|---|---|---|---|
| [`SalesOrders.tsx`](SalesOrders.tsx) | `/sales/orders` | SO list with FilterPanel (dates, customer, status), sort, status change, edit, delete, and a customer-ledger link | `salesOrdersApi.list/updateStatus/delete`, `partiesApi.list` | Offline-aware list (`db.salesOrders`); New, Edit and Delete are disabled offline. Perms `sales.*`. |
| [`SalesOrderFormPage.tsx`](SalesOrderFormPage.tsx) | `/sales/orders/new`, `/sales/orders/:orderId/edit` | Customer (inline "Add New Customer"), date within the FY, and lines (item, qty, rate, discount, GST) with stock on hand shown | `salesOrdersApi.get/create/update`, `itemsApi.list`, `partiesApi.list({type:customer})`, `stockLedgerApi.summary` | Online only. |
| [`SalesInvoices.tsx`](SalesInvoices.tsx) | `/sales/invoices` | Invoice list with FilterPanel, sort, multi-select **bulk cancel** (confirmed invoices only), edit, delete, and a customer-ledger link. An in-file **ReceiptDialog** records a customer receipt against a cash/bank ledger and shows the party's ledger balance. Has **printing actions** (below) and two "new" buttons: **New Invoice** (`/sales/invoices/new`) and **SI-2** (`/sales/invoices/new-2`). | `salesInvoicesApi.list/delete/bulkCancel/get/downloadPdf/getHtml/getThermalHtml`, `paymentReceiptsApi.create`, `reportsApi.partyLedger`, `ledgersApi.list`, `companySettingsApi.get`, `thermalTemplatesApi.list` | Offline-aware list (`db.salesInvoices`). The status-change dropdown is commented out because invoices default to `confirmed`. |
| [`SalesInvoiceFormPage.tsx`](SalesInvoiceFormPage.tsx) | `/sales/invoices/new`, `/sales/invoices/:invoiceId/edit` | Customer (inline add), invoice date within the FY, and per line: godown, item, unit (base + alternates; default-sale unit preselected), qty, rate per base unit, discount, GST. Inter-state is auto-detected from the customer's state. | `salesInvoicesApi.get/create/update`, `itemsApi.list`, `godownsApi.list`, `partiesApi.list`, `stockLedgerApi.summary` | The FY is resolved server-side from `invoice_date`. Has an offline save path (Dexie `salesInvoices` + `salesInvoiceLines`), but the list disables "New Invoice" offline. |
| [`SalesInvoiceFormPage2.tsx`](SalesInvoiceFormPage2.tsx) | `/sales/invoices/new-2` | Alternative invoice-entry layout with the same API and fields, plus a `calcRoundOff` round-off display. | same as above | Online only; no edit route of its own (edit always opens the first form). |

## Printing (from the invoice list)

There are two separate systems; see the root [`claude.md`](../../../../claude.md).

| Action | Flow |
|---|---|
| **Download Invoice** (A4 PDF) | `salesInvoicesApi.downloadPdf(id)` → `GET /sales-invoices/{id}/pdf` (blob) → saved as `Invoice-{id}.pdf`. The server picks the company's default A4 template. |
| **Print Invoice** (A4 HTML) | `salesInvoicesApi.getHtml(id)` → `GET /sales-invoices/{id}/html` → written into a `window.open('')` popup → `print()` |
| **Thermal Preview / Print to Thermal** | Paper size comes from `company_settings.thermal_printer_paper_size` (default `2inch`). If a `thermal_templates` row with `is_default` exists for that size, the page fetches the invoice and renders the template **client-side** with [`lib/thermalTemplateRenderer`](../../lib/README.md). Otherwise it falls back to the server's built-in Blade view via `getThermalHtml` (`?template=thermal&paper_size=`). The result opens in `openThermalPrintWindow` (preview without auto-print, or print). |

The client-side path means a custom thermal template is rendered by the TS port, not by the backend `ThermalTemplateRenderer.php`. The two must stay in sync.
