# config

Static app configuration.

| File | What it does |
|---|---|
| [`menuConfig.ts`](menuConfig.ts) | Exports `interface MenuItem { id, label, href?, icon?, requiredPermission?, children? }` and `MENU_CONFIG`, the sidebar tree. [`Sidebar`](../components/layout/README.md) renders it after `usePermissions().getVisibleMenuItems()` drops items whose `requiredPermission` the user lacks, and drops parent groups left with no children. `icon` is a string key mapped to a lucide icon inside `Sidebar.tsx`. |

## Menu tree (as configured)

| Group (permission) | Items → route (permission) |
|---|---|
| Dashboard | `/` |
| POS (`pos.view`) | `/pos` |
| POS-2 (`pos.view`) | `/pos2` |
| Inventory (`inventory.view`) | Stock Summary, Stock Ledger, Item Groups, Items, Item Batches (`/inventory/batches`), Stock Adjustment |
| Parties (`party.view`) | `/parties` |
| Purchase (`purchase.view`) | Orders, Invoices |
| Sales (`sales.view`) | Orders, Invoices |
| Reports (`accounting.view`) | Cash Book, Bank Book, Ledger, Day Book |
| Accounting (`accounting.view`) | Chart of Accounts, Ledgers, Vouchers, Trial Balance, P&L, Balance Sheet, Audit Trail (`audit.view`) |
| Payroll (`payroll.view`) | Employees, Payroll Runs |
| Settings (`branch.view`) | Comapny [sic] (`/settings/base`), Theme, Invoice, Thermal Templates, Branches, Godowns (`inventory.view`), Inventory, Units, Financial Years, Payroll (`payroll.view`), Tally Import (`accounting.create`), Utility |
| Users & Groups (`user.view`) | Users, Groups (`role.view`) |

Notes:
- The "Payments" (`/accounting/payments`) and payroll "Departments" (`/payroll/departments`) entries are commented out. Those routes still exist in `App.tsx` but are reachable only by URL.
- Stock Transfer, Opening Stock and Item Movements are not in the menu. They are reached from Settings → Inventory and from Stock Summary rows.
- The "Company" label is misspelt as "Comapny".
