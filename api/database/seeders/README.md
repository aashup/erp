# seeders

Demo data for a single company. Run it with `php artisan migrate:fresh --seed` (or `make migrate-fresh-seed`). The order is defined in [`DatabaseSeeder`](DatabaseSeeder.php).

## Always run

| Seeder | Seeds |
|---|---|
| `RolePermissionSeeder` | `<module>.<view\|create\|edit\|delete>` permissions for `inventory, purchase, sales, pos, accounting, party, branch, user, role, payroll, audit`. Companies that already exist get any standard role they lack and their share of new permissions; their own changes stay |
| `CompanySeeder` | "Demo Company Pvt. Ltd." The `CompanyObserver` then creates the current FY, the Primary item group, the default chart of accounts, the 4 standard roles and the units |
| `BranchSeeder` | "Head Office" |
| `UserSeeder` | `admin@demo.com`, `manager@demo.com`, `accountant@demo.com`, `salesman@demo.com`, plus a super-admin user used by `ImpersonationController`. In `local`/`testing` it also creates **100 random factory users**. Passwords: see the root [`claude.md`](../../../claude.md) |
| `FinancialYearSeeder` | The previous FY (locked, not current). The current FY comes from the observer |
| `AccountingGroupSeeder` | `DefaultGroupsService::load()` (a no-op if the observer already loaded the groups) |
| `UnitSeeder` | Units (PCS, KG, BOX, STRIP, …) |
| `GodownSeeder`, `ItemSeeder`, `BatchSeeder`, `StockLedgerSeeder` | "Main Store", sample items (Paracetamol, Antibiotic Syrup, Basmati Rice, Toothpaste, …), batches, opening stock |
| `PartySeeder` | Sample vendor, customer and both-type parties (the observer creates their ledgers) |

## Only when `APP_ENV=local`

`LedgerSeeder` (extra Cash/HDFC/SBI/Sales/Purchase ledgers), `PurchaseOrderSeeder`, `PurchaseInvoiceSeeder`, `SalesOrderSeeder`, `SalesInvoiceSeeder`, `AidwayBiotechInvoiceSeeder` (sample party and items for the `aidway-biotech` template), `PaymentReceiptSeeder`, `VoucherSeeder`.

## Role → permission matrix

What each new company starts with (`DefaultRolesService`). A company can change its own copy.

| Role | Permissions |
|---|---|
| admin | All |
| manager | Everything except `*.delete` |
| accountant | `accounting.*`, plus `*.view` for every module except `audit` |
| salesman | `sales.*`, `pos.*`, `inventory.view`, `party.view` |
