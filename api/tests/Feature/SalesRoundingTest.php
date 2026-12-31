<?php

namespace Tests\Feature;

use App\Models\Ledger;
use App\Models\SalesInvoice;
use App\Models\Voucher;
use Illuminate\Testing\TestResponse;

/**
 * CGST and SGST are rounded one by one, and invoices are rounded to whole rupees.
 * The voucher must balance all the same, with the difference in Round Off and the tax as it was.
 */
class SalesRoundingTest extends OfflineTestCase
{
    /** 71.88 + 28 % is 92.0064, saved as 71.88 + 10.06 + 10.06 = 92.00 */
    private const DOWN = ['quantity' => 1, 'rate' => 71.88, 'gst_rate' => 28];

    /** 81.95 + 18 % is 96.701, saved as 81.95 + 7.38 + 7.38 = 96.71 */
    private const UP = ['quantity' => 1, 'rate' => 81.95, 'gst_rate' => 18];

    private function checkout(array $lines, float $roundOff, array $extra = []): TestResponse
    {
        return $this->postJson('/api/v1/pos/checkout', [
            'party_id' => $this->customer->id, 'godown_id' => $this->godown->id, 'invoice_date' => now()->toISOString(),
            'lines' => array_map($this->line(...), $lines), 'round_off' => $roundOff, ...$extra,
        ])->assertCreated();
    }

    private function invoice(array $line, array $extra = []): string
    {
        return $this->postJson('/api/v1/sales-invoices', [
            'party_id' => $this->customer->id, 'invoice_date' => now()->toISOString(), 'lines' => [$this->line($line)], ...$extra,
        ])->assertCreated()->json('data.id');
    }

    /**
     * @param  float  $total  what the customer owes
     * @param  float  $roundOff  credit less debit of the Round Off ledger
     */
    private function assertBalanced(string $id, float $total, float $roundOff): void
    {
        $invoice = SalesInvoice::findOrFail($id);
        $lines = Voucher::where('reference_type', SalesInvoice::class)->where('reference_id', $id)->sole()->lines;
        $net = fn (string $key) => round($lines->where('ledger_id', Ledger::findBySystemKey($this->company->id, $key)?->id)->sum(fn ($l) => $l->credit - $l->debit), 2);

        $this->assertEquals(round($lines->sum('debit'), 2), round($lines->sum('credit'), 2));
        $this->assertEquals($total, $invoice->grand_total);
        $this->assertEquals($total, $lines->firstWhere('ledger_id', $this->customer->fresh()->debtor_ledger_id)->debit);
        $this->assertEquals($invoice->taxable_amount, $net('sales_account'));
        $this->assertEquals($invoice->cgst_total, $net('output_cgst'));
        $this->assertEquals($invoice->sgst_total, $net('output_sgst'));
        $this->assertEquals($invoice->igst_total, $net('output_igst'));
        $this->assertEquals($roundOff, $net('round_off'));
    }

    public function test_pos_bills_balance(): void
    {
        $cash = fn (float $amount) => ['payments' => [['mode' => 'cash', 'amount' => $amount]]];

        // The bill's own round off of -0.01 is used up by the tax: nothing is left to post
        $this->assertBalanced($this->checkout([self::DOWN], -0.01, $cash(92))->json('data.id'), 92, 0);
        $this->assertBalanced($this->checkout([self::UP], 0.3, $cash(97))->json('data.id'), 97, 0.29);
        $this->assertBalanced($this->checkout([self::UP], 0.3, ['post_payment' => true])->json('data.id'), 97, 0.29);
        // The differences of several lines add up
        $this->assertBalanced($this->checkout([self::UP, self::UP, self::UP], -0.1, $cash(290))->json('data.id'), 290, -0.13);
        // Without tax between, the round off is posted as it was
        $this->assertBalanced($this->checkout([['quantity' => 1, 'rate' => 10.4, 'gst_rate' => 0]], -0.4, $cash(10))->json('data.id'), 10, -0.4);
    }

    public function test_an_invoice_balances(): void
    {
        $this->assertBalanced($this->invoice(self::DOWN), 92, 0);
        $this->assertBalanced($this->invoice(self::UP), 97, 0.29);
    }

    public function test_a_held_bill_balances_when_it_is_edited_and_confirmed(): void
    {
        $bill = ['party_id' => $this->customer->id, 'godown_id' => $this->godown->id, 'invoice_date' => now()->toISOString()];
        $id = $this->postJson('/api/v1/pos/hold', [...$bill, 'lines' => [$this->line()]])->assertCreated()->json('data.id');
        $this->putJson("/api/v1/sales-invoices/{$id}", [...$bill, 'lines' => [$this->line(self::DOWN)]])->assertOk();
        $this->patchJson("/api/v1/sales-invoices/{$id}/status", ['status' => 'confirmed'])->assertOk();

        $this->assertBalanced($id, 92, 0);
    }

    public function test_bills_that_already_balance_get_no_round_off(): void
    {
        $this->assertBalanced($this->invoice([]), 236, 0);
        $id = $this->invoice(self::DOWN);
        $this->assertBalanced($id, 92, 0);
        $this->assertSame(4, Voucher::where('reference_id', $id)->sole()->lines()->count());
    }

    public function test_an_inter_state_invoice_balances(): void
    {
        // 71.88 + 20.13 IGST is 92.01
        $this->assertBalanced($this->invoice(self::DOWN, ['is_inter_state' => true]), 92, -0.01);
    }

    public function test_an_invoice_made_from_a_sales_order_balances(): void
    {
        $this->customer->update(['state_code' => $this->company->state_code]); // CGST and SGST
        $order = $this->postJson('/api/v1/sales-orders', [
            'party_id' => $this->customer->id, 'so_date' => now()->toISOString(), 'lines' => [$this->line(self::DOWN)],
        ])->assertCreated()->json('data.id');
        $this->patchJson("/api/v1/sales-orders/{$order}/status", ['status' => 'confirmed'])->assertOk();

        $this->assertBalanced(SalesInvoice::where('sales_order_id', $order)->sole()->id, 92, 0);
    }
}
