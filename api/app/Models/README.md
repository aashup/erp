# Models

Eloquent models (44). Most use the shared [traits](../Traits/README.md):

- **U** = `HasUuid`
- **S** = `HasSyncColumns`
- **C** = `BelongsToCompany` (global company scope)
- **D** = `SoftDeletes`
- **L** = Spatie `LogsActivity` (audit trail)

Schema details are in [migrations](../../database/migrations/README.md).

## Core / tenancy

| Model | Table | Traits | Key relations / notes |
|---|---|---|---|
| `Company` | `companies` | U S D L | has many users, branches, parties, items, godowns, orders, invoices, vouchers, financialYears, accountingGroups, paymentReceipts, settings. `logo_url` accessor. Observed by `CompanyObserver` (registered twice: `#[ObservedBy]` and in `AppServiceProvider`) |
| `CompanySetting` | `company_settings` | Laravel `HasUuids` | Key/value per company. `getValue`, `setValue`, `getFormattedSettings`, `getItemUnits`, `getAndIncrementVoucherIndex` (company-wide voucher counter) |
| `User` | `users` | U S D L, `HasApiTokens`, `HasRoles` | belongsTo company, branch. **Not** company-scoped. `role` enum column plus a Spatie role |
| `Role` / `Permission` | `roles` / `permissions` | U (PK `uuid`) | Extend the Spatie models |
| `Activity` | `activity_log` | C | Extends Spatie `Activity`. Guarded by `ActivityPolicy` |
| `Branch` | `branches` | U S C D L | users, godowns |
| `FinancialYear` | `financial_years` | U S C L | vouchers. Observed by `FinancialYearObserver` (creates document counters) |
| `DocumentCounter` | `document_counters` | `HasUuids` | belongsTo company, financialYear. `getAndIncrementCounter()` (no row lock) |

## Inventory

| Model | Table | Traits | Key relations |
|---|---|---|---|
| `Unit` | `units` | U S C D L | — |
| `ItemGroup` | `item_groups` | U S C D L | parent, children, items |
| `Item` | `items` | U S C D L | itemGroup, batches, stockLedger, alternateUnits |
| `ItemAlternateUnit` | `item_alternate_units` | U S D | item (`conversion_factor` to the base unit) |
| `Batch` | `batches` | U S L | item, stockLedger (company comes through the item) |
| `Godown` | `godowns` | U S C D L | branch, stockLedger |
| `StockLedger` | `stock_ledger` | U S C | item, batch, godown, creator, `reference` (morph). Append-only, signed `quantity` |

## Parties & accounting

| Model | Table | Traits | Key relations / notes |
|---|---|---|---|
| `Party` | `parties` | U S C D L | debtorLedger, creditorLedger, orders, invoices, paymentReceipts. Observed by `PartyObserver` |
| `AccountingGroup` | `accounting_groups` | U S C D L | parent, children, ledgers. `findBySystemKey($companyId, $key)` |
| `Ledger` | `ledgers` | U S C D L | group, `ledgerable` (morph to Party or Employee), voucherLines, closingBalances, creator, updater. `findBySystemKey()` |
| `LedgerClosingBalance` | `ledger_closing_balances` | U | financialYear, ledger, company. Per-FY snapshot written by the Artisan command; reports do not read it |
| `Voucher` | `vouchers` | U S C L | financialYear, lines, creator, `reference` (morph to the source document). `getTypePrefix()` maps type to `PUR/SAL/PAY/REC/JOU/CON/PRL` |
| `VoucherLine` | `voucher_lines` | U S | voucher, ledger (`debit` / `credit`) |
| `PaymentReceipt` | `payment_receipts` | U S C D L | party, creator |

## Purchase

| Model | Table | Traits | Key relations |
|---|---|---|---|
| `PurchaseOrder` | `purchase_orders` | U S C D L | financialYear, party, branch, lines (`PoLine`), purchaseInvoices |
| `PoLine` | `po_lines` | U S | purchaseOrder, item (`received_quantity`) |
| `PurchaseInvoice` | `purchase_invoices` | U S C D L | financialYear, party, branch, purchaseOrder, godown, lines, returns |
| `PurchaseInvoiceLine` | `purchase_invoice_lines` | U S | purchaseInvoice, item, batch, godown |
| `PurchaseReturn` / `PurchaseReturnLine` | `purchase_returns` / `purchase_return_lines` | U S C D L / U S | purchaseInvoice, party, lines. No controller or routes yet |
| `OcrInvoiceLog` | `ocr_invoice_logs` | U C | creator, company |

## Sales

| Model | Table | Traits | Key relations / notes |
|---|---|---|---|
| `SalesOrder` | `sales_orders` | U S C D L | financialYear, party, branch, lines (`SoLine`), salesInvoices |
| `SoLine` | `so_lines` | U S | salesOrder, item (`delivered_quantity`) |
| `SalesInvoice` | `sales_invoices` | U S C D L | financialYear, party, branch, salesOrder, godown, lines, returns. `booted()` generates a 48-char `share_token`. POS fields: `pos_held`, `pos_payment_mode`, `amount_tendered`, `change_amount` |
| `SalesInvoiceLine` | `sales_invoice_lines` | U S | salesInvoice, item, batch, godown |
| `SalesReturn` / `SalesReturnLine` | `sales_returns` / `sales_return_lines` | U S C D L / U S | salesInvoice, party, lines. No controller or routes yet |
| `ThermalTemplate` | `thermal_templates` | U S C D | creator, updater. One default per `paper_size` is enforced in the controller |

## Payroll

| Model | Table | Traits | Key relations / notes |
|---|---|---|---|
| `Department` | `departments` | U S C D | designations, employees |
| `Designation` | `designations` | U S C D | department, employees |
| `Employee` | `employees` | U S C D | department, designation, `salaryStructure` (latest active), salaryStructures, payrollEntries, salaryLedger. Observed by `EmployeeObserver` |
| `SalaryStructure` | `salary_structures` | U S C | employee. `custom_components` JSON. `gross` accessor |
| `SalaryComponentDefinition` | `salary_component_definitions` | U S C D | Custom earning/deduction headers |
| `PayrollRun` | `payroll_runs` | U S C D | entries, voucher, approvedBy. `month_name` and `period_label` accessors |
| `PayrollEntry` | `payroll_entries` | U S | payrollRun, employee, paymentVoucher. Snapshot of `custom_components` |
