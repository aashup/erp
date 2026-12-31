# Services

Business logic shared by controllers: journal posting, invoice rendering, payroll maths, Tally import and the default chart of accounts.

| File | Purpose |
|---|---|
| [`AccountingService.php`](AccountingService.php) | Auto-creates balanced vouchers (double entry) for business documents |
| [`InvoiceAmounts.php`](InvoiceAmounts.php) | Line amounts, invoice totals and round-off, in whole paise. Sales round to whole rupees |
| [`InvoicePdfService.php`](InvoicePdfService.php) | A4 PDF and HTML rendering of a sales invoice from a Blade template |
| [`PdfRenderer.php`](PdfRenderer.php) | Blade view to PDF download: DomPDF, or mPDF when the page contains Hindi. mPDF gets the view with `$mpdf = true` |
| [`InvoiceTemplateRegistry.php`](InvoiceTemplateRegistry.php) | Static list of Blade invoice templates (slug to view) |
| [`ThermalTemplateRenderer.php`](ThermalTemplateRenderer.php) | Renders user-editable thermal HTML templates by `{{variable}}` substitution |
| [`PayrollService.php`](PayrollService.php) | Generates payroll runs and computes entries with Indian statutory deductions |
| [`DefaultGroupsService.php`](DefaultGroupsService.php) | Loads the Tally-style chart of accounts and system ledgers for a company |
| [`DefaultRolesService.php`](DefaultRolesService.php) | The permission list, and each company's own admin, manager, accountant and salesman roles |
| [`TallyImportService.php`](TallyImportService.php) | Fetches, parses and imports Tally Prime data over XML/HTTP or ODBC |

## AccountingService

Every posting method creates a `Voucher` (`source = 'auto'`, `is_posted = true`, `reference_type`/`reference_id` pointing at the source document) plus `VoucherLine`s inside a DB transaction. It returns `null`, and posts nothing, if a required ledger or FY is missing. System ledgers are looked up with `Ledger::findBySystemKey()` (see `DefaultGroupsService`).

| Method | Dr | Cr | FY used |
|---|---|---|---|
| `postSalesInvoice($invoice, $userId)` | Party `debtor_ledger_id` (grand_total). Round Off when `round_off < 0` | `sales_account` (taxable_amount), `output_cgst/sgst/igst`. Round Off when `round_off > 0` (the `round_off` ledger is lazily created under Indirect Income) | `$invoice->financialYear` |
| `postPurchaseInvoice($invoice, $userId)` | `purchase_account` (taxable_amount), `input_cgst/sgst/igst` | Party `creditor_ledger_id` (grand_total). Any paisa difference goes to Round Off | `$invoice->financialYear` |
| `postPayment($companyId, $party, $amount, $mode, $date, …)` | Party creditor ledger (debtor ledger if it has none) | Cash (`cash`) or the first ledger under the `bank_account` group (for bank, cheque, upi and other modes) | `getCurrentFY($date)` |
| `postReceipt(...)` | Cash/Bank | Party debtor ledger (creditor ledger if it has none) | `getCurrentFY($date)` |
| `postPayroll($run, $userId)` (type `payroll`, prefix `PRL`) | `salary_expense` (gross + employer PF + employer ESI) | Each employee's salary ledger (net). `salary_payable` (TDS, and the fallback for employees without a ledger). `pf_payable`, `esi_payable` (employee + employer), `pt_payable` | `getCurrentFY` |
| `postPayrollPayment($run, $entries, $paymentLedger, $userId)` | Employee salary ledgers (net) | Chosen cash/bank ledger | Today |
| `postAdvancePayment($employee, $paymentLedger, $amount, $date, …)` (`source = 'advance'`) | `employee_advances_account` (lazily created under group code 1240 or 1200) | Cash/bank ledger | `getCurrentFY($date)` |

- `getCurrentFY()` finds the FY that covers the date, otherwise **falls back to the `is_current` FY**.
- Voucher numbers come from `generateVoucherNumber()`, which uses `CompanySetting::getAndIncrementVoucherIndex()` and `Voucher::getTypePrefix()` to produce `SAL-00001`. This is a company-wide sequence, not per FY. The voucher-type rows in `document_counters` are not used for this.

## LedgerOpenings

Opening balance of every ledger on a report's first day, worked out live from posted entries:

- Assets, liabilities and equity carry on from year to year. Income and expenses start again each FY.
- Earlier years' profit or loss opens in the system ledger `profit_and_loss` ("Profit & Loss A/c", under Reserves & Surplus) until a journal moves it to Capital. Older companies get this ledger the first time it is needed.
- Opening stock entries count as held from the first moment of their FY, never as profit. Until Capital's opening balance includes their value, the reports show it as a difference.
- Stock held when the FY began opens in the `stock` ledger. The balance sheet leaves it out, because it shows closing stock on its own line.
- An income or expense ledger's own `opening_balance` belongs to the year of its `opening_date` or, without one, of the company's first entry.

## InvoicePdfService

- `download(SalesInvoice $invoice, ?string $slug = null): Response` loads lines, items, batches, godowns, party and branch, then resolves the template: the `$slug` argument, else the `default_invoice_template` setting, else `pharma-distributor`. It renders A4 portrait.
- `generateHtml($invoice, ?$slug, ?$paperSize)` renders the same data as an HTML string. It is used for browser print and the built-in thermal fallback, with `paperSize` defaulting to `2inch`.
- Round-off rule: a fractional part above 0.60 rounds up, otherwise it rounds down. Amount in words comes from [`NumberToWords`](../Helpers/README.md).

## InvoiceTemplateRegistry

Static registry. The templates are `pharma-distributor` (the fallback), `aidway-biotech` and `thermal`, all under [`resources/views/invoices/templates`](../../resources/views/README.md). Methods: `getAll()`, which returns metadata for `GET /invoice-templates`, `getViewName($slug)` (unknown slugs fall back to the first entry) and `exists($slug)`. There is no `invoice_templates` table and no `default.blade.php`.

## ThermalTemplateRenderer

`render(ThermalTemplate $template, SalesInvoice $invoice, Company $company): string`

1. Strips `{{-- comments --}}` and resolves `{{#if var}}…{{/if}}` blocks (nested, innermost first) against a truthy map.
2. Runs `str_replace` on these variables: `company_*`, `invoice_number`, `invoice_date[_formatted]`, `customer_*`, `subtotal`, `cgst/sgst/igst_total`, `round_off`, `grand_total`, `balance_due` (each also has a `*_raw` variant), `amount_in_words`, `items_table` (alias `items_list`) and `gst_summary`. The last two are generated HTML tables.

Round-off here uses plain `round()`. This differs from the 0.60 rule in `InvoicePdfService`.

## PayrollService

- `generate($companyId, $month, $year, $workingDays = 26)` creates a draft `PayrollRun` and one `PayrollEntry` per active employee with a salary structure. `present_days` starts equal to `workingDays`.
- `recomputeEntry(PayrollEntry $entry)` recomputes the entry after `present_days` changes, then calls `recalculateTotals()`.
- `recalculateTotals(PayrollRun $run)` sums the entries back into the run totals.

Rules:

- Earnings, including custom earning components, are pro-rated by `present/working`. Custom deductions, PT and TDS are fixed amounts.
- PF: employee 12% of basic, employer 13% of basic, when `is_pf_applicable`.
- ESI: employee 0.75% and employer 3.25% of gross, only when gross is at most 21,000 and `is_esi_applicable`.
- Custom components are snapshotted into `payroll_entries.custom_components`.

## DefaultGroupsService

`load($companyId)` is idempotent: it skips the load if the `default_groups_loaded` setting is set. In three passes it creates the root groups (Fixed Assets 1000 … Indirect Expenses 5200), then the sub-groups (Bank Accounts, Cash-in-hand, Sundry Debtors/Creditors, Duties & Taxes, Salary, …), then the system ledgers:

`capital_account`, `sales_account`, `purchase_account`, `round_off`, `salary_expense`, `bank_account` ("HDFC Bank"), `cash`, `stock`, `output_/input_ cgst/sgst/igst`, `pf_payable`, `esi_payable`, `pt_payable`, `salary_payable`.

It is called by `CompanyObserver`, `AccountingGroupSeeder` and `POST accounting-groups/load-defaults`.

## TallyImportService

The connection comes from the company setting `tally_server_url` (default `http://localhost:9000`).

- **XML over HTTP:** `testConnection`, `fetchGroups`, `fetchLedgers`, `fetchStockItems` and `fetchVouchers($url, $from, $to)` build Tally XML envelopes and POST them.
- **ODBC:** `testOdbcConnection`, `fetchLedgersOdbc`, `fetchStockItemsOdbc` and `fetchVouchersOdbc`. These need the `odbc` PHP extension and the Tally ODBC driver.
- **Parsers** (also usable for uploaded files): `parseGroupsXml`, `parseLedgersXml`, `parseStockItemsXml`, `parseVouchersXml`.
- **Importers:**
  - `importLedgers` creates a Party or Ledger and skips names that already exist.
  - `importStockItems` creates the ItemGroup and Unit if missing, then the Item.
  - `importVouchers` always creates the voucher and rejects it if it is unbalanced by more than 0.02. Numbers come from the same company-wide voucher index.

All importers return `{created, skipped, failed, errors[], created_names[]}`. More detail is in [`api/CLAUDE.md`](../../CLAUDE.md#tally-import-module).
