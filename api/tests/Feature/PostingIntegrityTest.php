<?php

namespace Tests\Feature;

use App\Models\AccountingGroup;
use App\Models\FinancialYear;
use App\Models\Ledger;
use App\Models\Party;
use App\Models\PurchaseInvoice;
use App\Models\SalesInvoice;
use App\Models\StockLedger;
use App\Models\Voucher;
use App\Services\AccountingService;

/**
 * Stock and accounts must match the documents after cancels, edits and deletes.
 */
class PostingIntegrityTest extends OfflineTestCase
{
    private function sale(array $line = [], array $extra = []): string
    {
        return $this->postJson('/api/v1/sales-invoices', [
            'party_id' => $this->customer->id, 'invoice_date' => now()->toISOString(), 'lines' => [$this->line($line)], ...$extra,
        ])->assertCreated()->json('data.id');
    }

    private function hold(array $line = []): string
    {
        return $this->postJson('/api/v1/pos/hold', [
            'party_id' => $this->customer->id, 'godown_id' => $this->godown->id,
            'invoice_date' => now()->toISOString(), 'lines' => [$this->line($line)],
        ])->assertCreated()->json('data.id');
    }

    private function money(string $type, Party $party, float $amount, array $extra = [])
    {
        return $this->postJson('/api/v1/payment-receipts', [
            'party_id' => $party->id, 'type' => $type, 'receipt_number' => uniqid('R'), 'receipt_date' => now()->toISOString(),
            'amount' => $amount, 'payment_mode' => 'cash', ...$extra,
        ]);
    }

    private function assertPosted(string $id, float $stock, int $vouchers): void
    {
        $this->assertEquals($stock, StockLedger::where('reference_id', $id)->sum('quantity'));
        $this->assertSame($vouchers, Voucher::where('reference_id', $id)->count());
    }

    private function ledger(string $type = 'expense'): string
    {
        return $this->postJson('/api/v1/ledgers', [
            'name' => uniqid('Ledger '), 'group_id' => AccountingGroup::where('type', $type)->value('id'),
        ])->assertCreated()->json('data.id');
    }

    private function journal(string $debit, string $credit, float $amount, string $date): void
    {
        $this->postJson('/api/v1/vouchers', [
            'financial_year_id' => FinancialYear::orderByDesc('start_date')->where('start_date', '<=', $date)->value('id'),
            'voucher_date' => $date, 'voucher_type' => 'journal',
            'lines' => [
                ['ledger_id' => $debit, 'debit' => $amount, 'credit' => 0],
                ['ledger_id' => $credit, 'debit' => 0, 'credit' => $amount],
            ],
        ])->assertCreated();
    }

    public function test_cancelling_one_sales_invoice_returns_stock_and_removes_the_voucher(): void
    {
        $id = $this->sale();
        $this->assertPosted($id, -2, 1);

        $this->patchJson("/api/v1/sales-invoices/{$id}/status", ['status' => 'cancelled'])
            ->assertOk()->assertJsonPath('data.status', 'cancelled');

        $this->assertPosted($id, 0, 0);
    }

    public function test_editing_a_held_bill_posts_nothing_until_it_is_confirmed(): void
    {
        $id = $this->hold();

        $this->putJson("/api/v1/sales-invoices/{$id}", [
            'party_id' => $this->customer->id, 'invoice_date' => now()->toISOString(), 'lines' => [$this->line(['quantity' => 3])],
        ])->assertOk()->assertJsonPath('data.status', 'draft')->assertJsonPath('data.grand_total', '354.00');
        $this->assertPosted($id, 0, 0);

        $this->patchJson("/api/v1/sales-invoices/{$id}/status", ['status' => 'confirmed'])->assertOk();
        $this->assertPosted($id, -3, 1);
    }

    public function test_drafts_edited_before_this_fix_are_cleaned_up(): void
    {
        foreach (['confirm', 'cancel', 'delete'] as $action) {
            $id = $this->hold();
            // What an edit used to leave behind on a draft
            StockLedger::create(['company_id' => $this->company->id, 'item_id' => $this->item->id, 'godown_id' => $this->godown->id,
                'type' => 'sale', 'date' => now(), 'reference_type' => SalesInvoice::class, 'reference_id' => $id, 'quantity' => -2, 'rate' => 100, 'value' => 200]);
            app(AccountingService::class)->postSalesInvoice(SalesInvoice::find($id), $this->user->id);
            $this->assertPosted($id, -2, 1);

            $action === 'delete'
                ? $this->deleteJson("/api/v1/sales-invoices/{$id}")->assertOk()
                : $this->patchJson("/api/v1/sales-invoices/{$id}/status", ['status' => $action === 'confirm' ? 'confirmed' : 'cancelled'])->assertOk();

            $action === 'confirm' ? $this->assertPosted($id, -2, 1) : $this->assertPosted($id, 0, 0);
        }
    }

    public function test_two_bills_can_be_held_in_the_same_second(): void
    {
        $this->freezeSecond();

        $this->assertNotSame($this->hold(), $this->hold());
    }

    public function test_stock_value_uses_the_price_of_the_unit_sold(): void
    {
        $box = ['quantity' => 1, 'conversion_factor' => 10, 'rate' => 50, 'discount_percent' => 10];
        $expect = fn (string $id, array $rows) => $this->assertEquals($rows, StockLedger::where('reference_id', $id)->orderBy('type')->get()
            ->map(fn ($r) => [$r->type, (float) $r->quantity, (float) $r->rate, (float) $r->value])->all());

        // POS: one box of 10 at 50 a box
        $bill = $this->postJson('/api/v1/pos/checkout', [
            'godown_id' => $this->godown->id, 'invoice_date' => now()->toISOString(), 'lines' => [$this->line($box)],
            'payments' => [['mode' => 'cash', 'amount' => 53.1]],
        ])->assertCreated()->json('data.id');
        $this->patchJson("/api/v1/sales-invoices/{$bill}/status", ['status' => 'cancelled'])->assertOk();
        $expect($bill, [['sale', -10.0, 5.0, 50.0], ['sale_reversal', 10.0, 5.0, 50.0]]);

        // The same box held first and confirmed later
        $held = $this->hold($box);
        $this->patchJson("/api/v1/sales-invoices/{$held}/status", ['status' => 'confirmed'])->assertOk();
        $expect($held, [['sale', -10.0, 5.0, 50.0]]);

        // Invoice form: the rate is already per piece
        $invoice = $this->sale($box);
        $this->postJson('/api/v1/sales-invoices/bulk-cancel', ['ids' => [$invoice]])->assertOk();
        $expect($invoice, [['sale', -10.0, 50.0, 500.0], ['sale_reversal', 10.0, 50.0, 500.0]]);
    }

    public function test_deleting_a_receipt_undoes_its_voucher_and_the_paid_amount(): void
    {
        $id = $this->sale(); // 236.00
        $first = $this->money('receipt', $this->customer, 100, ['sales_invoice_id' => $id])->assertCreated()->json('data.id');
        $second = $this->money('receipt', $this->customer, 200, ['sales_invoice_id' => $id])->assertCreated()->json('data.id');
        $paid = fn () => array_map(floatval(...), SalesInvoice::find($id)->only('amount_paid', 'balance_due'));
        $this->assertEquals(['amount_paid' => 236, 'balance_due' => 0], $paid());

        $this->deleteJson("/api/v1/payment-receipts/{$second}")->assertOk();
        $this->assertEquals(['amount_paid' => 100, 'balance_due' => 136], $paid());
        $this->assertSame(0, Voucher::where('reference_id', $second)->count());
        $this->assertSame(1, Voucher::where('reference_id', $first)->count());
        $this->assertEquals(136, $this->getJson("/api/v1/parties/{$this->customer->id}/balance")->json('data.balance'));
    }

    public function test_deleting_a_vendor_payment_reopens_the_purchase_invoice(): void
    {
        $id = $this->postJson('/api/v1/purchase-invoices', [
            'party_id' => $this->vendor->id, 'invoice_date' => now()->toISOString(), 'lines' => [$this->line()],
        ])->assertCreated()->json('data.id');
        $payment = $this->money('payment', $this->vendor, 236, ['purchase_invoice_id' => $id])->assertCreated()->json('data.id');
        $this->assertEquals(0, PurchaseInvoice::find($id)->balance_due);

        $this->deleteJson("/api/v1/payment-receipts/{$payment}")->assertOk();

        $this->assertEquals(236, PurchaseInvoice::find($id)->balance_due);
        $this->assertSame(0, Voucher::where('reference_id', $payment)->count());
    }

    public function test_paying_a_customer_and_receiving_from_a_vendor_are_posted(): void
    {
        foreach ([['payment', $this->customer, 'debtor_ledger_id', 'debit'], ['receipt', $this->vendor, 'creditor_ledger_id', 'credit']] as [$type, $party, $ledger, $side]) {
            $id = $this->money($type, $party, 50)->assertCreated()->json('data.id');
            $lines = Voucher::where('reference_id', $id)->firstOrFail()->lines;

            $this->assertEquals(50, $lines->firstWhere('ledger_id', $party->fresh()->{$ledger})->{$side});
            $this->assertEquals($lines->sum('debit'), $lines->sum('credit'));
        }

        // A sale to a vendor is posted too, so its receipt has something to settle
        $sale = $this->sale([], ['party_id' => $this->vendor->id]);
        $this->assertSame(1, Voucher::where('reference_id', $sale)->count());
    }

    public function test_a_receipt_that_cannot_be_posted_is_not_saved(): void
    {
        Party::whereKey($this->customer->id)->update(['debtor_ledger_id' => null]);

        $this->money('receipt', $this->customer, 50)->assertUnprocessable()->assertJsonValidationErrors('party_id');
        $this->assertDatabaseCount('payment_receipts', 0);
    }

    public function test_a_ledger_in_use_cannot_be_deleted(): void
    {
        [$used, $unused, $cash] = [$this->ledger(), $this->ledger(), Ledger::findBySystemKey($this->company->id, 'cash')->id];
        $this->journal($used, $cash, 200, now()->toISOString());

        $this->deleteJson("/api/v1/ledgers/{$used}")->assertUnprocessable();
        $this->deleteJson("/api/v1/ledgers/{$this->customer->fresh()->debtor_ledger_id}")->assertUnprocessable();
        $this->deleteJson("/api/v1/ledgers/{$unused}")->assertOk();
    }

    public function test_statements_open_with_everything_before_the_first_day(): void
    {
        $fy = FinancialYear::where('is_current', true)->firstOrFail();
        $year = $fy->start_date->year;
        FinancialYear::create(['company_id' => $this->company->id, 'label' => ($year + 1).'-'.substr((string) ($year + 2), -2),
            'start_date' => ($year + 1).'-04-01', 'end_date' => ($year + 2).'-03-31']);
        [$rent, $cash] = [$this->ledger(), Ledger::findBySystemKey($this->company->id, 'cash')];
        $cash->update(['opening_balance' => 1000, 'opening_type' => 'dr']);

        $this->journal($rent, $cash->id, 100, "{$year}-05-10");
        $this->journal($rent, $cash->id, 30, "{$year}-07-10");
        $this->journal($rent, $cash->id, 7, ($year + 1).'-05-10');

        $opening = function (string $ledger, string $from, string $to, string $path = 'ledger-transactions') use ($fy) {
            $data = $this->getJson("/api/v1/reports/{$path}?ledger_id={$ledger}&financial_year_id={$fy->id}&date_from={$from}&date_to={$to}")->assertOk()->json();

            return [round($data['ledger']['opening_debit'] - $data['ledger']['opening_credit'], 2), (float) $data['closing_balance']];
        };

        // Within the year
        $this->assertEquals([900, 870], $opening($cash->id, "{$year}-06-30T18:30:00.000Z", "{$year}-07-31T18:29:59.999Z"));
        $this->assertEquals([900, 870], $opening($cash->id, "{$year}-06-30T18:30:00.000Z", "{$year}-07-31T18:29:59.999Z", 'cash-book'));
        $this->assertEquals([100, 130], $opening($rent, "{$year}-06-30T18:30:00.000Z", "{$year}-07-31T18:29:59.999Z"));

        // The next year: cash carries on, an expense starts again
        $next = $year + 1;
        $this->assertEquals([870, 863], $opening($cash->id, "{$next}-04-30T18:30:00.000Z", "{$next}-05-31T18:29:59.999Z"));
        $this->assertEquals([0, 7], $opening($rent, "{$next}-04-30T18:30:00.000Z", "{$next}-05-31T18:29:59.999Z"));

        // The whole first year is unchanged
        $whole = $this->getJson("/api/v1/reports/ledger-transactions?ledger_id={$cash->id}&financial_year_id={$fy->id}")->json();
        $this->assertEquals([1000, 870], [$whole['ledger']['opening_debit'], $whole['closing_balance']]);

        // A saved closing balance is used instead of adding last year's entries again
        $this->artisan('accounting:snapshot-closing-balances', ['financial_year_id' => $fy->id])->assertOk();
        $this->assertEquals([870, 863], $opening($cash->id, "{$next}-04-30T18:30:00.000Z", "{$next}-05-31T18:29:59.999Z"));
    }

    public function test_sorting_by_a_related_name_keeps_each_records_own_id(): void
    {
        $fy = 'financial_year_id='.FinancialYear::where('is_current', true)->value('id');
        $lines = ['lines' => [$this->line()]];
        $ids = [
            'sales-invoices?sort_by=customer' => $this->sale(),
            'purchase-invoices?sort_by=vendor' => $this->postJson('/api/v1/purchase-invoices', ['party_id' => $this->vendor->id, 'invoice_date' => now()->toISOString(), ...$lines])->json('data.id'),
            'sales-orders?sort_by=customer' => $this->postJson('/api/v1/sales-orders', ['party_id' => $this->customer->id, 'so_date' => now()->toISOString(), ...$lines])->json('data.id'),
            'purchase-orders?sort_by=vendor_name' => $this->postJson('/api/v1/purchase-orders', ['party_id' => $this->vendor->id, 'po_date' => now()->toISOString(), ...$lines])->json('data.id'),
        ];

        foreach ($ids as $path => $id) {
            $this->assertSame([$id], array_column($this->getJson("/api/v1/{$path}&{$fy}")->assertOk()->json('data'), 'id'), $path);
        }

        $ledgers = array_column($this->getJson('/api/v1/ledgers?sort_by=group&search=a&per_page=100')->assertOk()->json('data'), 'id');
        $this->assertSame(count($ledgers), Ledger::whereIn('id', $ledgers)->count());
        $stock = array_column($this->getJson('/api/v1/stock-ledger?sort_by=item_name')->assertOk()->json('data'), 'id');
        $this->assertSame(2, StockLedger::whereIn('id', $stock)->count());
        $group = $this->postJson('/api/v1/item-groups', ['name' => 'Snacks'])->json('data.id');
        $this->item->update(['item_group_id' => $group]);
        $this->assertSame([$this->item->id], array_column($this->getJson('/api/v1/items?sort_by=group_name&is_active=1&search='.urlencode(substr($this->item->name, 0, 3)))->assertOk()->json('data'), 'id'));

        $this->assertSame([], $this->getJson("/api/v1/sales-invoices?party_id={$this->vendor->id}")->json('data'));
        $this->assertCount(1, $this->getJson("/api/v1/sales-invoices?party_id={$this->customer->id}&sort_by=customer")->json('data'));
    }
}
