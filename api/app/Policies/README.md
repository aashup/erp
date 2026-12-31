# Policies

Authorization policies called via `$this->authorize()` in [controllers](../Http/Controllers/Api/V1/README.md). Most are auto-discovered by name (`Model` maps to `ModelPolicy`). `PayrollRun → PayrollPolicy` and `Activity → ActivityPolicy` are registered explicitly in [`AppServiceProvider`](../Providers/README.md).

## Common pattern

```php
viewAny / create     → $user->hasPermissionTo('<module>.view' | '<module>.create')
view / update / delete → $user->company_id === $model->company_id && hasPermissionTo('<module>.view|edit|delete')
```

Permission names are `<module>.<view|create|edit|delete>`, seeded by [`RolePermissionSeeder`](../../database/seeders/README.md).

## Policy → permission module

| Policy | Guards | Permission module | Notes |
|---|---|---|---|
| `ItemPolicy` | Item, plus batches and stock-ledger endpoints | `inventory` | |
| `ItemGroupPolicy`, `UnitPolicy`, `GodownPolicy` | Inventory masters | `inventory` | |
| `PartyPolicy` | Party | `party` | |
| `BranchPolicy` | Branch | `branch` | |
| `UserPolicy` | User | `user` | `create` requires `$user->role === 'admin'` |
| `RolePolicy` | Role and the permissions list | `role` | Each company has its own roles. `create`, `update` and `delete` also require `$user->role === 'admin'` |
| `PurchaseOrderPolicy`, `PurchaseInvoicePolicy`, `PurchaseReturnPolicy` | Purchase documents | `purchase` | No PurchaseReturn controller exists yet |
| `SalesOrderPolicy`, `SalesInvoicePolicy`, `SalesReturnPolicy` | Sales documents and invoice PDF/HTML | `sales` | No SalesReturn controller exists yet |
| `AccountingGroupPolicy` | Groups | `accounting` | `delete` always returns false for `is_system` groups |
| `LedgerPolicy`, `VoucherPolicy`, `PaymentReceiptPolicy` | Ledgers, vouchers, payments/receipts | `accounting` | `VoucherPolicy::viewAny` also gates **all financial reports** |
| `FinancialYearPolicy` | Financial years | `accounting.view` for view | `create`, `update` and `delete` require `$user->role === 'admin'` (the column, not a Spatie permission) |
| `ActivityPolicy` | Audit trail | `audit` | |
| `DepartmentPolicy`, `DesignationPolicy`, `EmployeePolicy`, `PayrollPolicy` | Payroll | `payroll` | |
| `CompanyPolicy` | Company | — | View is company-match only. `update` (details and logo) requires `branch.edit`, like company settings |
| `ThermalTemplatePolicy` | Thermal templates | — | `viewAny` and `create` always return true. Other actions check company only |

The `pos.*` permissions have no policy class; `POSController` checks them inline with `requireAnyPermission()` (defined in the base `Controller`).
