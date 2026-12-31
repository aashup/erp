# config

Laravel configuration. Most files are framework defaults. This page lists only what this project customizes or relies on.

| File | Notable settings |
|---|---|
| [`permission.php`](permission.php) | Spatie models are swapped for `App\Models\Permission` / `App\Models\Role` (UUID PK `uuid`). `column_names.model_morph_key = 'model_uuid'`. `teams = false`: roles belong to a company through `roles.company_id` instead |
| [`activitylog.php`](activitylog.php) | `activity_model = App\Models\Activity`, a company-scoped subclass read by `GET /reports/audit-trail`. Enabled through `ACTIVITY_LOGGER_ENABLED` (default true) |
| [`server_console.php`](server_console.php) | `allowed_emails` from `TELESCOPE_ALLOWED_EMAILS`: who may use the server console and Telescope |
| [`telescope.php`](telescope.php) | `path` is `api/telescope` (`TELESCOPE_PATH`). Enabled by default (`TELESCOPE_ENABLED`) |
| [`sanctum.php`](sanctum.php) | Default: `guard = ['web']`, tokens never expire (`expiration = null`) |
| [`auth.php`](auth.php) | Default `web` session guard and `users` provider. API routes use `auth:sanctum` bearer tokens |
| [`app.php`](app.php) | `timezone = 'UTC'`. This is why IST dates such as FY start and end are stored one day earlier |
| [`database.php`](database.php) | The default connection falls back to `sqlite`. Docker and phpunit use MySQL through `DB_*` |
| [`services.php`](services.php) | Stock entries only (postmark, resend, ses, slack). OCR and Tally settings are stored per company in `company_settings`, not here |

`cache.php`, `filesystems.php`, `logging.php`, `mail.php`, `queue.php` and `session.php` are unchanged framework defaults. Avatars and logos use the configured filesystem disk.
