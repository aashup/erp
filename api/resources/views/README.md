# views

Blade templates for invoice printing (A4 PDF and HTML/thermal), the public invoice share page, the payslip PDF and a minimal web login.

| View | Rendered by | Purpose |
|---|---|---|
| [`invoices/templates/pharma-distributor.blade.php`](invoices/templates/pharma-distributor.blade.php) | `InvoicePdfService` (slug `pharma-distributor`, the **default/fallback**) | A4 GST invoice with batch, expiry, HSN and per-line GST |
| [`invoices/templates/aidway-biotech.blade.php`](invoices/templates/aidway-biotech.blade.php) | `InvoicePdfService` (slug `aidway-biotech`) | Marg-style A4 invoice with an MRP column, GST class-wise summary and bank details |
| [`invoices/templates/thermal.blade.php`](invoices/templates/thermal.blade.php) | `InvoicePdfService::generateHtml(…, 'thermal', $paperSize)` | **Built-in thermal fallback**, used when the company has no default `ThermalTemplate` for the paper size. Font sizes switch on `$paperSize` (`2inch` = 58mm, `3inch` = 80mm) |
| [`invoices/public.blade.php`](invoices/public.blade.php) | `PublicInvoiceController@show` | Public share page (`/api/v1/public/invoices/{token}`) with Open Graph meta tags for WhatsApp previews. Embeds the thermal invoice HTML |
| [`payroll/payslip.blade.php`](payroll/payslip.blade.php) | `PayrollController@payslip` (DomPDF) | Payslip: company header, employee, attendance, earnings, deductions (including the custom-component snapshot), net pay, employer contributions |
| [`welcome.blade.php`](welcome.blade.php) / [`home.blade.php`](home.blade.php) / [`server/`](server) | `WebAuthController`, `ServerConsoleController` | Server console under `/api`: login, home, artisan commands, test email and health. The commands on offer are listed in `App\Services\ServerCommands` |

## Data passed to invoice templates

`InvoicePdfService` passes `$invoice` (with `lines.item`, `lines.batch`, `lines.godown`, `party`, `branch`, `godown`), `$company`, `$party`, `$lines`, `$amountInWords`, `$roundOff`, `$netPayable` and `$totalBeforeRoundOff`. HTML rendering also passes `$paperSize`.

User-editable thermal templates are **not** Blade. They are stored in `thermal_templates.html_content` and rendered by [`ThermalTemplateRenderer`](../../app/Services/README.md#thermaltemplaterenderer) with `{{variable}}` and `{{#if}}` substitution. The `invoice_templates` table and `default.blade.php` mentioned in older docs do not exist. The A4 templates are listed in `InvoiceTemplateRegistry`.

## DomPDF gotchas (from [`api/CLAUDE.md`](../../CLAUDE.md))

- Don't use the literal ₹ glyph in PDF templates. The default DejaVu Sans Regular font lacks it, so write `Rs.` instead.
- Never write `@endif@if` on one line. Put the `@if` on a new line.
- After editing a template, run `php artisan view:clear` (in Docker: `docker compose exec api php artisan view:clear`).
