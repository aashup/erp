# Traits

Shared model and controller behaviour for UUIDs, offline sync and multi-tenancy.

| Trait | Used on | What it does |
|---|---|---|
| [`HasUuid`](HasUuid.php) | Almost every model (including Spatie `Role`/`Permission`) | Non-incrementing string key. Fills the key with `Str::uuid()` on `creating` if empty |
| [`CreatesOnce`](CreatesOnce.php) | POS checkout, sales invoice, purchase invoice and payment receipt `store` | Makes creation safe to retry. The client may send the record's UUID as `id`: the first request returns 201, a repeat returns the saved record with 200, and the same `id` with different details returns 409 |
| [`HasSyncColumns`](HasSyncColumns.php) | Every synced model | Merges `sync_status`, `device_id`, `synced_at` and `updated_at_local` into `$fillable` and casts. Adds `markAsSynced()`, `markAsConflict()` and the scopes `pending()`, `synced()`, `conflicts()` |
| [`BelongsToCompany`](BelongsToCompany.php) | Every model with a `company_id` column | On `creating`, sets `company_id` from `auth()->user()` if empty. Adds the global scope `company` (`<table>.company_id = user.company_id`) **only when authenticated**. Adds the `company()` relation |
| [`AuditsChanges`](AuditsChanges.php) | Payroll models, `PoLine`, `SoLine` | Spatie `LogsActivity` with only the changed fields |
| [`AuditsLines`](AuditsLines.php) | `SalesInvoice`, `PurchaseInvoice`, `Voucher` | Puts line changes in the audit trail. When replacing lines, take `auditLines()` first and pass it to `logLineChanges()` afterwards. Delete with `deleteWithLines()`, never `lines()->delete()` alone |
| [`FiltersByFinancialYear`](FiltersByFinancialYear.php) | Controllers | `applyFYFilter($query, $request, $dateColumn = 'financial_year_id')`. With the default column it filters `financial_year_id = request.financial_year_id`. With a date column it filters that column to the FY's `startsAt()..endsAt()` (Indian days, in UTC) |

Notes:

- Use `withoutGlobalScopes()` to cross tenants. `SyncController::pull` and `PublicInvoiceController` do this deliberately.
- With the default column, `applyFYFilter` adds `where financial_year_id = NULL` when the request has no FY, which returns no rows. The frontend axios interceptor always sends `financial_year_id` on GET requests.
