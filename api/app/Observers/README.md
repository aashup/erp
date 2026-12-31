# Observers

Model lifecycle hooks that bootstrap related records.

| Observer | Registered via | Event → effect |
|---|---|---|
| [`CompanyObserver`](CompanyObserver.php) | `#[ObservedBy]` on `Company` **and** `Company::observe()` in `AppServiceProvider` (registered twice; the body is idempotent) | `created`: creates the current Indian FY (Apr–Mar, `is_current`), a "Primary" item group, the default chart of accounts (`DefaultGroupsService::load`), the standard roles (`DefaultRolesService::load`) and 8 units (PCS, KG, BOX, STRIP, MTR, LTR, GM, PAK) |
| [`FinancialYearObserver`](FinancialYearObserver.php) | `AppServiceProvider` | `created`: creates 10 `document_counters` (purchase_order, sales_order, purchase_invoice, sales_invoice, contra, payment, receipt, journal, purchase, sales) with prefix `<PFX><yy><yy>`, for example `SI2627` |
| [`PartyObserver`](PartyObserver.php) | `#[ObservedBy]` on `Party` | `created`: creates a ledger under Sundry Debtors for a customer, under Sundry Creditors for a vendor, or both ("Name (Buyer)" and "Name (Vendor)") and stores `debtor_ledger_id` / `creditor_ledger_id`. `updated`: renames the ledgers when the name changes and creates a missing ledger when the type changes |
| [`EmployeeObserver`](EmployeeObserver.php) | `AppServiceProvider` | `created`: creates a salary ledger under the `salary_group` group and sets `salary_ledger_id`. `updated`: syncs the ledger name |

The Party and Employee observers do nothing unless the default groups are loaded (they look groups up by `system_key`).

The `FinancialYearObserver` parses `label` as `YYYY-YY`, so a label in any other format breaks counter creation.
