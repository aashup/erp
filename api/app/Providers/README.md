# Providers

Service providers, listed in [`bootstrap/providers.php`](../../bootstrap/providers.php).

| Provider | Does |
|---|---|
| [`AppServiceProvider`](AppServiceProvider.php) | `boot()` registers the observers `Company → CompanyObserver`, `Employee → EmployeeObserver` and `FinancialYear → FinancialYearObserver`, and the explicit policies `PayrollRun → PayrollPolicy` and `Activity → ActivityPolicy`. `register()` is empty |
| [`TelescopeServiceProvider`](TelescopeServiceProvider.php) | Telescope setup. `$isLocal` is hard-coded to `true`, so the filter records **every** entry in every environment. Hides sensitive request details. `viewTelescope` gate. Toggle it with `TELESCOPE_ENABLED` |

`PartyObserver` is attached by the `#[ObservedBy]` attribute on the model, not here. `Company` has both the attribute and the `observe()` call.
