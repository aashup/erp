# types

Shared TypeScript interfaces mirroring the API's JSON. Everything lives in [`index.ts`](index.ts) and is imported as `@/types`.

| Group | Interfaces |
|---|---|
| Sync base | `SyncColumns` (`sync_status: 'pending'\|'synced'\|'conflict'`, `device_id`, `synced_at`, `updated_at_local`, `created_at`, `updated_at`). Most entities extend it and declare their own `id`. There is no `failed` status in the type, even though the root guide lists one. |
| Tenant / auth | `Company`, `User` (includes `permissions?: string[]` and `company?`), `Permission` and `Role` (keyed by `uuid`, not `id`), `Branch`, `LoginResponse`, `RegisterResponse` |
| Masters | `FinancialYear`, `DocumentCounter`, `ItemGroup`, `Item`, `ItemAlternateUnit`, `Unit`, `UnitOption`, `Batch`, `Godown`, `Party` |
| Purchase | `PurchaseOrder`, `PoLine`, `PurchaseInvoice`, `PurchaseInvoiceLine` |
| Sales | `SalesOrder`, `SoLine`, `SalesInvoice` (includes `share_token`, `round_off`, `balance_due`), `SalesInvoiceLine` |
| Accounting | `AccountingGroup`, `Ledger`, `Voucher`, `VoucherLine`, `PaymentReceipt` |
| Stock reports | `StockLedgerEntry`, `StockSummaryRow`, `ReorderAlert` |
| Financial reports | `TrialBalanceRow`/`TrialBalanceResponse`, `PnlRow`/`ProfitAndLossResponse`, `BalanceSheetRow`/`BalanceSheetResponse`, `PartyLedgerRow`/`PartyLedgerResponse`, `LedgerTransactionRow`/`LedgerTransactionsResponse`, `BookLedgerInfo`, `CashBookResponse`, `BankOption`, `BankBookResponse`, `DayBookLine`, `DayBookEntry`, `DayBookResponse` |
| Settings / printing | `InvoiceTemplate`, `CompanySettings` (open key/value map with typed `default_invoice_template`, `item_units`, `thermal_printer_paper_size`), `ThermalTemplate` |
| Payroll | `Department`, `Designation`, `Employee`, `AdvanceVoucherRow`, `SalaryComponentDefinition`, `CustomComponent`, `SalaryStructure`, `PayrollEntry`, `PayrollRun` |
| POS offline | `POSPendingCheckout` (`id`, `company_id`, `payload`, `created_at`), stored in Dexie `posPendingCheckouts` |
| Invoice offline | `PendingInvoice` (`id`, `company_id`, `kind`, `op`, `payload`, `created_at`), stored in Dexie `pendingInvoices` |
| Wrappers | `ApiResponse<T>`, `PaginatedResponse<T>` |

Module-specific types are also declared next to their API wrappers: the audit-trail types in [`api/accounting.ts`](../api/accounting.ts), dashboard stats in [`api/dashboard.ts`](../api/dashboard.ts), OCR results in [`api/ocr.ts`](../api/ocr.ts), the POS checkout payload in [`api/pos.ts`](../api/pos.ts), and Tally previews in [`api/tallyImport.ts`](../api/tallyImport.ts).
