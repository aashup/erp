# pages

Route-level screens grouped by module. Each page is a default export and calls `usePageTitle()`; routes are registered in [`App.tsx`](../App.tsx) (full table in [`src/README.md`](../README.md#routes)).

## Module map

| Folder | Module | README |
|---|---|---|
| `auth/` | Login, Register | [auth](auth/README.md) |
| `dashboard/` | Home dashboard + widgets | [dashboard](dashboard/README.md), [widgets](dashboard/widgets/README.md) |
| `inventory/` | Items, groups, batches, godowns, stock ops & reports | [inventory](inventory/README.md) |
| `purchase/` | Purchase orders, invoices, GRN, OCR import | [purchase](purchase/README.md) |
| `sales/` | Sales orders, invoices, printing | [sales](sales/README.md) |
| `accounting/` | Chart of accounts, ledgers, vouchers, TB / P&L / BS, audit trail | [accounting](accounting/README.md), [vouchers](accounting/vouchers/README.md) |
| `reports/` | Cash / Bank / Ledger / Day books | [reports](reports/README.md) |
| `payroll/` | Departments, employees, salary structures, payroll runs | [payroll](payroll/README.md) |
| `pos/` | Full-screen POS | [pos](pos/README.md) |
| `pos2/` | Alternative POS layout | [pos2](pos2/README.md) |
| `settings/` | Company-wide settings, templates, FYs, Tally import, utilities | [settings](settings/README.md) |
| (root) | Parties, Branches, Users, Groups, Settings | below |

## Common page patterns

- **List pages:**
  - Server-side pagination, search and sort, with sort state passed as `sort_by`/`sort_order`.
  - Filters sit in a [`FilterPanel`](../components/ui/README.md) slide-over.
  - Columns are rendered with `DataTable`, and create/edit happens in a `Modal`.
  - Mutations call `invalidateQueries` on the list key.
- **Permission checks:** pages call `usePermissions().hasPermission('<module>.create|edit|delete')` inline to show or hide buttons.
- **Offline:** list pages for parties, branches, items, godowns, and purchase/sales orders and invoices read through `useOfflineListQuery`, so they still show cached Dexie data offline. Several create and update mutations also contain an offline branch (`buildSyncRecord` → Dexie `pending`). However, most list pages **disable their Add/Edit/Delete buttons while offline**, so that branch can only run if the user goes offline while a form is already open.
- **Dates:** document forms default to the header's working date (`useDateStore`), clamp it to `useFYBounds()`, and submit with `dateToUtcIso()`. Report filters convert with `localDateToUtcRange()`.

## Root-level pages

| File | Route | What it does | API | Notes |
|---|---|---|---|---|
| [`Parties.tsx`](Parties.tsx) | `/parties` | Customer/vendor master: list with type filter, search, sort; create/edit modal (GSTIN, PAN, contact, address, state from `INDIAN_STATES`, credit limit, opening balance Dr/Cr, active) | `partiesApi.*` | Offline-aware list (`useOfflineListQuery` on `db.parties`); create/update write to Dexie when offline; delete needs network. "Ledger" action jumps to `/reports/account-books/ledger` with the party's ledger in router state. Perms `party.*`. |
| [`Branches.tsx`](Branches.tsx) | `/branches` | Branch master (name, code, address, city, state) with code/city/address filters | Direct `api` calls to `/branches` | No `branchesApi` module. Offline-aware like Parties. Perms `branch.*`. |
| [`Users.tsx`](Users.tsx) | `/users` | User list (filters: role, status, branch), create (admin only; shows a generated password once) / edit (name, email, phone, role, branch, active; admins can set a new password), delete, **impersonate** | `usersApi.*`, `GET /branches` | Impersonate → `usersApi.impersonate` → `authStore.beginImpersonation` → navigate `/`. Perms `user.*`. |
| [`Groups.tsx`](Groups.tsx) | `/groups` | "Groups & Roles": role list + create/edit modal with a module-grouped permission checklist | `rolesApi.list/create/update/delete/permissions` | Shows only the company's own roles. Only an admin can change them. Roles/permissions are keyed by `uuid`; payload sends `permissions: string[]` of UUIDs. Perms `role.*`. |
| [`Settings.tsx`](Settings.tsx) | `/settings/base` | Company & profile settings: **Company Info** (edit, logo upload), **Your Profile** (edit, avatar upload, change password), **Default Account Groups** (load Tally or Marg preset), **AI / OCR Settings** (`ocr_provider`, `ocr_api_key`, `ocr_model` saved to company settings; the API returns the key masked, and re-saving the mask keeps the stored key) | `PUT /companies/{id}`, `POST /companies/{id}/logo`, `PUT /auth/profile`, `POST /auth/profile/avatar`, `PUT /auth/password`, `POST /accounting-groups/load-defaults`, `companySettingsApi.get/update` | Updates `authStore` user after company/profile changes. No permission gate in-page (menu requires `branch.view`); saving company settings needs `branch.edit` on the server. |
