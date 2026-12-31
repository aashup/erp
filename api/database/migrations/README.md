# migrations

Database schema for MySQL. **These files are edited in place during initial development. Don't add new migration files.** Change the existing file and run `php artisan migrate:fresh --seed` (or `make migrate-fresh-seed`).

Conventions:

- UUID primary keys everywhere (`foreignUuid` FKs).
- Every business table carries `sync_status` enum (`pending|synced|conflict`), `device_id`, `synced_at`, `updated_at_local` and timestamps.
- Most masters and documents use `softDeletes`.
- Date columns such as `start_date`, `end_date`, `invoice_date`, `voucher_date` and batch dates are **`datetime`** and stored as UTC (see the IST→UTC note in the [api README](../../README.md#key-conventions)).

Several files create more than one table, and some file names no longer match their contents (marked ⚠ below).

## Framework / packages

| File | Tables |
|---|---|
| `0001_01_01_000000_create_users_table` | Stock `users`, `password_reset_tokens`, `sessions`. These are dropped and recreated by `…200002_modify_users_table` |
| `0001_01_01_000001_create_cache_table` | `cache`, `cache_locks` |
| `0001_01_01_000002_create_jobs_table` | `jobs`, `job_batches`, `failed_jobs` |
| `…171616_create_personal_access_tokens_table` | Sanctum tokens (`uuidMorphs('tokenable')`) |
| `…171617_create_permission_tables` | Spatie `permissions`, `roles` (PK `uuid`, name unique per `company_id`; its foreign key is added in `create_companies_table`), and the pivots (`model_uuid` morph key) |
| `…171618`–`171620` activity_log | Spatie `activity_log` (UUID morphs, `event`, `batch_uuid`) |
| `2026_03_27_110641_create_telescope_entries_table` | Telescope |

## Core / tenancy

| File | Tables | Notable columns |
|---|---|---|
| `…200001_create_companies_table` | `companies` | `gstin`, `pan`, `state`, `state_code`, `logo_path` |
| `…200002_modify_users_table` | `users` (recreated), `password_reset_tokens`, `sessions` | `company_id`, `branch_id`, `role` enum `admin\|manager\|accountant\|salesman`, `is_active`, `profile_image_path`. Unique `(company_id, email)` |
| `…200003_create_branches_table` | `branches` (+ alters `users.branch_id` FK) | `code`, `state_code` |
| `…200004_create_financial_years_table` | `financial_years` | `label` (`YYYY-YY`), `start_date`, `end_date`, `is_locked`, `is_current` |
| `2026_03_26_000001_create_company_settings_table` | `company_settings` | `key`, `value` (text). Unique `(company_id, key)` |
| ⚠ `2026_04_11_create_document_counters_table` | `document_counters` | `document_type` enum (10 types), `prefix`, `next_number`. Unique `(company_id, financial_year_id, document_type)`. **This file also creates the payroll tables and `ledger_closing_balances`** (see below) |

## Accounting

| File | Tables | Notable columns |
|---|---|---|
| `…200005_create_chart_of_accounts_table` | `accounting_groups` | `parent_id`, `code`, `type` enum `asset\|liability\|equity\|income\|expense`, `system_key`, `is_system`, `balance_type` |
| `…200005_create_ledgers_table` | `ledgers` | `group_id`, `opening_balance`, `opening_type` dr/cr, `system_key` (unique per company), `ledgerable_type/id` morph, `is_bill_wise`, `allow_manual_entry` |
| ⚠ `2026_03_24_000013_create_journal_entries_table` | `vouchers`, `voucher_lines` | `voucher_number` (unique per company), `voucher_type` enum `purchase\|sales\|payment\|receipt\|journal\|contra\|payroll`, `source`, `reference_type/id`, `is_posted`. Lines: `ledger_id`, `debit`, `credit` |
| `2026_03_24_000018_create_payment_receipts_table` | `payment_receipts` | `type` payment/receipt, `receipt_number` (unique per company), `payment_mode`, optional `purchase_invoice_id` / `sales_invoice_id` |
| (in document_counters file) | `ledger_closing_balances` | `financial_year_id`, `ledger_id`, `closing_balance`, `balance_type`. Unique `(financial_year_id, ledger_id)` |

## Parties & inventory

| File | Tables | Notable columns |
|---|---|---|
| `…200006_create_parties_table` | `parties` | `type` enum `customer\|vendor\|both`, `gstin`, `state_code`, `credit_limit`, `opening_balance`, `balance_type`, `debtor_ledger_id`, `creditor_ledger_id` |
| `…200007_create_items_table` | `units`, `item_groups`, `items`, `item_alternate_units` | units: `value`/`label` unique per company. items: `sku`, `hsn_code`, `unit`, `cgst/sgst/igst`, `mrp`, `purchase_price`, `selling_price`, `reorder_level`, `is_batch_tracked`. alt units: `conversion_factor`, `is_default_purchase/sale` |
| `…200008_create_batches_table` | `batches` | `item_id`, `batch_number`, `manufacturing_date`, `expiry_date`, prices |
| `…200009_create_godowns_table` | `godowns` | `branch_id`, `is_default` |
| `…200010_create_stock_ledger_table` | `stock_ledger` | `type` enum `purchase, purchase_return, purchase_reversal, sale, sale_return, sale_reversal, transfer_in, transfer_out, adjustment, opening`, `date`, signed `quantity`, `rate`, `value`, `reference_type/id`, `batch_id`, `godown_id` |

## Purchase

| File | Tables | Notable columns |
|---|---|---|
| `2026_03_24_000011_create_purchase_orders_table` | `purchase_orders`, `po_lines` | `financial_year_id`, `po_number` (unique per company, nullable), `status` `draft\|confirmed\|partially_received\|received\|cancelled`. Lines: `received_quantity` |
| `2026_03_24_000014_create_purchase_invoices_table` | `purchase_invoices`, `purchase_invoice_lines`, `ocr_invoice_logs` | `invoice_number` (unique per company), `vendor_invoice_number`, `is_inter_state`, `status` `draft\|confirmed\|cancelled`, `cgst/sgst/igst_total`, `amount_paid`, `balance_due`. Lines: `unit`, `conversion_factor`, `batch_id`, `godown_id`. OCR log: `provider`, `model`, `raw_response`, `extracted_data` JSON, `status` |
| `2026_03_24_000015_create_purchase_returns_table` | `purchase_returns`, `purchase_return_lines` | `return_number` (unique per company). No API uses these yet |

## Sales

| File | Tables | Notable columns |
|---|---|---|
| `2026_03_24_000012_create_sales_orders_table` | `sales_orders`, `so_lines` | `so_number` (unique per company), `status` `draft\|confirmed\|partially_delivered\|delivered\|cancelled`. Lines: `delivered_quantity` |
| `2026_03_24_000016_create_sales_invoices_table` | `sales_invoices`, `sales_invoice_lines` | `invoice_number` (unique per company), `is_inter_state`, `is_printed`, `round_off`, `balance_due`, POS fields `pos_held`, `pos_payment_mode`, `amount_tendered`, `change_amount`, `share_token` (unique) |
| `2026_03_24_000017_create_sales_returns_table` | `sales_returns`, `sales_return_lines` | No API uses these yet |
| `2026_04_05_create_thermal_templates_table` | `thermal_templates` | `name`, `html_content` (longText), `paper_size` enum `2inch\|3inch`, `is_default`. Plain index only: MySQL has no partial unique index, so the controller enforces one default per paper size |

## Payroll (all inside `2026_04_11_create_document_counters_table`)

| Table | Notable columns |
|---|---|
| `departments`, `designations` | `name`, `is_active`. Designation has `department_id` |
| `employees` | `employee_code`, personal and bank details, `pan`, `pf_number`, `esi_number`, `is_pf_applicable`, `is_esi_applicable`, `employment_type`, `salary_ledger_id` |
| `salary_component_definitions` | `name`, `type` earning/deduction |
| `salary_structures` | `employee_id`, `effective_from`, `basic`, `hra`, `da`, `conveyance`, `medical`, `special_allowance`, `professional_tax`, `tds_amount`, `custom_components` JSON |
| `payroll_runs` | `month`, `year`, `working_days`, `status` `draft\|approved\|paid`, totals, `voucher_id`. Unique `(company_id, month, year)` |
| `payroll_entries` | `payroll_run_id`, `employee_id`, `present_days`, earnings, deductions, `net_salary`, employer PF/ESI, `custom_components`, `is_paid`, `payment_voucher_id` |

Document numbers (`invoice_number`, `po_number`, `so_number`, `voucher_number`, `receipt_number`, `return_number`) are unique **within a company**. Two companies can both have `SI2627-00001`, so always look a document up by number together with its `company_id`.
