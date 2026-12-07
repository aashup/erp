# api

Thin typed wrappers around the shared axios instance ([`lib/axios.ts`](../lib/axios.ts)). Each module exports one or more `xxxApi` objects whose methods return axios promises. All paths are relative to `/api/v1`. GET requests automatically get `financial_year_id` and every request gets the Bearer token (see [lib](../lib/README.md)).

Response shapes come from [`types`](../types/README.md): `ApiResponse<T>` (`{ data }`) and `PaginatedResponse<T>` (`{ data, current_page, last_page, per_page, total }`).

| Module | Export | Endpoints wrapped |
|---|---|---|
| [`auth.ts`](auth.ts) | `authApi` | `POST /register`, `POST /login` (`email`, `password`, `device_name`), `GET /me`, `POST /logout` |
| [`users.ts`](users.ts) | `usersApi` | CRUD `/users`; `POST /admin/impersonate/{id}` (`impersonate`), `DELETE /admin/impersonate/{id}` (`revokeImpersonation`) |
| [`roles.ts`](roles.ts) | `rolesApi` | CRUD `/roles/{uuid}`; `GET /permissions` (grouped by module) |
| [`parties.ts`](parties.ts) | `partiesApi` | CRUD `/parties`; `GET /parties/{id}/balance` |
| [`inventory.ts`](inventory.ts) | `unitsApi` | CRUD `/units` |
| | `itemGroupsApi` | CRUD `/item-groups` |
| | `itemsApi` | CRUD `/items` |
| | `godownsApi` | CRUD `/godowns` |
| | `stockLedgerApi` | `GET /stock-ledger`, `GET /stock-summary`, `POST /stock-ledger/opening`, `POST /stock-ledger/adjustment`, `POST /stock-ledger/transfer`, `GET /stock-ledger/reorder-alerts`, `GET /items/{id}/movements` |
| | `batchesApi` | `GET /batches` (`listAll`), `GET/POST /items/{itemId}/batches`, `PUT/DELETE /batches/{id}`, `GET /batches/expiring` |
| [`purchase.ts`](purchase.ts) | `purchaseOrdersApi` | CRUD `/purchase-orders`; `PATCH /purchase-orders/{id}/status`; `POST /purchase-orders/{id}/receive` (`receiveItems`, GRN) |
| | `purchaseInvoicesApi` | CRUD `/purchase-invoices`; `POST /purchase-invoices/bulk-cancel` |
| [`sales.ts`](sales.ts) | `salesOrdersApi` | CRUD `/sales-orders`; `PATCH /sales-orders/{id}/status` |
| | `salesInvoicesApi` | CRUD `/sales-invoices`; `PATCH …/{id}/status`; `POST …/bulk-cancel`; `GET …/{id}/pdf` (blob, `downloadPdf`); `GET …/{id}/html` (text, `getHtml`); `GET …/{id}/html?template=thermal&paper_size=` (`getThermalHtml`) |
| [`pos.ts`](pos.ts) | `posApi` | `GET /pos/items` (`searchItems`), `POST /pos/checkout`, `POST /pos/hold`, `GET /pos/held`, `DELETE /pos/held/{id}`, `POST /pos/quick-party` |
| [`accounting.ts`](accounting.ts) | `accountingGroupsApi` | CRUD `/accounting-groups` |
| | `vouchersApi` | `GET /vouchers`, `GET /vouchers/{id}`, `POST /vouchers` (no update/delete) |
| | `ledgersApi` | CRUD `/ledgers`; `GET /ledgers/{id}/balance` |
| | `reportsApi` | `GET /reports/{trial-balance, profit-and-loss, balance-sheet, party-ledger, ledger-transactions, cash-book, bank-book, day-book, audit-trail}`, `GET /reports/audit-trail/filters` |
| | `paymentReceiptsApi` | `GET/POST /payment-receipts`, `GET/DELETE /payment-receipts/{id}`, `GET /payment-receipts/{id}/journal` |
| [`dashboard.ts`](dashboard.ts) | `dashboardApi` | `GET /dashboard/stats`, `GET /dashboard/chart?months=&local_date=`, `GET /dashboard/collection` |
| [`financialYears.ts`](financialYears.ts) | `financialYearsApi` | CRUD `/financial-years`; `PATCH /financial-years/{id}/set-current` |
| | `documentCountersApi` | `GET /document-counters?financial_year_id=` (returns `is_locked`), `PUT /document-counters/{id}` |
| [`settings.ts`](settings.ts) | `invoiceTemplatesApi` | `GET /invoice-templates` (A4 templates) |
| | `companySettingsApi` | `GET /company-settings`, `PUT /company-settings` (`{ settings: {...} }` key/value map) |
| [`thermalTemplates.ts`](thermalTemplates.ts) | `thermalTemplatesApi` | CRUD `/thermal-templates`; `PATCH /thermal-templates/{id}/set-default` (unused by pages); `POST /thermal-templates/load-defaults` |
| [`payroll.ts`](payroll.ts) | `departmentsApi`, `designationsApi` | CRUD `/departments`, `/designations` |
| | `employeesApi` | CRUD `/employees`; `GET/POST /employees/{id}/salary-structure`; `GET /employees/{id}/advance-balance`; `POST /employees/{id}/advance` |
| | `salaryComponentDefinitionsApi` | CRUD `/salary-component-definitions` |
| | `payrollApi` | `GET /payroll-runs`, `GET /payroll-runs/{id}`, `POST /payroll-runs/generate`, `PATCH /payroll-runs/{run}/entries/{entry}`, `PATCH …/{id}/approve`, `PATCH …/{id}/mark-paid`, `DELETE …/{id}`; `payslipUrl()` returns the raw string `/api/v1/payroll-runs/{run}/payslip/{employee}` for a manual `fetch` |
| [`ocr.ts`](ocr.ts) | `ocrApi` | `POST /ocr/scan-invoice` (multipart; axios drops the JSON content type for `FormData`) |
| [`tallyImport.ts`](tallyImport.ts) | `tallyImportApi` | `GET /tally/test-connection`, `GET /tally/test-odbc-connection`, `GET /tally/fetch-groups`, `GET /tally/fetch-ledgers`, `GET /tally/fetch-stock-items` (`connection_method=xml|odbc`), `POST /tally/import-ledgers`, `POST /tally/import-stock-items`, `POST /tally/import-vouchers` |

## Calls made outside this folder

Some pages call axios directly and bypass these modules:

| Page | Endpoints |
|---|---|
| [`pages/Branches.tsx`](../pages/Branches.tsx) | CRUD `/branches` (there is no `branchesApi`) |
| [`pages/Users.tsx`](../pages/Users.tsx) | `GET /branches` |
| [`pages/Settings.tsx`](../pages/Settings.tsx) | `PUT /companies/{id}`, `POST /companies/{id}/logo`, `PUT /auth/profile`, `PUT /auth/password`, `POST /auth/profile/avatar`, `POST /accounting-groups/load-defaults` |
| [`pages/pos/POSPage.tsx`](../pages/pos/POSPage.tsx), [`pages/pos2/POSPage2.tsx`](../pages/pos2/POSPage2.tsx) | `GET /sales-invoices/{id}/html` (duplicates `salesInvoicesApi.getThermalHtml`) |
| [`lib/sync.ts`](../lib/sync.ts) | `POST /sync/push`, `GET /sync/pull`, `POST /pos/checkout` |
