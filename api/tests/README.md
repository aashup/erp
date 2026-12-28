# tests

PHPUnit test suites. Coverage so far is offline sync and retry-safe creation; the rest are stock Laravel examples.

| File | Content |
|---|---|
| [`bootstrap.php`](bootstrap.php) | Safety guard. Exits unless the config is not cached, `APP_ENV=testing` and `DB_DATABASE=testing`. Then loads the Composer autoloader |
| [`TestCase.php`](TestCase.php) | Base test case (stock) |
| [`Feature/OfflineTestCase.php`](Feature/OfflineTestCase.php) | Base class: a company with a godown, item, customer and vendor, signed in as admin, plus an admin of another company |
| [`Feature/RetrySafeCreateTest.php`](Feature/RetrySafeCreateTest.php) | Repeating a bill or receipt with the same `id` never creates a second one |
| [`Feature/SyncTest.php`](Feature/SyncTest.php) | `sync/pull` paging, deletions, stock balances and company isolation; `sync/push` ids and refused tables |
| [`Feature/FinancialYearBoundaryTest.php`](Feature/FinancialYearBoundaryTest.php) | Every document, report and list splits the years at midnight in India |
| [`Feature/PostingIntegrityTest.php`](Feature/PostingIntegrityTest.php) | Stock, vouchers, paid amounts, statements and sorted lists after cancels, edits and deletes |
| [`Feature/YearCarryForwardTest.php`](Feature/YearCarryForwardTest.php) | Balances and earlier profit carry into the next year; trial balance, balance sheet and statements agree |
| [`Feature/CrashReportTest.php`](Feature/CrashReportTest.php) | App crashes are logged with the sender, checked and rate limited |
| [`Feature/UserAccessTest.php`](Feature/UserAccessTest.php) | New users can sign in with their role's permissions; who may change the company and numbering |
| [`Feature/NumberingPerCompanyTest.php`](Feature/NumberingPerCompanyTest.php) | Two companies can use the same document number; one company cannot use it twice |
| [`Unit/ExampleTest.php`](Unit/ExampleTest.php) | `assertTrue(true)` |
| [`Feature/ExampleTest.php`](Feature/ExampleTest.php) | `GET /` expects 200. `routes/web.php` only defines routes under `/api`, so this test likely fails as written |

## Running

```bash
php artisan test            # or: composer test  (runs config:clear first)
php artisan test --testsuite=Feature
```

[`phpunit.xml`](../phpunit.xml) defines the `Unit` and `Feature` suites. It points at a MySQL host named `mysql`, but the docker-compose database service is named `db`, so adjust the host when running inside Docker. It uses database `testing`, with an array cache and 4 bcrypt rounds. Create the `testing` database first. Factories are in [`database/factories`](../database/factories/README.md).
