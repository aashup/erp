# pos2

Alternative full-screen POS at `/pos2` ("POS-2" in the sidebar, `pos.view`). It is a **near-copy of [`../pos`](../pos/README.md)**: each `*2.tsx` file duplicates its counterpart with the same props, keyboard shortcuts, offline queueing, hold/resume and print/WhatsApp logic. Fixes to one copy are not shared with the other.

| File | Counterpart | Differences |
|---|---|---|
| [`POSPage2.tsx`](POSPage2.tsx) | `POSPage` | Cart lines carry `unit` and `conversionFactor`, so items can be sold in **alternate units**. `handleAddItem(item, variantUnit, factor, price)` keeps a separate line per item+unit and sends `unit` / `conversion_factor` in the checkout, hold and offline payloads. |
| [`POSItemSearch2.tsx`](POSItemSearch2.tsx) | `POSItemSearch` | Expands items with `alternate_units` into selectable unit **variants**, each with its own selling price. |
| [`POSCart2.tsx`](POSCart2.tsx) | `POSCart` | Shows the unit, rate per unit, and stock converted by the conversion factor. |
| [`POSPaymentModal2.tsx`](POSPaymentModal2.tsx) | `POSPaymentModal` | Same logic; the diff is mostly formatting. |
| [`POSCustomerBar2.tsx`](POSCustomerBar2.tsx), [`POSHeldBills2.tsx`](POSHeldBills2.tsx), [`POSReprintPanel2.tsx`](POSReprintPanel2.tsx) | same names without `2` | Essentially identical. |
