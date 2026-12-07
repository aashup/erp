# accounting

Tally/Marg-style accounting screens: the chart of accounts, ledgers, voucher entry and lists, the financial statements, and the audit trail. Voucher entry forms are documented in [vouchers/README.md](vouchers/README.md).

## Routed pages

| Page | Route | What it does | API | Notes |
|---|---|---|---|---|
| [`ChartOfAccounts.tsx`](ChartOfAccounts.tsx) | `/accounting/accounts` | Collapsible tree of accounting groups grouped by type (asset/liability/equity/income/expense), with each group's ledgers as leaf rows. Create/edit/delete groups through a modal with a parent picker. | `accountingGroupsApi.*` | `is_system` groups are badged; they cannot be deleted and certain fields are locked. Perms `accounting.*`. Page title is "Accounting Groups". |
| [`Ledgers.tsx`](Ledgers.tsx) | `/accounting/ledgers` | Ledger list (search, group filter, sort) and create/edit modal: name, alias, group, opening balance + Dr/Cr + date, bill-wise, cost-centre, allow manual entry. | `ledgersApi.*`, `accountingGroupsApi.list` | Hand-rolled offline support rather than `useOfflineListQuery`. Offline it reads `db.ledgers`; online it caches results into Dexie. Create/update fall back to `buildSyncRecord`, but the buttons are disabled offline. Delete needs network. |
| [`VouchersHub.tsx`](VouchersHub.tsx) | `/accounting/vouchers` | Card grid of voucher types: Contra (F4), Payment (F5), Receipt (F6), Journal (F7). Each card opens its list. | none | Sales and Purchase cards are commented out; those vouchers are auto-posted from invoices. |
| [`VoucherTypeList.tsx`](VoucherTypeList.tsx) | `/accounting/vouchers/:type` | Paginated, searchable list of vouchers of one type with a date-range FilterPanel and a detail modal showing the lines. "New" goes to `/accounting/vouchers/:type/new`. | `vouchersApi.list({ voucher_type, date_from, date_to })` | The default range is the selected FY, but it is captured once in `useState`, so switching FY while on the page keeps the old range. Dates are sent as plain `YYYY-MM-DD`, not via `localDateToUtcRange`. |
| [`VoucherEntryForm.tsx`](VoucherEntryForm.tsx) | `/accounting/vouchers/:type/new` | Dispatcher: `payment` → PaymentVoucherForm, `receipt` → ReceiptVoucherForm, `contra` → ContraVoucherForm, anything else → JournalVoucherForm with `voucherType`. | none | |
| [`Payments.tsx`](Payments.tsx) | `/accounting/payments` | Party payment/receipt records (`payment_receipts`): list plus create modal (party, type, number, date, amount, mode, reference, bank, notes). | `paymentReceiptsApi.list/create/delete`, `partiesApi.list` | Not in the sidebar (menu entry commented out). |
| [`TrialBalance.tsx`](TrialBalance.tsx) | `/accounting/trial-balance` | Builds a group → ledger tree from flat rows with aggregated opening, period Dr/Cr and closing amounts. Hide-zero is on by default, with an "All accounts have zero balance…" empty state and a "Show all accounts" button. Shows a Dr/Cr difference warning, a FilterPanel date range, and a ledger drill-down slide-over. | `reportsApi.trialBalance`, `reportsApi.ledgerTransactions` | Query key includes `selectedFY?.id`. |
| [`ProfitAndLoss.tsx`](ProfitAndLoss.tsx) | `/accounting/profit-and-loss` | Trading and P&L layout with income/expense trees, Opening and Closing Stock rows, net profit/loss, hide-zero, date filter and ledger drill-down. | `reportsApi.profitAndLoss`, `reportsApi.ledgerTransactions` | Query key lacks `selectedFY?.id`; it relies on the Header's global invalidation and axios FY injection. |
| [`BalanceSheet.tsx`](BalanceSheet.tsx) | `/accounting/balance-sheet` | Assets vs Liabilities+Equity trees. Net balances use each side's natural direction, and negative contra balances (e.g. ITC under Duties & Taxes) are shown in parentheses. Closing stock is added to assets and net profit/loss to liabilities. Hide-zero, date filter, ledger drill-down. | `reportsApi.balanceSheet`, `reportsApi.ledgerTransactions` | Same query-key caveat as P&L. |
| [`AuditTrail.tsx`](AuditTrail.tsx) | `/accounting/audit-trail` | Paginated activity log with filters (date range, user, subject type, event, search) and an expandable before/after diff per entry. | `reportsApi.auditTrail`, `reportsApi.auditTrailFilters` | Route guarded by `audit.view`. Key includes `selectedFY?.id`. |

## Unrouted / legacy

| File | Status |
|---|---|
| [`VouchersEntry.tsx`](VouchersEntry.tsx) | Older all-in-one voucher screen with tabs for journal, payment and receipt. Not imported by `App.tsx` and **dead code**. It is the only user of `PaymentVoucherDetailModal`. |
| [`JournalEntries.tsx`](JournalEntries.tsx) | Older voucher list plus journal create modal. Not routed or imported; **dead code**. |
