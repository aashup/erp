<?php

namespace Tests\Feature;

use App\Models\FinancialYear;
use App\Models\Godown;
use App\Models\Item;
use App\Models\Ledger;
use App\Models\Party;
use App\Models\User;
use App\Models\Voucher;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;

class NumberingPerCompanyTest extends OfflineTestCase
{
    public static function documents(): array
    {
        return [
            'sales invoice' => ['sales-invoices', 'invoice_number'],
            'purchase invoice' => ['purchase-invoices', 'invoice_number'],
            'sales order' => ['sales-orders', 'so_number'],
            'purchase order' => ['purchase-orders', 'po_number'],
            'voucher' => ['vouchers', 'voucher_number'],
            'receipt' => ['payment-receipts', 'receipt_number'],
        ];
    }

    private function signIn(User $user): void
    {
        $this->app['auth']->forgetGuards();
        Sanctum::actingAs($user);
    }

    /** A valid request for the signed-in user's company, without a number. */
    private function payload(string $url, User $user): array
    {
        $company = ['company_id' => $user->company_id];
        $now = now()->toISOString();
        $party = fn (string $type) => Party::factory()->create($company + ['type' => $type])->id;
        $lines = fn () => [$this->line([
            'item_id' => Item::factory()->create($company)->id,
            'godown_id' => Godown::factory()->create($company + ['branch_id' => null])->id,
        ])];

        return match ($url) {
            'sales-invoices' => ['party_id' => $party('customer'), 'invoice_date' => $now, 'lines' => $lines()],
            'purchase-invoices' => ['party_id' => $party('vendor'), 'invoice_date' => $now, 'lines' => $lines()],
            'sales-orders' => ['party_id' => $party('customer'), 'so_date' => $now, 'lines' => $lines()],
            'purchase-orders' => ['party_id' => $party('vendor'), 'po_date' => $now, 'lines' => $lines()],
            'payment-receipts' => [
                'party_id' => $party('customer'), 'type' => 'receipt', 'receipt_date' => $now,
                'amount' => 100, 'payment_mode' => 'cash',
            ],
            'vouchers' => [
                'financial_year_id' => FinancialYear::where($company)->value('id'),
                'voucher_date' => $now,
                'voucher_type' => 'journal',
                'lines' => [
                    ['ledger_id' => Ledger::findBySystemKey($user->company_id, 'cash')->id, 'debit' => 100, 'credit' => 0],
                    ['ledger_id' => Ledger::findBySystemKey($user->company_id, 'sales_account')->id, 'debit' => 0, 'credit' => 100],
                ],
            ],
        };
    }

    #[DataProvider('documents')]
    public function test_companies_can_use_the_same_number_but_not_twice(string $url, string $field): void
    {
        foreach ([$this->user, $this->otherUser] as $user) {
            $this->signIn($user);

            $this->postJson("/api/v1/{$url}", [$field => 'DOC-1'] + $this->payload($url, $user))->assertCreated();
            $this->postJson("/api/v1/{$url}", [$field => 'DOC-1'] + $this->payload($url, $user))
                ->assertUnprocessable()->assertJsonValidationErrors($field);
        }
    }

    #[DataProvider('documents')]
    public function test_generated_numbers_start_from_the_same_value_in_each_company(string $url, string $field): void
    {
        if ($url === 'payment-receipts') {
            $this->markTestSkipped('Receipt numbers are always sent by the client.');
        }

        $numbers = [];
        foreach ([$this->user, $this->otherUser] as $user) {
            $this->signIn($user);
            $numbers[] = $this->postJson("/api/v1/{$url}", $this->payload($url, $user))->assertCreated()->json("data.{$field}");
        }

        $this->assertNotEmpty($numbers[0]);
        $this->assertSame($numbers[0], $numbers[1]);
    }

    public function test_pos_bills_post_in_both_companies(): void
    {
        foreach ([$this->user, $this->otherUser] as $user) {
            $this->signIn($user);
            $lines = $this->payload('sales-invoices', $user)['lines'];

            $this->postJson('/api/v1/pos/checkout', [
                'godown_id' => $lines[0]['godown_id'], 'invoice_date' => now()->toISOString(), 'lines' => $lines,
                'payments' => [['mode' => 'cash', 'amount' => 236]],
            ])->assertCreated();
        }

        $perCompany = Voucher::withoutGlobalScopes()->get()->groupBy('company_id')
            ->map(fn ($v) => $v->pluck('voucher_number')->sort()->values()->all())->values();

        $this->assertCount(2, $perCompany);
        $this->assertSame($perCompany[0], $perCompany[1]);
        $this->assertCount(2, $perCompany[0]); // sale and receipt
    }
}
