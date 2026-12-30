<?php

namespace Tests\Feature;

use App\Models\FinancialYear;
use App\Models\ThermalTemplate;
use PHPUnit\Framework\Attributes\DataProvider;

/** What a printed bill says: Indian dates, and amounts to the paisa. */
class BillPrintTest extends OfflineTestCase
{
    /** 1.30 am on 1 January 2027 in India, which is still 31 December in UTC. */
    private const NEW_YEAR = '2026-12-31T20:00:00Z';

    protected function setUp(): void
    {
        parent::setUp();
        FinancialYear::where('company_id', $this->company->id)->delete();
        FinancialYear::factory()->create([
            'company_id' => $this->company->id, 'start_date' => '2026-04-01', 'end_date' => '2027-03-31', 'is_current' => true,
        ]);
    }

    private function bill(): string
    {
        return $this->postJson('/api/v1/pos/checkout', [
            'godown_id' => $this->godown->id,
            'invoice_date' => self::NEW_YEAR,
            'lines' => [$this->line(['quantity' => 3, 'rate' => 150])],
            'payments' => [['mode' => 'cash', 'amount' => 531]],
        ])->assertCreated()->json('data.id');
    }

    public static function templates(): array
    {
        return ['thermal' => ['thermal'], 'pharma' => ['pharma-distributor'], 'aidway' => ['aidway-biotech']];
    }

    #[DataProvider('templates')]
    public function test_a_sale_after_midnight_prints_that_day(string $template): void
    {
        $html = str_replace('-', '/', $this->get("/api/v1/sales-invoices/{$this->bill()}/html?template=$template")->assertOk()->getContent());

        $this->assertStringContainsString('01/01/2027', $html);
        $this->assertStringNotContainsString('31/12/2026', $html);
    }

    public function test_the_thermal_bill_shows_paise_and_the_time_of_sale(): void
    {
        $this->get("/api/v1/sales-invoices/{$this->bill()}/html?template=thermal")
            ->assertOk()->assertSee('40.50')->assertSee('450.00')->assertSee('531.00')->assertSee('01/01/2027 01:30');
    }

    public function test_a_custom_thermal_template_does_the_same(): void
    {
        ThermalTemplate::create([
            'company_id' => $this->company->id, 'created_by' => $this->user->id, 'name' => 'Mine', 'paper_size' => '2inch', 'is_default' => true,
            'html_content' => '{{invoice_date_formatted}} {{items_table}} {{gst_summary}}',
        ]);

        $this->get("/api/v1/sales-invoices/{$this->bill()}/html?template=thermal-custom&paper_size=2inch")
            ->assertOk()->assertSee('01/01/2027')->assertSee('40.50')->assertSee('531.00');
    }
}
