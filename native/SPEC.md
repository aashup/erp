# Native desktop apps: shared behaviour

`mac/` (Swift, SwiftUI, macOS 14+) and `windows/` (C#, WinUI 3, Windows 10 1809+) are two apps with the same behaviour and no HTML or JS.
This file and `shared/` are the contract between them. Change them first, then both apps.

- `shared/hi.json`: Hindi texts. The key is the English text; `{name}` marks a value. Both apps bundle this file, and a test in each fails if a text used in the code is missing.
- `shared/bills.json`: carts with the totals they must give. Both apps test against it.

- `shared/purchases.json`: purchase lines with the totals they must give. Both apps test against it.

Done: sign-in, offline data and sync, theme, Hindi, POS, purchase, inventory, accounting. Everything else is still in `osapp` and the web app.

## Identity
Name "ERP X", id `com.erp.native`. Not `com.erp.osapp`: both apps can be installed at once and do not share data.

## Server
- Default `https://api.xtrox.com`, changeable on the sign-in page. Text without a scheme means https. Only the origin is kept; user names and passwords in it are refused.
- Plain `http` only for `localhost`, `name.local`, loopback and private IPv4 addresses.
- Before saving a new address, `GET {server}/up` must answer 2xx within 10 s.
- API base `{server}/api/v1`. Headers: `Accept: application/json`, `Authorization: Bearer …`, and `X-Language: hi` when the app is in Hindi.
- Errors: `{message, errors: {field: [text]}}`. Show all `errors` texts, else `message`.
- **Unreachable** = no answer, a timeout, 502/503/504, or a 2xx answer that is neither JSON nor, for a payslip, a PDF (a Wi-Fi login page). The server may or may not have seen the request.
- Numbers arrive as JSON numbers or as strings ("12.00"). Accept both, and null.

## Sign-in
- `POST /login {email, password, device_name}` gives `data.{user, permissions[], token}`; `user.company` has name, gstin, address, phone.
- User, permissions and token are kept, so the app opens signed in and works with no connection.
- POS needs `pos.view`; saving, holding and adding a customer need `pos.create`.
- **401** on any request: back to sign-in. Keep all local data, waiting documents and the open cart.
- **Sign out**: warn if something is waiting. Stop a running sync first, call `POST /logout` without waiting for success, then delete downloaded data, the open cart and `last_synced_at`. Waiting documents stay and are sent when a user of the same company signs in here.
- A 401 for an old token never ends a newer session.
- Signing in as another company, or on another server, than last time deletes the downloaded data and the open cart first.

## Offline data
SQLite. Money is a double, as in the web app and the API.
- `docs(tbl, id, body)`: every table of `/sync/pull`, body as received.
- `outbox(id, company_id, kind, body, local, error, created_at)`: `kind` is `party`, `batch`, `ledger`, `pos`, `purchase` or `payment`. `body` is what is sent; `local` is the document as shown meanwhile. Rows of another company are never sent, shown or deleted.
- `held(id, company_id, body, created_at)`: bills held offline.
- `docs` with `tbl` = `saved`: the last answers of accounting reports and lists, see "Reading online data".
- `meta(key, value)`.

### Pull
`GET /sync/pull` with `last_synced_at` (none at first). While `has_more`, call again with only `cursor=next_cursor`. A row with `deleted_at` is deleted, others replace the local row. Each page is one transaction. Save `synced_at` as `last_synced_at` only after the last page.

### Sync
One at a time; callers during a sync share it. Order:
1. Waiting customers, vendors, ledgers and batches: `POST /sync/push {changes: [{table: "parties", records: […]}, {table: "ledgers", records: […]}, {table: "batches", records: […]}]}`, leaving out a table with nothing waiting. `failed: [{id, error}]` keeps the row with its error; the rest leave the outbox and are written to `docs`.
2. Waiting bills, purchase invoices and payments, oldest first: `POST /pos/checkout`, `POST /purchase-invoices` or `POST /payment-receipts` with the same `id`. The server saves an id once, so repeating is safe. 2xx: replace the local document, leave the outbox (a payment is not kept: `/sync/pull` has no payments). Unreachable or 401: end the sync, try later. 408, 429: no more bills this time. 5xx: leave it waiting and go on with the next. The same goes for the push of step 1. A document that names something still in the outbox, refused or not, waits for it: a customer, vendor or batch, or the invoice a payment is for. One sent earlier in the same sync no longer counts. Other 4xx: keep the row with the reason; it is not sent again until the user presses Retry.
3. Pull.
4. `GET /company-settings`; keep `thermal_printer_paper_size` (`2inch` or `3inch`).

Runs after sign-in, at start, when the connection returns, after an online sale, every 5 minutes, and from the Sync button.

### Connection
Online or offline follows the last request. While offline, `GET /up` every 15 s.

## POS
Items, stock and customers always come from the local database, so searching is the same online and offline.
- Items: `is_active`, sorted by name. Search in name and SKU, ignoring case. Show 60. Category chips from `item_groups`.
- Enter adds the item whose SKU equals the text, else the first match, then clears the search. No match: say so, keep the text.
- Price `selling_price`, GST rate `igst`.
- Godown: the one with `is_default`, else the first.
- Stock shown = `stock_balances` of that godown, less the waiting bills and plus the waiting purchase lines in it.
- Adding an item already in the cart raises its quantity by 1. If the new quantity is above the stock and the stock is not negative, ask first; Cancel changes nothing.
- Quantity must be above 0; discount 0 to 100 %.
- Customers: `type` `customer` or `both`, search in name and phone. No customer = walk-in, sent as `party_id: null`.
- New customer: `POST /pos/quick-party {name, phone}`; unreachable: outbox `party` with a new UUID, `type: customer`, `is_active: true`. That goes through `/sync/push`, which needs `party.create` (salesmen lack it); without it, say the server cannot be reached.

### Totals
```
taxable = quantity × rate × (1 − discount/100)
gst     = taxable × gst_rate/100      intra-state: half CGST, half SGST; inter-state: IGST
total   = Σ (taxable + gst)
fraction  = round(total − floor(total), 2)
net       = fraction > 0.6 ? ceil(total) : floor(total)
round_off = round(net − total, 2)
```

### Payment
- Cash: tendered must be at least the net amount. Payment = net; `amount_tendered`, `change_amount` = tendered − net.
- UPI, Card: payment = net with an optional reference; tendered = net, change 0.
- Split: rows of cash/upi/card, and `lend` for a chosen customer. The sum must equal net (±0.01). Rows of 0 are left out. Tendered = the cash amount, change 0.
- Post (credit): only for a chosen customer. Sends `post_payment: true` and no payments.

### Checkout
`POST /pos/checkout {id, party_id, godown_id, is_inter_state, invoice_date (UTC ISO 8601), notes, round_off, lines: [{item_id, batch_id: null, quantity, unit, rate, discount_percent, gst_rate}], payments, amount_tendered, change_amount}`, timeout 20 s.
- The id is made when the cart starts and changes only after the sale is saved or the cart is cleared. A retry after a lost answer therefore cannot make a second bill.
- Offline, unreachable, or the chosen customer is still in the outbox: outbox `pos`, number `OFFLINE-{ms since 1970}`.
- Refused: show the reason, keep the cart.
- The confirm button is disabled while saving.

### Hold
Online `POST /pos/hold` (same fields without payments, round_off and id), list `GET /pos/held`, delete `DELETE /pos/held/{id}`. Unreachable: `held` table, listed together. Resuming needs an empty cart and deletes the held bill first; if that fails it is not resumed. "Walk-in Customer" resumes as no customer.

## Bills and waiting
- Bills: the last 100 from the outbox and `sales_invoices` (not drafts), newest first, with search, print and WhatsApp.
- Waiting: this company's outbox with reasons, Retry and Discard. Discard confirms first: the bill exists only on this computer.

## Saving outside POS
Two kinds. Never mix them up: only the first is safe to repeat.

**Safe to repeat, so works offline.** The app makes the `id`, and sending the same id again changes nothing. Purchase invoices, payments and receipts, new vendors, new and edited batches and ledgers.
- Vendors, batches and ledgers always go through `/sync/push` with one record, online too: a lost answer then cannot make a second one. `failed` has the reason. Unreachable: outbox. Saving an edit of something still waiting replaces the waiting row.
- Purchase invoices: `POST /purchase-invoices` with `id`. The id is made when the form opens and stays the same until it is saved. Offline, unreachable, or vendor or batch still in the outbox: outbox.

**Not safe to repeat, so needs a connection.** The server makes a new record on every call. Purchase orders (create, confirm, cancel, receive), cancelling a purchase invoice, items, godowns, categories, stock entries, deleting a batch, vouchers, accounting groups, deleting a ledger or a payment.
- Never put these in the outbox and never repeat them automatically.
- While offline the buttons are disabled, with "Needs a connection." next to them.
- Unreachable during the call: "The server did not answer. It may already have saved this. Check the list before trying again." The form stays open.
- After success: sync, so that the local data follows. If a sync is running, wait for it and start another.

Numbers in forms: a text that is not a number, or has a comma, is an error, never 0 or a guess. Empty optional fields are sent as null, not left out: a left-out field stays as it was on the server.
Dates in forms are days in India. A day is sent as the UTC time of its midnight in India, 30/12/2026 as `2026-12-29T18:30:00Z` (the server ignores an offset such as `+05:30`); `due_date`, `expected_delivery_date`, `manufacturing_date` and `expiry_date` as `YYYY-MM-DD`. Shown days: `invoice_date` and `po_date` in India time, the four others the first 10 characters as they are.

## Purchase
Needs `purchase.view`. Vendors: `parties` with `type` `vendor` or `both`, active, sorted by name.

### Totals
```
base     = quantity × conversion_factor        conversion_factor 1 for the item's own unit
taxable  = base × rate × (1 − discount/100)    the rate is always per own unit
gst      = taxable × gst_rate/100              intra-state: half CGST, half SGST; inter-state: IGST
```
The server stores each line's taxable, CGST, SGST, IGST and line total (taxable + gst) rounded to 2 decimals (half away from zero, after cutting the binary number to 14 or 15 digits: 1.00499999999999989 is 1.005), and each invoice total is the sum of those. Show the same. There is no round off to whole rupees.

### Purchase invoices
- List from the local database, the last 500, newest first (by day, within a day waiting ones first, then the latest made), waiting ones included: number, vendor's number, vendor, date, total, balance due, status. Search in number, vendor's number and vendor. A cancelled one shows no balance due: the server keeps the old one. Opening one shows its lines (item, batch, godown, quantity, unit, rate, discount, GST, total) and totals.
- New (`purchase.create`): vendor, invoice date (today), vendor's invoice number, due date (optional), inter-state, notes, lines. A line: item, batch, godown, quantity (1), unit, rate, discount, GST %.
- Choosing a vendor sets inter-state: the vendor's `state_code` is set and differs from `user.company.state_code`. The user can change it.
- Choosing an item fills: unit and factor of its alternate unit with `is_default_purchase`, else its own unit and 1; rate `purchase_price`; GST `igst`, also when that is 0; the default godown; no batch. Units offered: own unit, then `item_alternate_units`.
- Batch only for items with `is_batch_tracked`; from `batches` of the item plus waiting ones. The same item can be on several lines, for several batches. "New batch" is offered there.
- Valid: a vendor, at least one line, every line with item, godown, quantity ≥ 0.001, rate ≥ 0, discount 0 to 100, GST ≥ 0.
- Body: `{id, party_id, invoice_date, vendor_invoice_number, due_date, is_inter_state, notes, lines: [{item_id, batch_id, godown_id, quantity, unit, conversion_factor, rate, discount_percent, gst_rate}]}`. The server gives the number; until then `OFFLINE-{ms since 1970}`.
- Refused: show the reason, keep the form.
- Like the cart, an open purchase invoice or order form survives a 401 and is shown again after signing in. Sign-out, another company or another server drop it.
- Cancel (`purchase.edit`, status `confirmed`, not waiting): confirm first, then `POST /purchase-invoices/bulk-cancel {ids: [id]}`. It takes the stock out again and removes the accounting entry. Answer `cancelled: 0` means it was not confirmed any more: show `message`.
- New vendor (`party.create`): name, phone, GSTIN (15 characters if given, sent in capitals). Record: `{id, name, phone, gstin, state_code, type: "vendor", is_active: true}`, `state_code` = first 2 digits of the GSTIN, else null.

### Purchase orders
- List from the local database, the last 500: number, vendor, date, expected date, total, status (`draft`, `confirmed`, `partially_received`, `received`, `cancelled`). Search in number and vendor. Opening one shows lines with ordered and received quantity.
- New (`purchase.create`): vendor, date (today), expected delivery (optional, not before the date), notes, lines of item, quantity in the item's own unit, rate, discount, GST. `POST /purchase-orders {party_id, po_date, expected_delivery_date, notes, lines: [{item_id, quantity, rate, discount_percent, gst_rate}]}`. The server always splits GST as CGST and SGST.
- With `purchase.edit`: Confirm (`draft`) and Cancel (`draft`, `confirmed`, `partially_received`; ask first): `PATCH /purchase-orders/{id}/status {status}`.
- Receive (`confirmed`, `partially_received`; `purchase.edit`): date (today) and per line with something pending a quantity, filled with the pending one (ordered − received); an emptied one is 0. At least one above 0, none above pending. `POST /purchase-orders/{id}/receive {receipt_date, notes, lines: [{po_line_id, quantity}]}`, without lines of 0. The server makes the purchase invoice, in the default godown.

Not included: OCR.

## Inventory
Needs `inventory.view`. Lists come from the local database unless noted.

- **Items**: name, SKU, HSN, unit, category, GST %, purchase price, selling price, stock (all godowns), inactive ones marked. Search in name, SKU and HSN. New (`inventory.create`) `POST /items`, edit (`inventory.edit`) `PUT /items/{id}`: `name, sku, hsn_code, unit, item_group_id, igst, cgst, sgst (igst/2 each), mrp, purchase_price, selling_price, reorder_level (whole number, 0 if empty: the server fails on null), is_batch_tracked, is_active (edit only), alternate_units: [{unit, conversion_factor, selling_price, is_default_purchase, is_default_sale}]`. Units: `units` with `status` `active`, value sent, label shown; when editing also the item's present unit. An alternate unit cannot be the own unit or appear twice; at most one is the default for purchase, and one for sale. Always send all alternate units: one left out is deleted.
- **Stock**: one row per item and godown from `stock_balances`, batches added up, waiting documents counted as in POS: item, SKU, godown, stock, unit, reorder level, status. Status goes by the item's stock in all godowns: "Out of stock" at 0 or less, "Low" below a reorder level above 0, else "OK". Filters: search, godown, low or out of stock only.
- **Batches**: item, batch number, manufacturing, expiry, stock, purchase price, selling price, status: "Expired" before today, "Expiring soon" within 30 days, "OK", "No expiry". Sorted by expiry, those without last. Filters: search in item and batch number; all, expiring soon, expired. New (`inventory.create`) and edit (`inventory.edit`) with `/sync/push`: `{id, item_id, batch_number, manufacturing_date, expiry_date, purchase_price, selling_price}`; expiry not before manufacturing. Delete (`inventory.delete`): confirm, `DELETE /batches/{id}`, then remove the local row; the pull does not report deleted batches.
- **Stock entry** (`inventory.create`), one form for three kinds. Fields: item, batch if tracked (optional), godown, quantity above 0 in the own unit, rate per own unit (filled with `purchase_price`), narration.
  - Opening stock: `POST /stock-ledger/opening`.
  - Adjustment: add or reduce, `POST /stock-ledger/adjustment` with a negative quantity to reduce; narration at least 3 characters.
  - Transfer: from and to godown, different, `POST /stock-ledger/transfer {from_godown_id, to_godown_id, …}`.
  - After success the form is emptied except its kind and godown.
- **Movements**: online only. `GET /stock-ledger?per_page=50&page=N`, with `item_id` and `type` if chosen: date, item, godown, batch, type, quantity, rate, narration. Paging with `current_page` and `last_page`. An item's row in Items opens it for that item. Types: `opening`, `purchase`, `purchase_reversal`, `sale`, `sale_reversal`, `adjustment`, `transfer_in`, `transfer_out`; another type is shown as it is.
- **Godowns**: name, code, address, default, active. New `POST /godowns`, edit `PUT /godowns/{id}`: `name, code, address, is_active` (edit only). The default godown is only shown: the server would allow two.
- **Categories**: name, parent, active. New `POST /item-groups`, edit `PUT /item-groups/{id}`: `name, parent_id, is_active` (edit only). A category cannot be its own parent.

A new item starts with GST 18.

## Accounting
Needs `accounting.view`; adding needs `accounting.create`, changing `accounting.edit`, deleting `accounting.delete`. Every rule is the server's; the apps add up and check only what is written here.

### Reading online data
Vouchers, payments and all reports come from the server: deleted vouchers are missing from the pull, so the local `vouchers` table can be wrong and is not used.
- Each good answer is kept in `docs` (`tbl` `saved`, `id` = path with its query, `body` = `{"at": ISO time, "body": the answer as text}`), the 60 latest ones.
- Unreachable: show the kept answer for the same path and query, with "Offline: saved {time}". None: "Cannot reach the server. You may be offline.", with the period and filters still there to change, and the waiting payments still listed. Any other error is shown, not the kept answer.
- Load again when the page opens, the filter changes, the connection returns, or a sync ends. Keep showing the old rows meanwhile.
- `voucher_date` in ledger books is `2026-12-29 18:30:00`, in UTC. Show the day in India.

### Period
One choice for all accounting pages, kept while the app is open: a financial year (`financial_years`, newest first) or two dates. First: the year covering today, else the one with `is_current`, else the newest.
- Year: `financial_year_id`. Dates: `date_from` = midnight in India of the first day, `date_to` = 23:59:59 in India of the last day, both in UTC with `Z`. First after last: an error, nothing is asked.
- Years run on days in India: the first 10 characters of `start_date` and `end_date`, both included.

### Vouchers
- List: `GET /vouchers?per_page=50&page=N` with the period, and `voucher_type` and `search` (number) if set: number, date, type, ledgers, amount (Σ debit), narration. Types: `contra`, `payment`, `receipt`, `journal`, `sales`, `purchase`, `payroll`; another is shown as it is.
- Opening one, here or from a report: `GET /vouchers/{id}`: number, type, date, narration, and per line ledger, group, narration, debit, credit. "Made automatically" when `source` is `auto`. The server never changes or deletes a voucher.
- New: Payment, Receipt, Contra, Journal. `POST /vouchers {financial_year_id, voucher_date, voucher_type, narration, lines: [{ledger_id, debit, credit, narration}]}`. The server gives the number; say it.
  - `financial_year_id` is the year whose days include the date. None: "No financial year covers this date."
  - Payment: "Payment from", a cash or bank ledger, credited with the total and first in `lines`; then one debit line per ledger that is not cash or bank. Receipt: the same turned round, "Received into" debited.
  - Contra: at least 2 lines, only cash and bank ledgers. Journal: at least 2 lines, any ledger.
  - Contra and journal lines have a debit or a credit above 0, never both. Σ debit = Σ credit, compared in paise. Show both sums and the difference while typing; what is not a number counts as 0 there.
  - Amounts have at most 2 decimals. A ledger is used once per voucher.
  - Cash or bank ledger = its group has `system_key` `cash_account` or `bank_account`.
  - With a connection, show the balance of each chosen ledger: `GET /ledgers/{id}/balance` gives `data.{balance, balance_type}`. If that fails show nothing.

### Payments and receipts
Money paid to or received from a customer or vendor. The server makes the voucher itself and updates the invoice.
- List: `GET /payment-receipts?per_page=50&page=N` with the period (for dates, `date_from` = the day before the first day and `date_to` = the last day, as `YYYY-MM-DD`, because the server compares UTC days; then drop the rows whose day in India is outside), and `type` and `search` (number) if set: number, date, party, type, mode, amount, notes. Waiting ones come first on page 1, whatever the filter.
- New: type, party (all active ones but the walk-in customer), date (today), amount above 0 with at most 2 decimals, mode `cash`, `bank`, `cheque`, `upi`, `other`, reference, bank name (not for cash), notes, and an unpaid invoice (optional): sales invoices for a receipt, purchase invoices for a payment. Changing the type or party clears the invoice.
- Unpaid invoices of the party: from the local database and the outbox, not draft or cancelled, due > 0, oldest first. Due = `balance_due` less waiting payments for it. Choosing one fills the amount with it; the amount cannot be above it.
- `POST /payment-receipts {id, party_id, type, receipt_number, receipt_date, amount, payment_mode, reference_number, bank_name, notes, sales_invoice_id, purchase_invoice_id}`, safe to repeat. The id is made when the form opens. `receipt_number` = `REC-` or `PAY-`, the date as `YYYYMMDD`, `-`, the first 6 characters of the id in capitals.
- Offline, unreachable, or party or invoice still in the outbox: outbox `payment`. Refused: show the reason, keep the form.
- Also offered on a bill or purchase invoice with something due, with party, invoice and amount filled in (not for the walk-in customer).
- Delete: confirm, `DELETE /payment-receipts/{id}`. It removes the voucher and the invoice is due again.

### Ledgers
From the local database, waiting ones included: name, alias, group, opening balance with Dr or Cr, "System". Search in name and alias; filter by group. A row opens its statement.
- New and edit with `/sync/push`, table `ledgers`: `{id, name, alias, group_id, opening_balance, opening_type, opening_date, updated_by}`, for a new one also `created_by`; both are the user's id. Opening balance 0 if empty, at most 2 decimals. Active groups are offered, and the ledger's own.
- Name and group are fixed for system ledgers and for those of a party or employee (`ledgerable_id`): the server finds or renames them itself.
- Delete: not for those. Confirm, `DELETE /ledgers/{id}`; the server refuses when it has entries.

### Chart of accounts
A tree from the local database: the types Assets, Liabilities, Equity, Income, Expenses, in them the groups with their groups and ledgers, by name, groups first. A group or ledger whose group is missing (the server leaves inactive groups out of reports) stands directly under its type, here and in the reports. Search shows matches with the groups above them.
- New group: `POST /accounting-groups {name, code (required, up to 20 characters), type, parent_id, balance_type dr|cr}`. With a parent, the type is the parent's. Edit: `PUT /accounting-groups/{id} {name, balance_type, is_active}`; name and nature are fixed for system groups. Delete: not system groups, nor one that has groups or ledgers in it here (the server does not check). Confirm, `DELETE /accounting-groups/{id}`.

### Reports
All `GET /reports/…` with the period. Amounts of 0 are blank. Balances as amount with Dr (debit more) or Cr.
- **Ledger statement**: `ledger-transactions?ledger_id=`. The server sends the newest first; turn it round. **Cash book**: `cash-book`. **Bank book**: `bank-book`, with `ledger_id` when a bank was chosen; `banks` are the choices. All three alike: opening balance (`ledger.opening_debit` − `opening_credit`), then date, voucher number, type, narration, debit, credit, balance, oldest first; at the end Σ debit, Σ credit and `closing_balance`. A row opens its voucher.
- **Day book**: `day-book`: number, date, type, narration, debit, credit, and per voucher its lines; totals from `summary`. A row opens its voucher.
- **Trial balance**: `trial-balance`: flat rows, `parent_id` = the group above. A tree by type as in the chart of accounts; a group's six amounts (opening, entries, closing; Dr and Cr) are the sums of all ledgers under it. Rows with only zeros are hidden unless "Show zero balances" is on. Below: `summary` totals, and "Difference" when it is not 0. A ledger opens its statement.
- **Profit and loss**: `profit-and-loss`: two trees. Expenses: opening stock first, then `expense` rows; total = `total_expense` + `opening_stock`. Income: `income` rows, then closing stock; total = `total_income` + `closing_stock`. Net profit or loss from `net_profit_loss`.
- **Balance sheet**: `balance-sheet`, the position on the period's last day. Liabilities and equity: `liability` and `equity` rows as Cr − Dr, then net profit (added) or net loss (taken off); total = `total_liabilities_equity` ± `net_profit`. Assets: `asset` rows as Dr − Cr, then closing stock; total = `total_assets` + `closing_stock`. "Out of balance" when `difference` is 0.01 or more either way.
- **Audit trail** (`audit.view`): `audit-trail?per_page=50&page=N`, with `subject_type`, `event` (`created`, `updated`, `deleted`) and `search` if set; `meta.{current_page, last_page}`. Time, user, action, module, record (`subject_label`); opening one lists the fields of `properties.attributes` with before (`properties.old`) and after, only those that differ, without `updated_at_local`, `synced_at` and `sync_status`. Modules: `subject_types` of `audit-trail/filters` (`key`, `label`).

Trees open with the types and the top groups visible; "Expand all" and "Collapse all".

Not included: managing financial years, printing and exporting reports.

## Payroll
Needs `payroll.view`; adding needs `payroll.create`, changing `payroll.edit`, deleting `payroll.delete`. The server calculates every salary and makes the vouchers; the apps only show them. Nothing here has an id that makes it safe to repeat, so every change is online only, with the usual two texts, followed by a sync and a new reading of the page. Reading works as in "Reading online data", so the last answers are there offline.

Days (birth, joining, effective from) are sent as `YYYY-MM-DD` and come back as UTC times; show the day in India. Lists: `per_page=500`, all pages, then search and filter here.

### Departments and designations
One page, two lists: name, department (designations only), Active. `GET|POST /departments`, `PUT|DELETE /departments/{id}` `{name, is_active}`; `/designations` the same with `department_id`. Name required. Delete: confirm.

### Employees
- List: `GET /employees`: code, name, department, designation, phone, joining date, gross salary per month (or "No salary"), status. Search in name, code and phone; filter by department and by active (first), inactive, all.
- New and edit: `POST /employees`, `PUT /employees/{id}`: `name` and `joining_date` required; `gender` (`male`, `female`, `other`), `date_of_birth`, `phone`, `email`, `address`, `city`, `state`, `department_id`, `designation_id`, `bank_account_name`, `bank_account_no`, `bank_ifsc`, `bank_name`, `pan`, `pf_number`, `esi_number` null when empty; `employment_type` (`permanent` first, `contract`, `part_time`), `is_pf_applicable`, `is_esi_applicable` (both on at first) never null; `is_active` only when editing. The server gives the code. A department or designation that is gone counts as none. Active ones are offered, and the employee's own.
- Delete: confirm. Old payroll runs keep the name and the payslip.
- **Salary**: the employee's `salary_structure` (null: none yet). Basic, HRA, DA, conveyance, medical, special allowance; professional tax, TDS; one amount per salary component (active ones, and those the salary already has); effective from. All amounts at least 0, at most 2 decimals, empty is 0; basic above 0. Highest: professional tax 999999.99, TDS 99999999.99, others 9999999999.99. Shown while typing: gross (six earnings and earning components) and fixed deductions (professional tax, TDS, deduction components).
  - `POST /employees/{id}/salary-structure {effective_from, basic, hra, da, conveyance, medical, special_allowance, professional_tax, tds_amount, custom_components}`: every amount a number, never null. `custom_components`: `[{definition_id, name, type, amount}]` with the amounts above 0, or null. It replaces the salary; needs `payroll.edit`.
  - The one saved last counts, whatever its date; the date starts as today. After saving read `GET /employees/{id}/salary-structure`; `data` null: "The server did not keep this salary. Save it again."
  - With a salary split set: a field "Total gross". Typing an amount fills every earning with its percentage, each rounded to paise half up, and those without one with 0. Deductions stay.
- **Advances**: `GET /employees/{id}/advance-balance` gives `{outstanding, vouchers: [{id, voucher_number, voucher_date, narration, amount}]}`. Show the outstanding amount and the vouchers; one opens its voucher with `accounting.view`. Pay (`payroll.edit`): cash or bank ledger, amount above 0 with at most 2 decimals, date (today) that a financial year covers, description: `POST /employees/{id}/advance {payment_ledger_id, amount, advance_date, description}`, date as midnight in India. The server does not take advances off the salary.

### Payroll runs
- List: `GET /payroll-runs`: month and year, status (`draft`, `approved`, `paid`), working days, gross, deductions, net. A row opens the run.
- Generate (`payroll.create`): month and year (this month first), working days 1 to 31 (26), notes: `POST /payroll-runs/generate {month, year, working_days, notes}`, then open the new run. The financial years must cover the first of the month: "No financial year covers this date." Say who is left out: active employees without a salary. When all of them are, refuse: the run would be empty.
- Run: `GET /payroll-runs/{id}`: per entry the employee (deleted ones too; a missing one is "Deleted employee", without a payslip and with fixed present days), present days, gross, PF, ESI, professional tax, TDS, other deductions (deduction components), deductions, net, Paid; the run's totals with the employer's PF and ESI; its voucher and the payment vouchers (`payment_voucher`), which open with `accounting.view`. By employee name.
- Draft (`payroll.edit`): present days, whole, 0 to the working days, for one employee or for all chosen ones, one after the other: `PATCH /payroll-runs/{id}/entries/{entry} {present_days}`. Never at the same time, or the server's totals are wrong.
- Approve (`payroll.edit`): confirm with the net total; the voucher gets the first of the month as its date. `PATCH …/approve`. If the answer has no `voucher_id`: "Approved, but the server made no voucher. Check the salary ledgers."
  - The voucher balances: deduction components and TDS go to Salary Payable, a net salary below 0 is a debit to the employee. When the server cannot make one, it refuses the approval with the reason.
- Pay an approved run (`payroll.edit`): choose unpaid entries with a net of 0 or more, and a cash or bank ledger; confirm with the sum. `PATCH …/mark-paid {entry_ids, payment_ledger_id}`. The voucher gets today's date. When all are paid the server sets `paid`.
- Payslip: `GET /payroll-runs/{id}/payslip/{employee}` is a PDF; save it in the temporary folder and open it with the computer's PDF program. Online only.
- Delete a draft (`payroll.delete`): confirm. The month can be generated again.

### Salary components
`GET|POST /salary-component-definitions`, `PUT|DELETE …/{id}`: `name` (up to 100 characters), `type` `earning` or `deduction`, `is_active` when editing. Salaries already saved keep theirs.
Salary split (`payroll.edit`): a percentage for each of the six earnings and each active earning component, at least 0, at most 2 decimals, together exactly 100: `PUT /company-settings {settings: {salary_distribution_percentages: "<JSON text: {basic: 50, …, <component id>: 5}>"}}`, without zeros. Read from `GET /company-settings`, `data.salary_distribution_percentages`; missing or not JSON: none.

Not included: attendance and leave, which the server does not have.

## Receipt
Drawn natively, 58 mm or 80 mm wide, always in English because the customer receives it. Company name, GSTIN, phone; number, date in India; customer (name, GSTIN, phone, each only if set, not for walk-in); lines; subtotal (taxable), CGST/SGST/IGST if above 0, the saved round off, net payable, balance due if above 0. Custom HTML thermal templates are not used.

WhatsApp opens `https://wa.me/{phone}?text=…` in the browser; 10 digits get `91` in front. The text has the public link `{server}/api/v1/public/invoices/{share_token}` when there is a token.

## Theme and language
- Appearance: System, Light, Dark. Accent: blue, indigo, violet, pink, rose, amber, emerald, teal. Both apply at once and are kept.
- Language: English, हिन्दी. Applies at once, keeps the cart. First start follows the system language.
- Data, and what a customer receives, is never translated.

## Screens
Sidebar: Sales (POS, Bills), Purchase (Purchase Invoices, Purchase Orders), Inventory (Items, Stock, Batches, Stock Entry, Movements, Godowns, Categories), Accounting (Vouchers, Payments, Ledgers, Chart of Accounts, Audit Trail), Reports (Ledger Statement, Cash Book, Bank Book, Day Book, Trial Balance, Profit & Loss, Balance Sheet), Payroll (Employees, Payroll Runs, Departments, Salary Components), Waiting (with a count), Settings. Purchase, Inventory, Accounting, Reports and Payroll only with their `view` permission (Reports: `accounting.view`), Stock Entry only with `inventory.create`, Audit Trail only with `audit.view`. Always visible: connection, last sync, Sync now.
Shortcuts (Mac / Windows): search F2 or ⌘F / F2 or Ctrl+F, payment ⌘↩ / Ctrl+Enter, hold ⌘D / Ctrl+D, print last bill ⌘P / Ctrl+P.
