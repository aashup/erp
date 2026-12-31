<?php

namespace Tests\Feature;

use App\Models\Godown;
use App\Models\Ledger;
use App\Models\PurchaseInvoice;
use App\Models\SalesInvoice;
use App\Models\ThermalTemplate;
use App\Models\User;
use App\Models\Voucher;
use PHPUnit\Framework\Attributes\DataProvider;

/** Rounding: vouchers balance to the paisa, and a printed bill shows what the accounts say. */
class InvoiceAmountsTest extends OfflineTestCase
{
    /** 785.08 + 47.10 + 47.10 is 879.28, though 785.08 with 12% is 879.29. */
    private const ODD = ['quantity' => 1, 'rate' => 785.08, 'gst_rate' => 12];

    private function sale(array $line = self::ODD, array $extra = []): array
    {
        return $this->postJson('/api/v1/sales-invoices', [
            'party_id' => $this->customer->id, 'invoice_date' => now()->toISOString(), 'lines' => [$this->line($line)], ...$extra,
        ])->assertCreated()->json('data');
    }

    private function bill(float $roundOff, float $paid, array $line = self::ODD): array
    {
        return $this->postJson('/api/v1/pos/checkout', [
            'godown_id' => $this->godown->id, 'invoice_date' => now()->toISOString(), 'lines' => [$this->line($line)],
            'round_off' => $roundOff, 'payments' => [['mode' => 'cash', 'amount' => $paid]],
        ])->assertCreated()->json('data');
    }

    private function assertBalanced(string $id): Voucher
    {
        $voucher = Voucher::with('lines')->where('reference_id', $id)->sole();
        $this->assertEqualsWithDelta($voucher->lines->sum('debit'), $voucher->lines->sum('credit'), 0.001);

        return $voucher;
    }

    private function roundOffIn(Voucher $voucher): float
    {
        $lines = $voucher->lines->where('ledger_id', Ledger::findBySystemKey($this->company->id, 'round_off')->id);

        return round($lines->sum('credit') - $lines->sum('debit'), 2);
    }

    public function test_a_sales_invoice_is_rounded_to_rupees_and_its_voucher_balances(): void
    {
        $down = $this->sale();
        $this->assertSame(['879.00', '-0.28', '879.00'], [$down['grand_total'], $down['round_off'], $down['balance_due']]);
        $this->assertSame(-0.28, $this->roundOffIn($this->assertBalanced($down['id'])));

        $up = $this->sale(['quantity' => 1, 'rate' => 100.65, 'gst_rate' => 0]);
        $this->assertSame(['101.00', '0.35'], [$up['grand_total'], $up['round_off']]);
        $this->assertSame(0.35, $this->roundOffIn($this->assertBalanced($up['id'])));

        // Exactly 60 paise goes down, as on the POS screen
        $this->assertSame('100.00', $this->sale(['quantity' => 1, 'rate' => 100.60, 'gst_rate' => 0])['grand_total']);
    }

    public function test_an_inter_state_invoice_and_an_order_turned_into_one_balance_too(): void
    {
        $this->assertBalanced($this->sale(self::ODD, ['is_inter_state' => true])['id']);

        $order = $this->postJson('/api/v1/sales-orders', [
            'party_id' => $this->customer->id, 'so_date' => now()->toISOString(), 'lines' => [$this->line(self::ODD)],
        ])->assertCreated()->assertJsonPath('data.grand_total', '879.28')->json('data.id');
        $this->patchJson("/api/v1/sales-orders/$order/status", ['status' => 'confirmed'])->assertSuccessful();

        $invoice = SalesInvoice::where('sales_order_id', $order)->sole();
        $this->assertSame('879.00', $invoice->grand_total);
        $this->assertBalanced($invoice->id);
    }

    public function test_a_purchase_balances_and_keeps_its_paise(): void
    {
        $id = $this->postJson('/api/v1/purchase-invoices', [
            'party_id' => $this->vendor->id, 'invoice_number' => 'V-1', 'invoice_date' => now()->toISOString(), 'lines' => [$this->line(self::ODD)],
        ])->assertCreated()->json('data.id');

        $this->assertSame('879.28', PurchaseInvoice::find($id)->grand_total);
        $this->assertBalanced($id);
    }

    public function test_a_pos_bill_stays_at_what_was_paid_when_the_phone_was_a_paisa_out(): void
    {
        // An app from before this fix worked out 879.29 and sent -0.29
        $bill = $this->bill(-0.29, 879);
        $this->assertSame(['879.00', '-0.28', '0.00'], [$bill['grand_total'], $bill['round_off'], $bill['balance_due']]);
        $this->assertBalanced($bill['id']);
    }

    public function test_a_draft_saved_before_the_fix_balances_when_confirmed(): void
    {
        $hold = $this->postJson('/api/v1/pos/hold', [
            'party_id' => $this->customer->id, 'godown_id' => $this->godown->id, 'invoice_date' => now()->toISOString(), 'lines' => [$this->line(self::ODD)],
        ])->assertCreated()->json('data.id');
        SalesInvoice::find($hold)->update(['grand_total' => 879.29, 'balance_due' => 879.29]);

        $this->patchJson("/api/v1/sales-invoices/$hold/status", ['status' => 'confirmed'])->assertOk();
        $this->assertSame(0.01, $this->roundOffIn($this->assertBalanced($hold)));
    }

    public static function templates(): array
    {
        return ['thermal' => ['thermal'], 'pharma' => ['pharma-distributor'], 'aidway' => ['aidway-biotech'], 'own thermal' => ['thermal-custom']];
    }

    #[DataProvider('templates')]
    public function test_a_printed_bill_shows_the_saved_round_off(string $template): void
    {
        ThermalTemplate::create([
            'company_id' => $this->company->id, 'created_by' => $this->user->id, 'name' => 'Mine', 'paper_size' => '2inch', 'is_default' => true,
            'html_content' => '{{#if round_off}}{{round_off}}{{/if}} {{grand_total}}',
        ]);
        $print = fn (string $id) => $this->get("/api/v1/sales-invoices/$id/html?template=$template&paper_size=2inch")->assertOk();

        $print($this->bill(-0.28, 879)['id'])->assertSee('-0.28')->assertSee('879.00');

        // Invoices from before this fix are owed to the paisa, so they print that
        $old = $this->sale()['id'];
        SalesInvoice::find($old)->update(['grand_total' => 879.28, 'round_off' => 0, 'balance_due' => 879.28]);
        $print($old)->assertSee('879.28')->assertDontSee('-0.28')->assertDontSee('879.00');
    }

    public function test_the_dashboard_counts_confirmed_invoices_only(): void
    {
        $this->sale();
        $this->postJson('/api/v1/pos/hold', [
            'godown_id' => $this->godown->id, 'invoice_date' => now()->toISOString(), 'lines' => [$this->line()],
        ])->assertCreated();
        $range = http_build_query(['date_from' => now()->subDay()->toISOString(), 'date_to' => now()->addDay()->toISOString()]);

        $this->getJson("/api/v1/dashboard/stats?$range")->assertOk()->assertJsonPath('data.total_sales', 879);
        $this->getJson("/api/v1/dashboard/collection?$range")->assertOk()->assertJsonPath('data.need_to_collect', 879);
        $chart = $this->getJson('/api/v1/dashboard/chart')->assertOk()->json('data.sales');
        $this->assertEquals(879, array_sum($chart));
    }

    public function test_a_new_company_can_bill_at_once(): void
    {
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/register', [
            'company_name' => 'New Shop', 'name' => 'Owner', 'email' => 'owner@example.test', 'phone' => '9800000000', 'state' => 'Karnataka', 'state_code' => '29',
            'password' => 'Secret@12345', 'password_confirmation' => 'Secret@12345',
        ])->assertCreated();

        $companyId = User::where('email', 'owner@example.test')->sole()->company_id;
        $godown = Godown::withoutGlobalScopes()->where('company_id', $companyId)->sole();
        $this->assertTrue($godown->is_default && $godown->is_active);
    }
}
