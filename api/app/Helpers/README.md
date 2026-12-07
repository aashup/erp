# Helpers

Stateless utility classes.

| File | API | Used by |
|---|---|---|
| [`NumberToWords.php`](NumberToWords.php) | `NumberToWords::convert(float $amount): string` gives the amount in words in the Indian numbering system (Lakh, Crore), for example `"Twenty Nine Thousand … Rupees And Zero Paisa Only"` | `InvoicePdfService`, `ThermalTemplateRenderer` |
