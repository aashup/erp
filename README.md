# ERP: Offline-First, GST-Compliant ERP for Indian SMEs

A Marg / Tally-style ERP for retailers, wholesalers, pharma distributors and kirana stores. It covers inventory (with batch and expiry tracking), purchase, sales, POS, double-entry accounting with GST, payroll, and reports. It is designed to work offline and sync to a central server when connectivity returns.

## Repository layout

| Folder | What it is | Docs |
|---|---|---|
| [`api/`](api/) | Laravel 13 (PHP 8.3) REST API (Sanctum auth, MySQL). Business logic, accounting auto-posting, PDF and thermal invoice rendering. All routes live under `/api/v1`. | [api/README.md](api/README.md) |
| [`fe/`](fe/) | React 19 + Vite + TypeScript web app, also packaged as an Electron desktop app. Uses Tailwind v4, React Query, Zustand and Dexie (IndexedDB) for offline use. | [fe/README.md](fe/README.md) |
| [`osapp/`](osapp/) | Mac and Windows desktop app (Tauri v2) that shows the web app from `fe/`. | [osapp/README.md](osapp/README.md) |
| [`mobile/`](mobile/) | React Native (Expo) app. **Early scaffold:** only a permission-filtered menu exists so far. | [mobile/README.md](mobile/README.md) |

Each meaningful sub-folder has its own `README.md`. Start from the links above and follow the folder maps.

## Architecture at a glance

```
 ┌────────────┐   ┌──────────────┐   ┌──────────────┐
 │  fe (web / │   │ mobile (Expo)│   │  POS screens │
 │  Electron) │   │  (scaffold)  │   │  (in fe/)    │
 └─────┬──────┘   └──────┬───────┘   └──────┬───────┘
       │  Bearer token + financial_year_id  │
       └───────────────┬────────────────────┘
                       ▼
              ┌──────────────────┐      ┌────────┐
              │ api (Laravel 13) │◄────►│ MySQL  │
              │ /api/v1/*        │      └────────┘
              │ AccountingService│      ┌────────┐
              │ InvoicePdfService│◄────►│ Redis  │
              └──────────────────┘      └────────┘
```

### Key conventions

- **Multi-tenant:** every record belongs to a company (`BelongsToCompany` trait).
- **UUID primary keys and sync columns:** `sync_status`, `device_id`, `synced_at` and `updated_at_local` exist on every table to support offline-first sync.
- **Double-entry accounting:** saving a sales or purchase invoice auto-posts a journal voucher through `AccountingService`. The voucher's financial year is always the invoice's financial year, which the server resolves from `invoice_date`.
- **Financial year scoping:** the web app's axios interceptor injects the selected FY (`financial_year_id`) into every GET request. Report endpoints resolve their date range from explicit dates or from the FY.
- **Two print paths:** A4 PDF (`InvoicePdfService`, Blade templates) and thermal 58/80 mm HTML (`ThermalTemplateRenderer`, user-editable templates). Never mix them up.
- **Migrations are edited in place** during initial development. Don't add new migration files; reset with `migrate:fresh --seed`.
- **Accounting logic follows Tally / Marg conventions:** Groups → Ledgers → Vouchers. Sales tax goes to Output GST, purchase tax goes to ITC.

## Quick start (Docker)

You need Docker with Compose. [`docker-compose.yml`](docker-compose.yml) runs four services:

| Service | Image / build | Port |
|---|---|---|
| `db` | MySQL 9.6 (database `erp`) | 3306 |
| `redis` | Redis 7 | 6379 |
| `api` | `./api` (runs `composer install && php artisan serve`) | 8000 (plus 9003 for Xdebug) |
| `fe` | `./fe` (Vite dev server, proxies to `http://api:8000`) | 3000 |

Create `api/.env` from `api/.env.example` first. Then use the [`Makefile`](Makefile) targets:

```bash
make start                 # docker compose up -d
```

```bash
make migrate-fresh-seed    # reset DB and load demo data
```

```bash
make logs                  # tail api + fe logs
```

Other targets:

| Target | What it does |
|---|---|
| `rebuild`, `rebuild-fe`, `rebuild-api` | Force-rebuild images (and drop the `fe` `node_modules` volume) |
| `migrate`, `migrate-fresh`, `seed` | Database tasks |
| `tinker` | Open a Laravel REPL |
| `pint` | Run the PHP code style fixer |
| `backend-log`, `frontend-log` | Tail logs for one service |
| `down` | Stop everything |

Then open http://localhost:3000. Demo users for each role (admin, manager, accountant, salesman) are created by the seeders. Their emails are listed in [claude.md](claude.md#login-details).

## Feature modules

| Module | Backend | Frontend pages |
|---|---|---|
| Auth, users, roles and permissions | Sanctum, policies, role permissions | `pages/auth`, `Users`, `Groups` |
| Inventory | Items, item groups, units, godowns, batches, stock ledger | `pages/inventory` |
| Purchase | Purchase orders and invoices, OCR import | `pages/purchase` |
| Sales | Sales orders and invoices, A4 + thermal print | `pages/sales` |
| POS | POS checkout, hold, quick party | `pages/pos`, `pages/pos2` |
| Accounting | Groups, ledgers, vouchers (journal / payment / receipt / contra), auto-posting | `pages/accounting` |
| Reports | Trial balance, P&L, balance sheet, cash / bank / day / ledger books | `pages/accounting`, `pages/reports` |
| Payroll | Departments, employees, salary structures, payroll runs, payslips | `pages/payroll` |
| Settings | Financial years, invoice / inventory / payroll settings, thermal templates, theme, Tally import | `pages/settings` |

## Root-level documents

| File | Content |
|---|---|
| [claude.md](claude.md) / [AGENTS.md](AGENTS.md) | Canonical project guide for AI agents and developers: printing, FY rules, reports, dev rules, accounting reference, plan. |
| [claude2.md](claude2.md) | A condensed restatement of CLAUDE.md. |
| [plan.md](plan.md) | Plan for a separate **restaurant POS** (Electron) app that would reuse this ERP's backend. Despite its name, it is not the ERP plan. |
| [6may.md](6may.md) | Date / timezone (IST vs UTC) audit and the fixes applied on 6 May 2026. |
| [PAYROLL_PLAN.md](PAYROLL_PLAN.md) | Payroll module design (PF / ESI / PT, journal posting, payslips). |
| [POS_PLAN.md](POS_PLAN.md) | POS module schema and implementation plan. |
| [THERMAL_TEMPLATE_EDITOR_PLAN.md](THERMAL_TEMPLATE_EDITOR_PLAN.md) | User-editable thermal template editor design. |
| [theme_plan.md](theme_plan.md) | Accent colour themes on top of light / dark mode. |
| [unit_change.md](unit_change.md) | Multi-unit items with conversion factors. |
| [voucher_be_plan.md](voucher_be_plan.md) / [voucher_fe_plan.md](voucher_fe_plan.md) | Sequential voucher numbering via `company_settings`. |
| `tmp.txt` | Scratch notes (not project documentation). |

Tooling config: `.claude/` (Claude Code settings and `launch.json`), `.codex/`, `.continue/`.
