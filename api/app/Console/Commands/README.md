# Commands

Custom Artisan commands. None are scheduled: `routes/console.php` only holds the stock `inspire` command.

| Command | File | What it does |
|---|---|---|
| `php artisan accounting:snapshot-closing-balances {financial_year_id}` | [`SnapshotClosingBalancesCommand.php`](SnapshotClosingBalancesCommand.php) | For every ledger of the FY's company, computes the closing balance (opening + posted voucher Dr/Cr in that FY) and upserts it into `ledger_closing_balances` |

How the opening balance is chosen:

- Balance-sheet ledgers carry forward the previous FY's snapshot.
- Income and expense ledgers reset to zero when a previous snapshot exists.
- Without a previous snapshot, the ledger's static `opening_balance` is used.

`ReportController` uses these snapshots as opening balances for the next FY.

Run the command when closing a year, before relying on next-year reports.
