# V1

All JSON API controllers, served under `/api/v1` (see [`routes/api.php`](../../../../../routes/api.php) and the [routes README](../../../../../routes/README.md)). Everything except `register`, `login` and `public/invoices/{token}` sits behind `auth:sanctum`.

## Conventions

- Controllers extend [`Controller`](../../Controller.php), which uses the `AuthorizesRequests` and `ValidatesRequests` traits. Most actions call `$this->authorize()` against a [policy](../../../../Policies/README.md).
- Validation is inline (`$request->validate([...])`). Only auth uses [Form Requests](../../../Requests/README.md).
- Responses are `response()->json(['data' => ...])` or a paginator.
- Tenancy comes from the [`BelongsToCompany`](../../../../Traits/README.md) global scope plus explicit `company_id` checks in policies.
- Auto-journal posting goes through [`AccountingService`](../../../../Services/README.md).

## Controllers

| Controller | Responsibility | Main endpoints | Authorization |
|---|---|---|---|
| `AuthController` | Register a company with its first admin user, log in (Sanctum token per `device_name`), profile, avatar, password, logout | `POST register`, `POST login`, `GET me`, `PUT auth/profile`, `POST auth/profile/avatar`, `PUT auth/password`, `POST logout`, `POST logout-all` | Public / authenticated. Responses include `permissions` from `getAllPermissions()` |
| `DashboardController` | KPI stats, sales/purchase chart, collections | `GET dashboard/stats`, `dashboard/chart`, `dashboard/collection` | Needs any of `sales.view`, `purchase.view`, `accounting.view` |
| `SyncController` | Offline sync. `push` upserts by UUID and marks rows synced. It refuses invoices, vouchers and receipts (and their lines), which must go through their own endpoints so numbering, stock and accounting are applied. It forces `company_id` to the caller's company, rejects records (or line-item parents) owned by another company, and needs `<module>.create` for new rows or `<module>.edit` for existing ones. `pull` returns changes since `last_synced_at` in pages (`limit`, default 1000): repeat with `cursor=next_cursor` while `has_more`, then store `synced_at`. It also returns `stock_balances` (current stock per item, godown and batch) | `POST sync/push`, `GET sync/pull` | Per-record permission check in `push` (see above). Company tables are filtered by `company_id`; line tables are filtered through the parent relation |
| `UnitController` | Units of measure master | `apiResource units` | `UnitPolicy` (inventory.*) |
| `ItemGroupController` | Item group tree | `apiResource item-groups` | `ItemGroupPolicy` |
| `ItemController` | Item master (HSN, GST split, prices, reorder level, batch tracking, alternate units) | `apiResource items` | `ItemPolicy` |
| `GodownController` | Warehouses | `apiResource godowns` | `GodownPolicy` |
| `StockLedgerController` | Stock movements, summary, opening stock, adjustment, godown transfer, reorder alerts, item movements | `GET stock-ledger`, `GET stock-summary`, `POST stock-ledger/opening`, `/adjustment`, `/transfer`, `GET stock-ledger/reorder-alerts`, `GET items/{item}/movements` | `ItemPolicy` |
| `BatchController` | Batch and expiry per item | `GET batches`, `GET batches/expiring?days=`, `GET\|POST items/{item}/batches`, `PUT\|DELETE batches/{batch}` | `ItemPolicy` (via the parent item) |
| `PartyController` | Customers and vendors (the observer auto-creates ledgers), party balance | `apiResource parties`, `GET parties/{party}/balance` | `PartyPolicy` (party.*) |
| `BranchController` | Branches | `apiResource branches` | `BranchPolicy` |
| `UserController` | Company users | `apiResource users` | `UserPolicy` (user.*) |
| `RoleController` | Spatie roles (UUID PK) and the permission list | `apiResource roles`, `GET permissions` | `RolePolicy` (role.*) |
| `ImpersonationController` | Issue or revoke an `impersonated_by_*` Sanctum token for a target user | `POST\|DELETE admin/impersonate/{user}` | Allowed only for one hard-coded super-admin email |
| `CompanyController` | Company profile and logo upload | `GET\|PUT companies/{company}`, `POST companies/{company}/logo` | Inline `abort(403)` when the company is not the user's |
| `CompanySettingController` | Key/value company settings (`thermal_printer_paper_size`, `default_invoice_template`, `item_units`, OCR, Tally URL, payroll distribution, etc.) | `GET\|PUT company-settings` | Read: any authenticated user, but `ocr_api_key` comes back masked (`••••••••abcd`), and echoing the mask back on save keeps the stored key. Write: `branch.edit` (`salary_distribution_percentages` also accepts `payroll.edit`). `vouchers_index` is read-only. `tally_server_url` must be an http(s) URL |
| `FinancialYearController` | FY CRUD and set current | `apiResource financial-years`, `PATCH financial-years/{fy}/set-current` | `FinancialYearPolicy` (create, update and delete require `role === 'admin'`) |
| `DocumentCounterController` | Per-FY numbering prefix and next number. Locked once any voucher exists in the FY | `GET document-counters?financial_year_id=`, `PUT document-counters/{id}` | Inline company check |
| `PurchaseOrderController` | PO CRUD, status transitions, goods receipt (creates a purchase invoice for the received qty and posts its voucher) | `apiResource purchase-orders`, `PATCH …/{po}/status`, `POST …/{po}/receive` | `PurchaseOrderPolicy` |
| `PurchaseInvoiceController` | Purchase invoice CRUD with stock-in and auto voucher (`postPurchaseInvoice`), bulk cancel (authorizes `update` on every invoice). FY is resolved from `invoice_date` | `apiResource purchase-invoices`, `POST purchase-invoices/bulk-cancel` | `PurchaseInvoicePolicy`. `bulkCancel` has no policy call |
| `OcrInvoiceController` | Uploads a purchase-bill image to an LLM vision API (provider, model and key come from company settings) and logs the result in `ocr_invoice_logs` | `POST ocr/scan-invoice` | Inline `purchase.create` |
| `SalesOrderController` | SO CRUD and status. Confirming auto-creates a sales invoice, stock-out and voucher | `apiResource sales-orders`, `PATCH …/{so}/status` | `SalesOrderPolicy` |
| `SalesInvoiceController` | Sales invoice CRUD with stock-out and auto voucher (`postSalesInvoice`), status, bulk cancel (authorizes `update` on every invoice) (writes `sale_reversal` stock rows), **A4 PDF** and **HTML/thermal** printing | `apiResource sales-invoices`, `PATCH …/{si}/status`, `POST …/bulk-cancel`, `GET …/{si}/pdf?template=`, `GET …/{si}/html?template=&paper_size=` | `SalesInvoicePolicy`. `bulkCancel` has no policy call |
| `PublicInvoiceController` | Unauthenticated invoice share page by `share_token` with Open Graph tags (WhatsApp preview). `?format=pdf` returns the A4 PDF | `GET public/invoices/{token}` | Public |
| `POSController` | POS item search with stock per godown, atomic checkout (confirmed invoice, receipts and vouchers), hold/park bills, quick customer create | `GET pos/items`, `POST pos/checkout`, `POST pos/hold`, `GET pos/held`, `DELETE pos/held/{si}`, `POST pos/quick-party` | `pos.view` (items, held list), `pos.create` (checkout, hold, quick party), `pos.delete` or `pos.create` (delete held bill) |
| `InvoiceTemplateController` | Lists the A4/HTML Blade templates from `InvoiceTemplateRegistry` | `GET invoice-templates` | Needs any of `sales.view`, `pos.view`, `branch.view` |
| `ThermalTemplateController` | User-editable thermal HTML templates. Keeps one default per `paper_size`. `load-defaults` seeds built-in 2inch and 3inch templates | `apiResource thermal-templates`, `POST thermal-templates/load-defaults`, `PATCH thermal-templates/{t}/set-default` | `ThermalTemplatePolicy` (company check only) |
| `AccountingGroupController` | Chart-of-accounts groups. `load-defaults` runs `DefaultGroupsService` | `apiResource accounting-groups`, `POST accounting-groups/load-defaults` | `AccountingGroupPolicy` (system groups cannot be deleted) |
| `LedgerController` | Ledgers and their balance | `apiResource ledgers`, `GET ledgers/{ledger}/balance` | `LedgerPolicy` |
| `VoucherController` | Manual vouchers (journal, contra, etc.) with a balance check. Numbering comes from the `CompanySetting` voucher index | `GET\|POST vouchers`, `GET vouchers/{v}`, `DELETE` (always returns 422, append-only) | `VoucherPolicy` |
| `PaymentReceiptController` | Payments to vendors and receipts from customers, posted via `postPayment` / `postReceipt`, plus the linked journal | `apiResource payment-receipts` (no update), `GET payment-receipts/{pr}/journal` | `PaymentReceiptPolicy` (accounting.*) |
| `ReportController` | Trial balance, P&L (with opening/closing stock), balance sheet, party ledger, ledger drill-down, cash/bank/day book, audit trail. `resolveDateRange()` order: explicit `date_from`/`date_to`, then `financial_year_id`, then all-time. Opening balances come from `ledger_closing_balances` snapshots of the previous FY | `GET reports/{trial-balance, profit-and-loss, balance-sheet, party-ledger, ledger-transactions, cash-book, bank-book, day-book, audit-trail, audit-trail/filters}` | `VoucherPolicy::viewAny` (accounting.view). Audit trail uses `ActivityPolicy` (audit.view) |
| `DepartmentController` / `DesignationController` | Payroll masters | `apiResource departments`, `apiResource designations` | Department/Designation policies on every action |
| `EmployeeController` | Employee master (the observer creates a salary ledger), current salary structure, advance payment (`postAdvancePayment`) and advance balance | `apiResource employees`, `GET employees/{e}/salary-structure`, `GET employees/{e}/advance-balance`, `POST employees/{e}/advance` | `EmployeePolicy` (payroll.*) |
| `SalaryStructureController` | Salary structure per employee | `POST employees/{e}/salary-structure`, `GET\|PUT\|DELETE salary-structures/{s}` | `storeForEmployee` uses `EmployeePolicy`. `show`/`update`/`destroy` need `payroll.view`/`payroll.edit`/`payroll.delete` |
| `SalaryComponentDefinitionController` | Custom earning/deduction headers | `apiResource salary-component-definitions` (index, store, update, destroy) | Inline `payroll.*` |
| `PayrollController` | Generate a monthly run (`PayrollService`), edit present days, approve (posts the `PRL` voucher), mark employees paid (payment voucher), payslip PDF | `GET payroll-runs`, `POST payroll-runs/generate`, `GET\|DELETE payroll-runs/{run}`, `PATCH …/{run}/approve`, `PATCH …/{run}/mark-paid`, `PATCH …/{run}/entries/{entry}`, `GET …/{run}/payslip/{employee}` | `PayrollPolicy` |
| `TallyImportController` | Tally Prime import over XML/HTTP or ODBC: test connection, fetch or preview groups, ledgers and stock items, import ledgers, items and Day Book vouchers. The host comes from the `tally_server_url` setting | `GET tally/{test-connection, test-odbc-connection, fetch-groups, fetch-ledgers, fetch-stock-items}`, `POST tally/{import-ledgers, import-stock-items, import-vouchers}` | Needs `accounting.create` (plus `inventory.create` for `import-stock-items`) |

Outside this folder, [`WebAuthController`](../../WebAuthController.php) serves a small session-based web login under `/api` (`/api`, `/api/login`, `/api/logout`, `/api/home`) using `home.blade.php` and `welcome.blade.php`.

## Printing (two separate systems)

1. **A4 PDF.** `GET sales-invoices/{id}/pdf` calls `InvoicePdfService::generate()` and renders a template slug from `InvoiceTemplateRegistry`. The default comes from the `default_invoice_template` setting, falling back to `pharma-distributor`. The invoice is marked `is_printed`.
2. **Thermal HTML.** `GET sales-invoices/{id}/html?template=thermal-custom&paper_size=2inch` looks for the company's default `ThermalTemplate` for that paper size and renders it with `ThermalTemplateRenderer`. If none exists it falls back to the Blade view `invoices.templates.thermal`. Any other `template` value renders that Blade template as HTML.
