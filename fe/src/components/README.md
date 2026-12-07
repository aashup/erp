# components

Shared React components used across pages. Page-specific sub-components live next to their page in [`pages/`](../pages/README.md) instead.

| Folder | Contents |
|---|---|
| [`ui/`](ui/README.md) | Generic design-system primitives (Button, Input, Modal, DataTable, SlideSelect, FilterPanel…) and small "quick create" modals for master data |
| [`layout/`](layout/README.md) | The app shell: `AppLayout`, `AuthLayout`, `Header`, `Sidebar`, `Footer` |
| [`accounting/`](accounting/README.md) | Accounting-specific widgets (`LedgerBalanceBadge`, `PaymentVoucherDetailModal`) |

Conventions:
- Styling is Tailwind with `dark:` variants and the `primary-*` palette, which `ThemeContext` can re-map at runtime.
- Use `cn()` from [`lib/utils`](../lib/README.md) to merge classes.
- Components are named exports.
