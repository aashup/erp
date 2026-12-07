# reports

"Account Books" reports, under the sidebar's **Reports** group (`accounting.view`). Each page:
- keeps draft and applied date-range filter state and shows it in a [`FilterPanel`](../../components/ui/README.md);
- converts the range with `localDateToUtcRange()` before calling the API;
- has a **Print** button that calls `window.print()`.

The backend falls back to the selected FY (axios injects `financial_year_id`) when no dates are applied.

| Page | Route | What it does | API | Query key |
|---|---|---|---|---|
| [`CashBook.tsx`](CashBook.tsx) | `/reports/account-books/cash-book` | Cash ledger transactions with opening and closing balance and running totals | `reportsApi.cashBook` | `['report-cash-book', from, to]` |
| [`BankBook.tsx`](BankBook.tsx) | `/reports/account-books/bank-book` | Bank ledger transactions with a bank-account selector (`banks` list returned by the API) | `reportsApi.bankBook` | `['report-bank-book', from, to, bankId]` |
| [`LedgerBook.tsx`](LedgerBook.tsx) | `/reports/account-books/ledger` | Statement for any ledger picked via SlideSelect. Accepts `location.state.{ledgerId, ledgerName}`, so Parties, Sales and Purchase pages can deep-link to a party's ledger. | `reportsApi.ledgerTransactions`, `ledgersApi.list` | `['report-ledger-book', ledgerId, from, to]` |
| [`DayBook.tsx`](DayBook.tsx) | `/reports/account-books/day-book` | All vouchers in the range, each with its Dr/Cr lines | `reportsApi.dayBook` | `['report-day-book', from, to]` |

None of these keys include `selectedFY?.id`, which the project guide asks for. An FY switch still refetches them because the Header invalidates all queries.
