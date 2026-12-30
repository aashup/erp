<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Party;
use App\Models\PaymentReceipt;
use App\Models\PurchaseInvoice;
use App\Models\SalesInvoice;
use App\Models\Voucher;
use App\Services\AccountingService;
use App\Traits\CreatesOnce;
use App\Traits\FiltersByFinancialYear;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class PaymentReceiptController extends Controller
{
    use CreatesOnce, FiltersByFinancialYear;

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', PaymentReceipt::class);

        $query = PaymentReceipt::with('party')
            ->when($request->type, fn ($q, $t) => $q->where('type', $t))
            ->when($request->search, fn ($q, $s) => $q->where('receipt_number', 'like', "%{$s}%"))
            ->when($request->date_from, fn ($q, $d) => $q->whereDate('receipt_date', '>=', $d))
            ->when($request->date_to, fn ($q, $d) => $q->whereDate('receipt_date', '<=', $d))
            ->latest('receipt_date');

        $this->applyFYFilter($query, $request, 'receipt_date');

        $receipts = $query->paginate($request->per_page ?? 25);

        return response()->json($receipts);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorize('create', PaymentReceipt::class);

        $validated = $request->validate([
            'id' => 'nullable|uuid',
            'party_id' => 'required|uuid|exists:parties,id',
            'type' => 'required|in:payment,receipt',
            'receipt_number' => ['required', 'string', Rule::unique('payment_receipts', 'receipt_number')->where('company_id', $request->user()->company_id)->ignore($this->clientId($request))],
            'receipt_date' => 'required|date',
            'amount' => 'required|numeric|min:0.01',
            'payment_mode' => 'required|in:cash,bank,cheque,upi,other',
            'reference_number' => 'nullable|string',
            'bank_name' => 'nullable|string',
            'notes' => 'nullable|string',
            'purchase_invoice_id' => 'nullable|uuid|exists:purchase_invoices,id',
            'sales_invoice_id' => 'nullable|uuid|exists:sales_invoices,id',
        ]);

        $id = $validated['id'] ?? null;

        $isSame = fn (PaymentReceipt $saved) => $saved->party_id === $validated['party_id']
            && $saved->type === $validated['type']
            && $saved->receipt_number === $validated['receipt_number']
            && abs((float) $saved->amount - (float) $validated['amount']) < 0.005;

        // One transaction, so a receipt is never saved without its journal entry
        [$receipt, $status] = $this->createOnce(PaymentReceipt::class, $id, $isSame, fn () => DB::transaction(function () use ($validated, $request, $id) {
            $receipt = new PaymentReceipt([
                ...$validated,
                'created_by' => $request->user()->id,
            ]);
            $receipt->id = $id;
            $receipt->save();

            // Auto-post journal entry
            $party = Party::find($validated['party_id']);
            $post = $validated['type'] === 'payment' ? 'postPayment' : 'postReceipt';
            $voucher = $party ? app(AccountingService::class)->{$post}(
                $request->user()->company_id,
                $party,
                (float) $validated['amount'],
                $validated['payment_mode'],
                $validated['receipt_date'],
                "{$validated['type']} #{$receipt->receipt_number} — {$party->name}",
                $request->user()->id,
                PaymentReceipt::class,
                $receipt->id,
            ) : null;

            if (! $voucher) {
                throw ValidationException::withMessages([
                    'party_id' => __('Cannot save: no journal entry could be made. Check that the party and Cash/Bank ledgers and a financial year exist.'),
                ]);
            }

            $this->updateInvoiceBalance($receipt);

            return $receipt;
        }));

        return response()->json(['data' => $receipt], $status);
    }

    public function show(PaymentReceipt $paymentReceipt): JsonResponse
    {
        $this->authorize('view', $paymentReceipt);

        return response()->json(['data' => $paymentReceipt->load('party')]);
    }

    /**
     * Return the auto-posted journal voucher (with Dr/Cr lines) for a payment/receipt.
     */
    public function journal(PaymentReceipt $paymentReceipt): JsonResponse
    {
        $this->authorize('view', $paymentReceipt);

        $voucher = Voucher::with('lines.ledger')
            ->where('reference_type', PaymentReceipt::class)
            ->where('reference_id', $paymentReceipt->id)
            ->first();

        return response()->json(['data' => $voucher]);
    }

    public function destroy(PaymentReceipt $paymentReceipt): JsonResponse
    {
        $this->authorize('delete', $paymentReceipt);

        DB::transaction(function () use ($paymentReceipt) {
            $paymentReceipt->delete();
            app(AccountingService::class)->removeVouchers(PaymentReceipt::class, $paymentReceipt->id);
            $this->updateInvoiceBalance($paymentReceipt);
        });

        return response()->json(['message' => __('Payment/receipt deleted')]);
    }

    /**
     * Set the linked invoice's paid and due amounts from the payments/receipts that exist now.
     */
    private function updateInvoiceBalance(PaymentReceipt $receipt): void
    {
        [$model, $column] = $receipt->type === 'payment'
            ? [PurchaseInvoice::class, 'purchase_invoice_id']
            : [SalesInvoice::class, 'sales_invoice_id'];

        $invoice = $receipt->{$column} ? $model::lockForUpdate()->find($receipt->{$column}) : null;

        if (! $invoice) {
            return;
        }

        $received = (float) PaymentReceipt::where($column, $invoice->id)->where('type', $receipt->type)->sum('amount');
        $paid = min($received, (float) $invoice->grand_total);

        $invoice->update([
            'amount_paid' => $paid,
            'balance_due' => (float) $invoice->grand_total - $paid,
        ]);
    }
}
