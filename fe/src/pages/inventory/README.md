# inventory

Item master, batches, godowns, stock operations and stock reports. All APIs come from [`api/inventory.ts`](../../api/inventory.ts). Lookup lists are cached under the shared keys `['items-all']` and `['godowns-all']`.

| Page | Route | What it does | API | Notes |
|---|---|---|---|---|
| [`Items.tsx`](Items.tsx) | `/inventory/items` | Item list with search and filters (SKU, group, unit, status) and server-side sort. Batch-tracked items show a **Batch** badge and a batches button. Edit and delete actions. | `itemsApi.list/delete`, `itemGroupsApi.list`, `unitsApi.list` | Offline-aware list (`useOfflineListQuery`, `db.items`). Add/Edit/Delete are disabled offline. Perms `inventory.*`. |
| [`ItemFormPage.tsx`](ItemFormPage.tsx) | `/inventory/items/new`, `/inventory/items/:itemId/edit` | Full-page item form: name, SKU, HSN, base unit, group, IGST/CGST/SGST %, MRP, purchase and selling price, reorder level, **"Track batches & expiry"** checkbox, and an **alternate units** grid (unit, conversion factor, selling price, default-for-purchase, default-for-sale). | `itemsApi.get/create/update`, `itemGroupsApi.list`, `unitsApi.list` | Inline "add unit" and "add group" through the quick-create modals. |
| [`ItemBatches.tsx`](ItemBatches.tsx) | `/inventory/items/:itemId/batches` | Batch CRUD for one item: batch number, manufacture and expiry dates (expiry must be on or after manufacture), purchase and selling price. Expiry badges: Expired, Expiring Soon (≤ 30 days), OK, No Expiry. Alert banners for expired or expiring batches. | `itemsApi.get`, `batchesApi.list/create/update/delete` | |
| [`AllBatches.tsx`](AllBatches.tsx) | `/inventory/batches` | Every batch across items (menu: "Item Batches"), with the same expiry badges and create/edit/delete. The item picker is limited to batch-tracked items. | `batchesApi.listAll/create/update/delete`, `itemsApi.list({ is_batch_tracked: 1 })` | |
| [`ItemGroups.tsx`](ItemGroups.tsx) | `/inventory/item-groups` | Collapsible tree of item groups with create/edit/delete. The parent picker excludes the group itself. | `itemGroupsApi.*` | The comment says descendants are excluded, but the code only blocks the group itself. |
| [`Godowns.tsx`](Godowns.tsx) | `/inventory/godowns` | Godown (warehouse) list and modal: name, code, address, default flag. | `godownsApi.*` | Offline-aware like Items. Listed in the menu under **Settings**. |
| [`StockSummary.tsx`](StockSummary.tsx) | `/inventory/stock-summary` | Current stock per item with search, godown filter and sort. A row click opens the item's movements. | `stockLedgerApi.summary`, `godownsApi.list` | |
| [`StockLedger.tsx`](StockLedger.tsx) | `/inventory/stock-ledger` | Append-only stock movement log filtered by item, godown, movement type and date range. | `stockLedgerApi.list` | |
| [`ItemMovements.tsx`](ItemMovements.tsx) | `/inventory/items/:itemId/movements`, `/inventory/item-movements` | One item's movements with a running balance, filtered by godown and date. The item can be chosen when there is no `:itemId`. | `stockLedgerApi.itemMovements`, `itemsApi.list`, `godownsApi.list` | Not in the menu. |
| [`OpeningStock.tsx`](OpeningStock.tsx) | `/inventory/opening-stock` | Multi-row entry (item, godown, qty, rate). Valid rows are posted one by one. | `stockLedgerApi.createOpening` | Reached from Settings → Inventory. Perm `inventory.create`. Does not send `batch_id`. |
| [`StockAdjustment.tsx`](StockAdjustment.tsx) | `/inventory/stock-adjustment` | Add or reduce stock (item, godown, type, qty, rate, narration), with a list of past adjustments. | `stockLedgerApi.createAdjustment`, `stockLedgerApi.list` | No in-page permission check. No batch selection. |
| [`StockTransfer.tsx`](StockTransfer.tsx) | `/inventory/stock-transfer` | Move quantity between godowns (item, from, to, qty, rate, narration), with a list of past transfers. | `stockLedgerApi.createTransfer`, `stockLedgerApi.list` | Reached from Settings → Inventory. No batch selection. |

Stock mutations invalidate `['stock-ledger']` and `['stock-summary']`.

The backend accepts an optional `batch_id` on opening, adjustment and transfer entries, but none of these pages expose it. Batches are only selected in purchase invoices.
