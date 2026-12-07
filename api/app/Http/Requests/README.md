# Requests

Form Request classes. Only authentication uses them. Every other controller validates inline with `$request->validate()` (see [controllers](../Controllers/Api/V1/README.md)).

| File | Used by | Rules |
|---|---|---|
| [`Auth/LoginRequest.php`](Auth/LoginRequest.php) | `AuthController@login` | `email` required email, `password` required, `device_name` required (used as the Sanctum token name) |
| [`Auth/RegisterRequest.php`](Auth/RegisterRequest.php) | `AuthController@register` | `company_name`, `gstin` (nullable, 15 chars), `state`, `state_code` (2 chars), `name`, `email` (unique in `users`), `phone`, `password` (min 8, `confirmed`) |

`register` creates a `Company` (which fires [`CompanyObserver`](../../Observers/README.md): FY, default groups and units) and an admin `User`, then returns a token.
