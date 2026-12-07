# widgets

Dashboard cards rendered by [`Dashboard.tsx`](../Dashboard.tsx). Period-based widgets use [`PeriodFilter`](PeriodFilter.tsx) (Today, This Week, This Month, This Year). They convert the period to a UTC range with `periodToDateRange(period, workingDate, selectedFY)`, where "This Year" means the selected FY.

| File | Props | Data source | Shows |
|---|---|---|---|
| [`CountStatsRow.tsx`](CountStatsRow.tsx) | `itemsTotal`, `partiesTotal`, `posTotal`, `invoicesTotal` | parent | Four count tiles |
| [`TotalSalesWidget.tsx`](TotalSalesWidget.tsx) | none | `dashboardApi.stats` | Total sales for the period (default: This Year) |
| [`NetRevenueWidget.tsx`](NetRevenueWidget.tsx) | none | `dashboardApi.stats` | Net revenue |
| [`TotalPurchaseWidget.tsx`](TotalPurchaseWidget.tsx) | none | `dashboardApi.stats` | Total purchases |
| [`ProfitLossWidget.tsx`](ProfitLossWidget.tsx) | none | `reportsApi.profitAndLoss` | Net profit or loss |
| [`PayableTaxWidget.tsx`](PayableTaxWidget.tsx) | none | `dashboardApi.stats` | GST payable after ITC, with breakdown |
| [`CollectionWidget.tsx`](CollectionWidget.tsx) | none | `dashboardApi.collection` | Collections for the period (default: Today) |
| [`SalesPurchaseChart.tsx`](SalesPurchaseChart.tsx) | none | `dashboardApi.chart(months)` (key includes `selectedFY?.id`) | Monthly sales, purchase and revenue chart in `react-chartjs-2`, with a selectable month span and bar/stacked/line/area type |
| [`QuickActions.tsx`](QuickActions.tsx) | none | static | Links to `/sales/invoices`, `/purchase/orders`, `/inventory/items`, `/parties`. These are the list pages, not the "new" forms. |
| [`AlertsSync.tsx`](AlertsSync.tsx) | `pendingCount`, `isSyncing`, `lastSync` | parent (`useSync`) | Pending-sync warning and last-sync time |
| [`LowStockAlerts.tsx`](LowStockAlerts.tsx) | none | `stockLedgerApi.reorderAlerts` | Items at or below reorder level, with a link to Stock Summary. It declares its own local `ReorderAlert` interface. |
| [`RecentInvoices.tsx`](RecentInvoices.tsx) | `invoices` | parent | Five latest sales invoices |
| [`PeriodFilter.tsx`](PeriodFilter.tsx) | `value`, `onChange` | none | Period pill selector; exports the `Period` type and `periodLabels` |

## Unused duplicates

These files are not imported anywhere. They are older self-fetching variants of the widgets above.

| File | Equivalent in use |
|---|---|
| [`AlertsSyncWidget.tsx`](AlertsSyncWidget.tsx) | `AlertsSync` |
| [`QuickActionsWidget.tsx`](QuickActionsWidget.tsx) | `QuickActions` |
| [`RecentInvoicesWidget.tsx`](RecentInvoicesWidget.tsx) | `RecentInvoices` |
