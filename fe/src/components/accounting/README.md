# accounting

Small accounting-specific components shared by the voucher screens.

| Component | Props | Purpose | Used by |
|---|---|---|---|
| [`LedgerBalanceBadge`](LedgerBalanceBadge.tsx) | `ledgerId: string` | Fetches `ledgersApi.balance(ledgerId)` (query key `['ledger-balance', id]`, 30 s stale) and shows `Bal: ₹X DR/CR` next to a selected ledger. | Contra, Payment, Receipt and Journal voucher forms ([`pages/accounting/vouchers`](../../pages/accounting/vouchers/README.md)) |
| [`PaymentVoucherDetailModal`](PaymentVoucherDetailModal.tsx) | `record: PaymentReceipt \| null`, `onClose()` | Slide-over showing a payment/receipt's details (mode label, party, reference) and the journal lines posted for it, from `paymentReceiptsApi.journal(id)`. | Only `VouchersEntry.tsx`, which is not routed, so this component is effectively unused |
