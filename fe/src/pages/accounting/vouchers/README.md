# vouchers

Per-type manual voucher entry forms, rendered by [`VoucherEntryForm.tsx`](../VoucherEntryForm.tsx) at `/accounting/vouchers/:type/new`. Every form posts to `vouchersApi.create` (`POST /vouchers`) with explicit Dr/Cr `lines`, invalidates `['vouchers']`, and returns to `/accounting/vouchers/:type`.

Shared behaviour:
- The voucher date defaults to the header working date (`useDateStore`) and is limited to the FY bounds (`useFYBounds`).
- Dates are submitted via `dateToUtcIso()`.
- `financial_year_id` is sent from `useSelectedFYId()`.
- Ledgers come from `ledgersApi.list` (key `['ledgers-all']`) and are picked with `SlideSelect`.
- A ledger already chosen in another row is excluded from the picker.
- [`LedgerBalanceBadge`](../../../components/accounting/README.md) shows the current balance of each selected ledger.

| File | Purpose |
|---|---|
| [`JournalVoucherForm.tsx`](JournalVoucherForm.tsx) | Prop `voucherType`. Free multi-line Dr/Cr entry; validated by `journalSchema`, which needs at least 2 lines and debit = credit within 0.01. Also used for any `:type` without a dedicated form. |
| [`ContraVoucherForm.tsx`](ContraVoucherForm.tsx) | Dr/Cr lines restricted to ledgers in the Bank (group code `1210`) and Cash (`1220`) groups. Uses `journalSchema` with `voucher_type: 'contra'`. |
| [`PaymentVoucherForm.tsx`](PaymentVoucherForm.tsx) | "Payment From" is a bank or cash ledger (1210/1220) and is **credited**. The lines are non-cash/bank ledgers and are **debited**. Validated by `paymentVoucherSchema` (at least 1 line, total > 0). |
| [`ReceiptVoucherForm.tsx`](ReceiptVoucherForm.tsx) | Mirror of Payment: "Received Into" bank/cash is **debited** and each "Received From" line is **credited**. |
| [`PaymentReceiptForm.tsx`](PaymentReceiptForm.tsx) | Party-based payment/receipt form posting to `paymentReceiptsApi.create` (`paymentSchema`). **Not imported anywhere**, so it is dead code. |
| [`VoucherFormHeader.tsx`](VoucherFormHeader.tsx) | Shared header showing the voucher type icon, label and shortcut from `TYPE_CONFIG`, plus a back link. |
| [`schemas.ts`](schemas.ts) | Zod schemas: `journalLineSchema`/`journalSchema` (balanced Dr = Cr), `paymentSchema` (party payment receipt), `paymentVoucherLineSchema`/`paymentVoucherSchema`. |
| [`types.ts`](types.ts) | `VoucherTab` (`contra`, `payment`, `receipt`, `journal`, `sales`, `purchase`), `TYPE_CONFIG` (label, F-key shortcut, icon, colours), and `PAYMENT_TYPES` (only referenced in a commented-out line). The F-key labels are display only; no routed page binds those keys (only the dead `VouchersEntry.tsx` did). |
