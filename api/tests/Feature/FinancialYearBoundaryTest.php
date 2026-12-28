<?php

namespace Tests\Feature;

use App\Models\FinancialYear;
use App\Models\Voucher;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * The year changes at midnight in India, which is 18:30 UTC on 31 March.
 */
class FinancialYearBoundaryTest extends OfflineTestCase
{
    private FinancialYear $thisYear;

    private FinancialYear $nextYear;

    private int $april; // calendar year in which the next financial year starts

    protected function setUp(): void
    {
        parent::setUp();

        $this->thisYear = FinancialYear::where('is_current', true)->firstOrFail();
        $this->april = $this->thisYear->end_date->year;
        $this->nextYear = FinancialYear::findOrFail($this->postJson('/api/v1/financial-years', [
            'label' => $this->april.'-'.substr((string) ($this->april + 1), -2),
            'start_date' => "{$this->april}-04-01",
            'end_date' => ($this->april + 1).'-03-31',
        ])->assertCreated()->json('data.id'));
    }

    public static function moments(): array
    {
        return [
            'form, 31 March' => ['03-30T18:30:00.000Z', 'this'],
            'bill at 2 pm on 31 March' => ['03-31T08:30:00.000Z', 'this'],
            'last second of 31 March' => ['03-31T18:29:59.000Z', 'this'],
            'form, 1 April' => ['03-31T18:30:00.000Z', 'next'],
            'bill at 2 am on 1 April' => ['03-31T20:30:00.000Z', 'next'],
            'bill at 2 pm on 1 April' => ['04-01T08:30:00.000Z', 'next'],
            'plain date, 31 March' => ['03-31', 'this'],
            'plain date, 1 April' => ['04-01', 'next'],
        ];
    }

    #[DataProvider('moments')]
    public function test_every_document_is_saved_in_the_right_year(string $moment, string $year): void
    {
        $date = "{$this->april}-{$moment}";
        $expected = $year === 'this' ? $this->thisYear->id : $this->nextYear->id;
        $lines = ['lines' => [$this->line()]];

        $saved = [
            $this->bill($date),
            $this->postJson('/api/v1/pos/hold', ['godown_id' => $this->godown->id, 'invoice_date' => $date, ...$lines]),
            $this->postJson('/api/v1/sales-invoices', ['party_id' => $this->customer->id, 'invoice_date' => $date, ...$lines]),
            $this->postJson('/api/v1/purchase-invoices', ['party_id' => $this->vendor->id, 'invoice_date' => $date, ...$lines]),
            $this->postJson('/api/v1/sales-orders', ['party_id' => $this->customer->id, 'so_date' => $date, ...$lines]),
            $this->postJson('/api/v1/purchase-orders', ['party_id' => $this->vendor->id, 'po_date' => $date, ...$lines]),
        ];

        foreach ($saved as $response) {
            $response->assertCreated()->assertJsonPath('data.financial_year_id', $expected);
        }

        $receipt = $this->postJson('/api/v1/payment-receipts', [
            'party_id' => $this->customer->id, 'type' => 'receipt', 'receipt_number' => 'R1',
            'receipt_date' => $date, 'amount' => 10, 'payment_mode' => 'cash',
        ])->assertCreated()->json('data.id');
        $this->assertSame($expected, Voucher::where('reference_id', $receipt)->value('financial_year_id'));
    }

    public function test_reports_and_lists_split_the_years_at_the_same_moment(): void
    {
        $this->bill("{$this->april}-03-31T18:29:59.000Z")->assertCreated(); // 31 March, 118.00 x 2
        $this->bill("{$this->april}-03-31T18:30:00.000Z", 1)->assertCreated(); // 1 April, 118.00

        foreach ([[$this->thisYear, 200, 236], [$this->nextYear, 100, 118]] as [$fy, $sales, $received]) {
            $query = "financial_year_id={$fy->id}";

            $this->assertEquals($sales, $this->getJson("/api/v1/reports/profit-and-loss?{$query}")->assertOk()->json('summary.total_income'));
            $this->assertEquals(2 * $sales * 1.18, $this->getJson("/api/v1/reports/day-book?{$query}")->assertOk()->json('summary.total_debit'));
            $this->assertEquals([$received], array_map(floatval(...), array_column($this->getJson("/api/v1/payment-receipts?{$query}")->json('data'), 'amount')));

            $dashboard = $this->getJson("/api/v1/dashboard/stats?period=this_year&{$query}")->assertOk()->json('data');
            $this->assertEquals($sales * 1.18, $dashboard['total_sales']);
            $this->assertEquals($sales, $dashboard['pnl_income']);
        }
    }

    public function test_a_date_outside_every_year_is_refused(): void
    {
        $this->bill(($this->april + 3).'-06-01')->assertUnprocessable()->assertJsonValidationErrors('invoice_date');
    }

    private function bill(string $date, float $quantity = 2): TestResponse
    {
        return $this->postJson('/api/v1/pos/checkout', [
            'godown_id' => $this->godown->id, 'invoice_date' => $date,
            'lines' => [$this->line(['quantity' => $quantity])],
            'payments' => [['mode' => 'cash', 'amount' => $quantity * 118]],
        ]);
    }
}
