# routes

Route definitions. `bootstrap/app.php` registers `api.php` with **`apiPrefix: 'api/v1'`**, so every path below is under `/api/v1`. There is also a health check at `/up`.

| File | Contents |
|---|---|
| [`api.php`](api.php) | All JSON API routes |
| [`web.php`](web.php) | Server console under `/api`, with its own session login (`WebAuthController`). `home`, `commands`, `test-email` and `health` are served by `ServerConsoleController` behind `EnsureServerAdmin`: an active user whose email is in `TELESCOPE_ALLOWED_EMAILS` |
| [`console.php`](console.php) | The stock `inspire` command and the every-minute `scheduler-heartbeat`, which the console's cron status reads. Custom commands are in [`app/Console/Commands`](../app/Console/Commands/README.md) |

## Auth and permission model

- **Public:** `POST register`, `POST login`, `GET public/invoices/{token}`.
- **Everything else** is in one `auth:sanctum` group, so clients send `Authorization: Bearer <token>`. There is no route-level permission middleware.
- Permission checks happen **inside controllers**, via `$this->authorize()` with [policies](../app/Policies/README.md) or inline `hasPermissionTo()`. Permission names are `<module>.<view|create|edit|delete>`.
- Tenancy is enforced by the `BelongsToCompany` global scope, so route-model binding only finds the user's own company records. `User` is not scoped.
- GET requests from the web app always carry `financial_year_id` (injected by the frontend axios interceptor). Reports use it in `resolveDateRange()`.

Endpoints without a policy use the base controller helper `requireAnyPermission()`; the permission each needs is noted below.

## Endpoint reference

`apiResource` = `GET /x`, `POST /x`, `GET /x/{id}`, `PUT/PATCH /x/{id}`, `DELETE /x/{id}`.

### Auth & profile — `AuthController`
| Method | Path |
|---|---|
| POST | `register`, `login` (public) |
| GET | `me` |
| PUT | `auth/profile`, `auth/password` |
| POST | `auth/profile/avatar`, `logout`, `logout-all` |

### Dashboard — `DashboardController` (any of `sales.view`, `purchase.view`, `accounting.view`)
`GET dashboard/stats`, `GET dashboard/chart`, `GET dashboard/collection`

### Sync — `SyncController` (per-record `<module>.create` / `<module>.edit`)
| Method | Path | Notes |
|---|---|---|
| POST | `sync/push` | `{changes: [{table, records: [...]}]}`. Upsert by `id`, then mark synced. `company_id` is forced to the caller's company; rows or parents owned by another company are rejected into `failed[]` |
| GET | `sync/pull?last_synced_at=` | Changed rows per table (max 2000 each) and `synced_at` |

### Inventory
| Method | Path | Controller |
|---|---|---|
| apiResource | `units`, `item-groups`, `items`, `godowns` | Unit / ItemGroup / Item / Godown |
| GET | `stock-ledger`, `stock-summary`, `stock-ledger/reorder-alerts`, `items/{item}/movements` | StockLedger |
| POST | `stock-ledger/opening`, `stock-ledger/adjustment`, `stock-ledger/transfer` | StockLedger |
| GET | `batches`, `batches/expiring?days=`, `items/{item}/batches` | Batch |
| POST | `items/{item}/barcodes` | Item |
| POST | `items/{item}/batches` | Batch |
| PUT / DELETE | `batches/{batch}` | Batch |

### Masters & admin
| Method | Path | Controller |
|---|---|---|
| apiResource | `parties` (+ `GET parties/{party}/balance`) | Party |
| apiResource | `branches`, `users`, `roles` | Branch / User / Role |
| GET | `permissions` | Role |
| POST / DELETE | `admin/impersonate/{user}` | Impersonation (super-admin email only) |
| GET / PUT | `companies/{company}` | Company |
| POST | `companies/{company}/logo` | Company |
| GET / PUT | `company-settings` (read: any user, secrets masked; write: `branch.edit`) | CompanySetting |
| apiResource | `financial-years` (+ `PATCH financial-years/{fy}/set-current`) | FinancialYear |
| GET | `document-counters?financial_year_id=` | DocumentCounter |
| PUT | `document-counters/{documentCounter}` | DocumentCounter |

### Purchase
| Method | Path | Controller |
|---|---|---|
| apiResource | `purchase-orders` | PurchaseOrder |
| PATCH | `purchase-orders/{po}/status` | PurchaseOrder |
| POST | `purchase-orders/{po}/receive` | PurchaseOrder (GRN that creates a purchase invoice) |
| apiResource | `purchase-invoices` | PurchaseInvoice |
| POST | `purchase-invoices/bulk-cancel` | PurchaseInvoice |
| POST | `ocr/scan-invoice` | OcrInvoice (`purchase.create`) |

### Sales & printing
| Method | Path | Controller |
|---|---|---|
| apiResource | `sales-orders` (+ `PATCH sales-orders/{so}/status`) | SalesOrder |
| apiResource | `sales-invoices` | SalesInvoice |
| PATCH | `sales-invoices/{si}/status` | SalesInvoice |
| POST | `sales-invoices/bulk-cancel` | SalesInvoice |
| GET | `sales-invoices/{si}/pdf?template=` | SalesInvoice: **A4 PDF** download |
| GET | `sales-invoices/{si}/html?template=thermal-custom&paper_size=2inch\|3inch` | SalesInvoice: **thermal / HTML** for browser print |
| GET | `public/invoices/{token}?format=html\|pdf&paper_size=` | PublicInvoice (public) |
| GET | `invoice-templates` (any of `sales.view`, `pos.view`, `branch.view`) | InvoiceTemplate |
| apiResource | `thermal-templates` | ThermalTemplate |
| POST | `thermal-templates/load-defaults` | ThermalTemplate |
| PATCH | `thermal-templates/{t}/set-default` | ThermalTemplate |

### POS — `POSController` (`pos.view` / `pos.create`; deleting a held bill needs `pos.delete` or `pos.create`)
`GET pos/items?search=&godown_id=&item_group_id=`, `POST pos/checkout`, `POST pos/hold`, `GET pos/held`, `DELETE pos/held/{salesInvoice}`, `POST pos/quick-party`

### Accounting
| Method | Path | Controller |
|---|---|---|
| apiResource | `accounting-groups` | AccountingGroup |
| POST | `accounting-groups/load-defaults` | AccountingGroup |
| apiResource | `ledgers` (+ `GET ledgers/{ledger}/balance`) | Ledger |
| GET / POST / GET {id} / DELETE | `vouchers` (no update; DELETE returns 422) | Voucher |
| GET / POST / GET {id} / DELETE | `payment-receipts` (no update) | PaymentReceipt |
| GET | `payment-receipts/{pr}/journal` | PaymentReceipt |

### Reports — `ReportController` (`accounting.view`; audit uses `audit.view`)
`GET reports/trial-balance`, `reports/profit-and-loss`, `reports/balance-sheet`, `reports/party-ledger`, `reports/ledger-transactions`, `reports/cash-book`, `reports/bank-book`, `reports/day-book`, `reports/audit-trail`, `reports/audit-trail/filters`, `reports/audit-trail/export` (CSV, same filters)

Common params are `date_from` and `date_to`. Without them, `financial_year_id` sets the range. Without either, all time is used.

### Payroll
| Method | Path | Controller |
|---|---|---|
| apiResource | `departments`, `designations`, `employees` | Department / Designation / Employee |
| GET | `employees/{e}/salary-structure`, `employees/{e}/advance-balance` | Employee |
| POST | `employees/{e}/advance` | Employee |
| POST | `employees/{e}/salary-structure` | SalaryStructure |
| GET / PUT / DELETE | `salary-structures/{s}` | SalaryStructure |
| GET / POST / PUT / DELETE | `salary-component-definitions` | SalaryComponentDefinition |
| GET | `payroll-runs`, `payroll-runs/{run}`, `payroll-runs/{run}/payslip/{employee}` | Payroll |
| POST | `payroll-runs/generate` | Payroll |
| PATCH | `payroll-runs/{run}/approve`, `payroll-runs/{run}/mark-paid`, `payroll-runs/{run}/entries/{entry}` | Payroll |
| DELETE | `payroll-runs/{run}` | Payroll |

### Tally import — `TallyImportController`, prefix `tally/` (`accounting.create`; stock-item import also `inventory.create`)
`GET test-connection`, `GET test-odbc-connection`, `GET fetch-groups`, `GET fetch-ledgers`, `GET fetch-stock-items`, `POST import-ledgers`, `POST import-stock-items`, `POST import-vouchers`
