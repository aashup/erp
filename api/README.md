# api

Laravel REST backend for the offline-first, GST-compliant ERP (Marg / Tally style) for Indian SMEs. It serves the React web app in [`../fe`](../fe) and the mobile app under `/api/v1`. It covers inventory, purchase, sales, POS, double-entry accounting, payroll, reports, invoice printing, Tally import and offline sync.

> Older docs (`CLAUDE.md`, the root `claude.md`) say "Laravel 11". `composer.json` actually requires **`laravel/framework ^13.0`** on **PHP ^8.3** (the Docker image uses PHP 8.4).

## Stack

| Package | Purpose |
|---|---|
| `laravel/framework` ^13 | Framework |
| `laravel/sanctum` ^4.3 | Bearer-token API auth (`auth:sanctum`) |
| `spatie/laravel-permission` ^7.2 | Roles and permissions (UUID primary keys, see [config](config/README.md)) |
| `spatie/laravel-activitylog` ^4.12 | Audit trail (`activity_log`), shown by `GET /reports/audit-trail` |
| `barryvdh/laravel-dompdf` ^3.1 | A4 invoice PDFs and payslip PDFs |
| `mpdf/mpdf` ^8.3 | The same PDFs when they contain Hindi, which DomPDF cannot draw |
| `laravel/tinker` | REPL |
| dev: `laravel/telescope`, `laravel/pint`, `laravel/pail`, `phpunit/phpunit` ^12, `fakerphp/faker`, `mockery` | Debugging, formatting, logs, tests |

The packages `maatwebsite/excel` and `@nozbe/watermelondb` appear in the plan docs but are **not installed**.

## Setup

### Docker (recommended), from the repo root

```bash
make start                 # docker compose up -d (api on :8000, runs composer install + artisan serve)
make migrate-fresh-seed    # php artisan migrate:fresh --seed inside the api container
make backend-log           # follow api logs
make tinker | make pint    # tinker REPL / code formatter
```

The `api` service bind-mounts `./api` and reads `./api/.env`. The Dockerfile also builds the `odbc` PHP extension, which the Tally ODBC import uses.

### Local

```bash
cd api
composer install
cp .env.example .env && php artisan key:generate
php artisan migrate:fresh --seed
php artisan serve
```

`composer setup` and `composer dev` (serve + queue + pail + vite) are also defined.

Demo logins (admin / manager / accountant / salesman) are created by [`UserSeeder`](database/seeders/README.md). The credentials are in the root [`claude.md`](../claude.md).

### Environment variables (`.env.example`)

Names only. Use your own values.

- **App:** `APP_NAME`, `APP_ENV`, `APP_KEY`, `APP_DEBUG`, `APP_URL`, `APP_LOCALE`, `APP_FALLBACK_LOCALE`, `APP_FAKER_LOCALE`, `APP_MAINTENANCE_DRIVER`, `BCRYPT_ROUNDS`
- **Logging:** `LOG_CHANNEL`, `LOG_STACK`, `LOG_DEPRECATIONS_CHANNEL`, `LOG_LEVEL`
- **Database:** `DB_CONNECTION` (`DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD` are commented out in the example; set them for MySQL)
- **Session / cache / queue:** `SESSION_DRIVER`, `SESSION_LIFETIME`, `SESSION_ENCRYPT`, `SESSION_PATH`, `SESSION_DOMAIN`, `BROADCAST_CONNECTION`, `FILESYSTEM_DISK`, `QUEUE_CONNECTION`, `CACHE_STORE`, `MEMCACHED_HOST`, `REDIS_CLIENT`, `REDIS_HOST`, `REDIS_PASSWORD`, `REDIS_PORT`
- **Mail:** `MAIL_MAILER`, `MAIL_SCHEME`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME`
- **AWS:** `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION`, `AWS_BUCKET`, `AWS_USE_PATH_STYLE_ENDPOINT`
- **Other:** `VITE_APP_NAME`, `TELESCOPE_ENABLED`

Some integration settings live **per company in the `company_settings` table**, not in `.env`: the OCR provider, model and API key (`ocr_provider`, `ocr_model`, `ocr_api_key`) and `tally_server_url`.

## Folder map

| Path | What's there |
|---|---|
| [`app/Http/Controllers/Api/V1`](app/Http/Controllers/Api/V1/README.md) | All API controllers (39) |
| [`app/Http/Requests`](app/Http/Requests/README.md) | Form requests (auth only) |
| [`app/Models`](app/Models/README.md) | Eloquent models (44) |
| [`app/Policies`](app/Policies/README.md) | Authorization policies (26) |
| [`app/Services`](app/Services/README.md) | Accounting posting, PDF/thermal rendering, payroll, Tally import, default chart of accounts |
| [`app/Traits`](app/Traits/README.md) | `HasUuid`, `HasSyncColumns`, `BelongsToCompany`, `FiltersByFinancialYear`, `CreatesOnce` |
| [`app/Observers`](app/Observers/README.md) | Company / FY / Party / Employee side effects |
| [`app/Helpers`](app/Helpers/README.md) | `NumberToWords` (Indian amount in words) |
| [`app/Console/Commands`](app/Console/Commands/README.md) | `accounting:snapshot-closing-balances` |
| [`app/Providers`](app/Providers/README.md) | Observer and policy registration, Telescope |
| [`config`](config/README.md) | Non-default config notes |
| [`database/migrations`](database/migrations/README.md) | Schema, grouped by module |
| [`database/seeders`](database/seeders/README.md) | Demo company, users, masters, transactions |
| [`database/factories`](database/factories/README.md) | Model factories |
| [`routes`](routes/README.md) | Route groups and the full endpoint reference |
| [`resources/views`](resources/views/README.md) | Invoice templates (A4 + thermal), public share page, payslip |
| [`tests`](tests/README.md) | PHPUnit setup (placeholder tests only) |

The existing [`CLAUDE.md`](CLAUDE.md) and [`PLAN.md`](PLAN.md) hold deeper design notes (Tally import, payroll, Spatie gotchas).

## Key conventions

- Messages for users go through `__()`, with their Hindi in `lang/hi.json`. The mobile app asks for Hindi with the `X-Language: hi` header (`SetLanguage` middleware); everyone else gets English.
- **UUID primary keys everywhere** ([`HasUuid`](app/Traits/README.md)). Spatie `roles`/`permissions` use a `uuid` PK column, not `id`.
- **Roles belong to a company.** Each company has its own admin, manager, accountant and salesman, plus any it adds. Changing them affects no other company.
- **Sync columns.** Almost every table has `sync_status` (`pending|synced|conflict`), `device_id`, `synced_at` and `updated_at_local` ([`HasSyncColumns`](app/Traits/README.md)). `POST /sync/push` and `GET /sync/pull` exchange them.
- **Multi-tenancy.** [`BelongsToCompany`](app/Traits/README.md) adds a global scope `company_id = auth()->user()->company_id` and auto-fills `company_id` on create. Line tables (`*_lines`, `batches`, `payroll_entries`) have no `company_id` and are scoped through their parent. `User` is **not** company-scoped.
- **Financial year is resolved on the server** from the document date (`FinancialYear::forDate()`, 422 if none) for PO, SO, sales invoices and purchase invoices. Auto-posted vouchers inherit `$invoice->financialYear`. Payments, receipts and payroll resolve the FY from the date and **fall back to the `is_current` FY**.
- **Financial years run on Indian calendar days; document times are stored in UTC.** 1 April 00:00 IST is 31 March 18:30 UTC, so never compare a document date with `start_date`/`end_date` directly. Use `FinancialYear::forDate()` to find a year, and `startsAt()`/`endsAt()` to filter by one.
- **Double entry.** Every voucher balances (sum of Dr equals sum of Cr). Invoices, payments/receipts, POS checkout and payroll auto-post through [`AccountingService`](app/Services/README.md). Vouchers are meant to be append-only (`DELETE /vouchers/{id}` returns 422).
- **Stock ledger is append-only.** Cancellations write `*_reversal` rows.
- **Document numbering.** Orders and invoices use per-FY [`document_counters`](database/migrations/README.md) (prefix such as `SI2627`). Voucher numbers use a company-wide counter in `company_settings` (`PREFIX-00001`).
- **Migrations are edited in place.** Don't add new migration files during initial development. Change the existing file and run `php artisan migrate:fresh --seed`.
- **Permissions** are `<module>.<view|create|edit|delete>` for the modules `inventory, purchase, sales, pos, accounting, party, branch, user, role, payroll, audit`. See [Policies](app/Policies/README.md).

## Tests

```bash
php artisan test        # or: composer test   (clears config first)
```

`tests/bootstrap.php` refuses to run unless `APP_ENV=testing` and the database is named `testing`, with no cached config. Only the stock Laravel example tests exist. See [tests](tests/README.md).
