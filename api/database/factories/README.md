# factories

Model factories (26), used by the [seeders](../seeders/README.md) and available for tests. Each produces a valid row with UUIDs and Faker data. Set `company_id` and related parents explicitly when you create records outside an authenticated context, because `BelongsToCompany` only auto-fills `company_id` for a logged-in user.

| Area | Factories |
|---|---|
| Core | `CompanyFactory`, `BranchFactory`, `UserFactory`, `FinancialYearFactory` |
| Inventory | `ItemFactory`, `BatchFactory`, `GodownFactory`, `StockLedgerFactory` |
| Parties / accounting | `PartyFactory`, `AccountingGroupFactory`, `LedgerFactory`, `VoucherFactory`, `VoucherLineFactory`, `PaymentReceiptFactory` |
| Purchase | `PurchaseOrderFactory`, `PoLineFactory`, `PurchaseInvoiceFactory`, `PurchaseInvoiceLineFactory`, `PurchaseReturnFactory`, `PurchaseReturnLineFactory` |
| Sales | `SalesOrderFactory`, `SoLineFactory`, `SalesInvoiceFactory`, `SalesInvoiceLineFactory`, `SalesReturnFactory`, `SalesReturnLineFactory` |

There are no factories for the payroll models, `Unit`, `ItemGroup`, `ThermalTemplate`, `DocumentCounter` or `CompanySetting`.
