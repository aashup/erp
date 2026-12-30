# pos

Full-screen Point of Sale at `/pos`. It renders outside `AppLayout` and is wrapped in `RequireAuth`; the page also checks `pos.view` itself. A second layout lives in [`../pos2`](../pos2/README.md).

| File | Props | Purpose |
|---|---|---|
| [`POSPage.tsx`](POSPage.tsx) | route | Orchestrates the cart, customer, payment, hold/resume, reprint, WhatsApp share, printing and offline queueing (details below). |
| [`POSItemSearch.tsx`](POSItemSearch.tsx) | `godownId`, `onAdd(item)`, `searchRef` | Item grid with category tabs from `itemGroupsApi.list`. Searches via `posApi.searchItems` (debounced). **Barcode-scanner detection**: 6 or more characters arriving under 100 ms apart trigger an immediate lookup and a beep. Online only; there is no Dexie fallback. |
| [`POSCart.tsx`](POSCart.tsx) | `lines`, `isInterState`, `onQtyChange`, `onDiscChange`, `onRemove` | Cart lines with qty and discount % editing. Shows taxable, CGST/SGST or IGST, round-off (`calcRoundOff`) and net payable. |
| [`POSCustomerBar.tsx`](POSCustomerBar.tsx) | `customer`, `onCustomerChange` | Customer search (`partiesApi.list`) and quick-add (`posApi.quickParty`). Shows the live ledger balance (`partiesApi.balance`). Defaults to walk-in. |
| [`POSPaymentModal.tsx`](POSPaymentModal.tsx) | `grandTotal`, `netPayable`, `roundOff`, `customer`, `onConfirm(payments, tendered, change, postPayment?)`, `onClose`, `loading?` | Tabs: Cash (quick-amount buttons and change), UPI, Card, Split (multiple modes, including a "lend" credit portion for registered customers), and **Post** (on credit, registered customers only). Exports `PaymentEntry`. |
| [`POSHeldBills.tsx`](POSHeldBills.tsx) | `open`, `onClose`, `onResume(invoice)`, `refreshKey?` | Drawer that merges server held bills (`posApi.getHeld`) with offline held bills from Dexie `salesInvoices`. Delete is local for unsynced bills and `posApi.deleteHeld` otherwise. |
| [`POSReprintPanel.tsx`](POSReprintPanel.tsx) | `open`, `onClose`, `onPrint(id)`, `onWhatsApp(invoice)` | Searchable list of recent invoices (`salesInvoicesApi.list`) with reprint and WhatsApp actions. |

## POSPage behaviour

- **On mount:**
  - Loads company settings (`thermal_printer_paper_size`) and the default godown (`is_default`, else the first one).
  - Counts held bills (server + Dexie).
  - `default_invoice_template` is **not** read here, although the project guide says it is.
- **Keyboard:** F2 focuses search, Esc closes the top modal, Ctrl+H holds the bill, Ctrl+P opens reprint, Ctrl+Enter opens payment, Ctrl+X exits to `/`. A fullscreen toggle is also available.
- **Intra/inter-state** is a manual toggle that switches GST between CGST+SGST and IGST.
- **Negative stock:** adding beyond the available stock prompts for confirmation.
- **Checkout online:** `posApi.checkout` → store the invoice in Dexie as `synced` → success modal (print / WhatsApp).
- **Checkout offline:**
  1. Builds a full local invoice with lines via `buildSyncRecord`.
  2. Writes it to `db.salesInvoices` as a placeholder.
  3. Enqueues the checkout payload in `db.posPendingCheckouts` under the same id.
  4. `sendWaitingDocuments()` later replays it through `/pos/checkout`.
- **Hold:** online it calls `posApi.hold`; offline it saves a local draft invoice in Dexie.
- **Print (thermal):**
  - **Online:** fetch the invoice and thermal templates, and cache the templates in `localStorage.pos_thermal_templates`. If a default template exists for the paper size, render it client-side with `thermalTemplateRenderer.render`. Otherwise fetch the server's built-in thermal HTML (`/sales-invoices/{id}/html?template=thermal`). Print through `openThermalPrintWindow`.
  - **Offline:** only the last in-memory invoice can be printed, using a cached template or `buildFallbackReceipt`.
- **WhatsApp:** opens `wa.me` with an invoice summary and a public link `${origin}/api/v1/public/invoices/{share_token}`. In the desktop app the origin is the chosen server's address.
