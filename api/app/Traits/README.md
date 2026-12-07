# Traits

Shared model and controller behaviour for UUIDs, offline sync and multi-tenancy.

| Trait | Used on | What it does |
|---|---|---|
| [`HasUuid`](HasUuid.php) | Almost every model (including Spatie `Role`/`Permission`) | Non-incrementing string key. Fills the key with `Str::uuid()` on `creating` if empty |
| [`HasSyncColumns`](HasSyncColumns.php) | Every synced model | Merges `sync_status`, `device_id`, `synced_at` and `updated_at_local` into `$fillable` and casts. Adds `markAsSynced()`, `markAsConflict()` and the scopes `pending()`, `synced()`, `conflicts()` |
| [`BelongsToCompany`](BelongsToCompany.php) | Every model with a `company_id` column | On `creating`, sets `company_id` from `auth()->user()` if empty. Adds the global scope `company` (`<table>.company_id = user.company_id`) **only when authenticated**. Adds the `company()` relation |
| [`FiltersByFinancialYear`](FiltersByFinancialYear.php) | Controllers | `applyFYFilter($query, $request, $dateColumn = 'financial_year_id')`. With the default column it filters `financial_year_id = request.financial_year_id`. With a date column it filters that column to the FY's `start_date..end_date` |

Notes:

- Use `withoutGlobalScopes()` to cross tenants. `SyncController::pull` and `PublicInvoiceController` do this deliberately.
- With the default column, `applyFYFilter` adds `where financial_year_id = NULL` when the request has no FY, which returns no rows. The frontend axios interceptor always sends `financial_year_id` on GET requests.
