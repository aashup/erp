<?php

namespace Tests\Feature;

use App\Models\DocumentCounter;
use App\Models\PaymentReceipt;
use App\Models\PurchaseInvoice;
use App\Models\SalesInvoice;
use App\Models\StockLedger;
use App\Models\Voucher;
use App\Services\AccountingService;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;

class RetrySafeCreateTest extends OfflineTestCase
{
    private function payload(string $kind, ?string $id): array
    {
        $now = now()->toISOString();

        return array_filter(['id' => $id]) + match ($kind) {
            'pos' => [
                'godown_id' => $this->godown->id,
                'invoice_date' => $now,
                'lines' => [$this->line()],
                'payments' => [['mode' => 'cash', 'amount' => 236]],
            ],
            'sales' => ['party_id' => $this->customer->id, 'invoice_date' => $now, 'lines' => [$this->line()]],
            'purchase' => ['party_id' => $this->vendor->id, 'invoice_date' => $now, 'lines' => [$this->line()]],
        };
    }

    public static function invoiceKinds(): array
    {
        return [
            'POS checkout' => ['pos', '/api/v1/pos/checkout', SalesInvoice::class, -2.0, 2],
            'sales invoice' => ['sales', '/api/v1/sales-invoices', SalesInvoice::class, -2.0, 1],
            'purchase invoice' => ['purchase', '/api/v1/purchase-invoices', PurchaseInvoice::class, 2.0, 1],
        ];
    }

    #[DataProvider('invoiceKinds')]
    public function test_retry_returns_the_saved_bill_without_posting_again(string $kind, string $url, string $model, float $stock, int $vouchers): void
    {
        $id = (string) Str::uuid();

        $first = $this->postJson($url, $this->payload($kind, $id))->assertCreated()->assertJsonPath('data.id', $id);
        $retry = $this->postJson($url, $this->payload($kind, $id))->assertOk()->assertJsonPath('data.id', $id);

        $this->assertSame($first->json('data.invoice_number'), $retry->json('data.invoice_number'));
        $this->assertCount(1, $retry->json('data.lines'));
        $this->assertSame(1, $model::count());
        $this->assertSame($vouchers, Voucher::count());
        $this->assertEquals($stock, StockLedger::sum('quantity'));

        // The retry must not use up an invoice number either
        $type = $kind === 'purchase' ? 'purchase_invoice' : 'sales_invoice';
        $this->assertSame(2, DocumentCounter::where('company_id', $this->company->id)
            ->where('document_type', $type)->value('next_number'));
    }

    #[DataProvider('invoiceKinds')]
    public function test_same_id_with_different_lines_is_refused(string $kind, string $url, string $model, float $stock, int $vouchers): void
    {
        $id = (string) Str::uuid();
        $this->postJson($url, $this->payload($kind, $id))->assertCreated();

        $changed = ['lines' => [$this->line(['quantity' => 5])]] + $this->payload($kind, $id);
        $this->postJson($url, $changed)->assertConflict();

        $this->assertSame(1, $model::count());
    }

    #[DataProvider('invoiceKinds')]
    public function test_id_stays_optional(string $kind, string $url, string $model, float $stock, int $vouchers): void
    {
        $this->postJson($url, $this->payload($kind, null))->assertCreated();
        $this->postJson($url, $this->payload($kind, null))->assertCreated();

        $this->assertSame(2, $model::count());
    }

    public function test_same_id_with_a_different_payment_mode_is_refused(): void
    {
        $id = (string) Str::uuid();
        $this->postJson('/api/v1/pos/checkout', $this->payload('pos', $id))->assertCreated();

        $this->postJson('/api/v1/pos/checkout', [
            'payments' => [['mode' => 'upi', 'amount' => 236]],
        ] + $this->payload('pos', $id))->assertConflict();
    }

    public function test_deleted_bill_is_not_created_again(): void
    {
        $id = (string) Str::uuid();
        $this->postJson('/api/v1/sales-invoices', $this->payload('sales', $id))->assertCreated();
        SalesInvoice::find($id)->delete();

        $this->postJson('/api/v1/sales-invoices', $this->payload('sales', $id))->assertConflict();
    }

    public function test_another_companys_bill_is_never_returned(): void
    {
        $id = (string) Str::uuid();
        $this->postJson('/api/v1/sales-invoices', $this->payload('sales', $id))->assertCreated();

        Sanctum::actingAs($this->otherUser);

        $response = $this->postJson('/api/v1/sales-invoices', $this->payload('sales', $id))->assertConflict();
        $this->assertStringNotContainsString('SI', $response->json('message'));
    }

    public function test_queued_bills_replayed_within_one_second_all_save(): void
    {
        $this->freezeTime();

        foreach (range(1, 3) as $_) {
            $this->postJson('/api/v1/pos/checkout', $this->payload('pos', (string) Str::uuid()))->assertCreated();
        }

        $this->assertSame(3, PaymentReceipt::count());
    }

    private function receipt(string $id): array
    {
        return [
            'id' => $id,
            'party_id' => $this->customer->id,
            'type' => 'receipt',
            'receipt_number' => 'R-1',
            'receipt_date' => now()->toISOString(),
            'amount' => 500,
            'payment_mode' => 'cash',
        ];
    }

    public function test_receipt_retry_returns_the_saved_receipt(): void
    {
        $id = (string) Str::uuid();

        $this->postJson('/api/v1/payment-receipts', $this->receipt($id))->assertCreated()->assertJsonPath('data.id', $id);
        $this->postJson('/api/v1/payment-receipts', $this->receipt($id))->assertOk()->assertJsonPath('data.id', $id);
        $this->postJson('/api/v1/payment-receipts', ['amount' => 900] + $this->receipt($id))->assertConflict();

        $this->assertSame(1, PaymentReceipt::count());
        $this->assertSame(1, Voucher::count());
    }

    public function test_receipt_is_not_kept_when_its_journal_entry_fails(): void
    {
        $this->mock(AccountingService::class)->shouldReceive('postReceipt')->andThrow(new \RuntimeException('boom'));

        $this->postJson('/api/v1/payment-receipts', $this->receipt((string) Str::uuid()))->assertServerError();

        $this->assertSame(0, PaymentReceipt::count());
    }
}
