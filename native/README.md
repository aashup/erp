# Native desktop apps

ERP X for Mac ([`mac`](mac), SwiftUI) and Windows ([`windows`](windows), WinUI 3). Both follow [`SPEC.md`](SPEC.md) and share the Hindi texts and the test cases for bills and purchases in [`shared`](shared).

They have sign-in, offline data and sync, POS, bills, receipts, purchase, inventory, accounting with its reports, payroll, theme and Hindi. Sales, purchase invoices, payments and receipts, new vendors, batches and ledgers can be entered offline. Payroll, vouchers, account groups, purchase orders, items, godowns, categories and stock entries need a connection, because the server cannot recognise one that comes twice.

Accounting reports and payroll come from the server; without a connection the last answer is shown with its time.

Managing financial years, printing and exporting reports, OCR and the other settings are still only in the web app and `osapp`. Custom HTML receipt templates are not used: the receipt has one built-in layout.
