<?php

namespace Tests\Feature;

use App\Models\AccountingGroup;
use App\Models\FinancialYear;
use App\Models\Item;
use App\Models\Ledger;
use App\Models\StockLedger;
use Illuminate\Testing\TestResponse;

/**
 * Balances and earlier profit carry into the next financial year.
 *
 * Year 1: start with 1,00,000 cash and capital, buy goods for 60,000, sell for 70,000, keep stock worth 10,000.
 * Year 2: sell that stock for 30,000.
 */
class YearCarryForwardTest extends OfflineTestCase
{
    private FinancialYear $first;

    private FinancialYear $second;

    private int $y; // calendar year in which the first year starts

    protected function setUp(): void
    {
        parent::setUp();

        $this->first = FinancialYear::where('is_current', true)->firstOrFail();
        $this->y = $this->first->start_date->year;
        $this->second = $this->year(1);

        $this->ledger('cash')->update(['opening_balance' => 100000, 'opening_type' => 'dr']);
        $this->ledger('capital_account')->update(['opening_balance' => 100000, 'opening_type' => 'cr']);
        $this->item->update(['purchase_price' => 100]);

        $this->entry('purchase_account', 'cash', 60000, "{$this->y}-05-10", 600);
        $this->entry('cash', 'sales_account', 70000, "{$this->y}-08-10", -500);
        $this->entry('cash', 'sales_account', 30000, ($this->y + 1).'-06-10', -100);
    }

    private function year(int $offset): FinancialYear
    {
        $start = $this->y + $offset;

        return FinancialYear::create(['company_id' => $this->company->id, 'label' => $start.'-'.substr((string) ($start + 1), -2),
            'start_date' => "{$start}-04-01", 'end_date' => ($start + 1).'-03-31']);
    }

    private function ledger(string $key): Ledger
    {
        return Ledger::where('system_key', $key)->firstOrFail();
    }

    private function entry(string $debit, string $credit, float $amount, string $date, float $stock = 0): void
    {
        $this->postJson('/api/v1/vouchers', [
            'financial_year_id' => $this->first->id, 'voucher_date' => $date, 'voucher_type' => 'journal',
            'lines' => [
                ['ledger_id' => $this->ledger($debit)->id, 'debit' => $amount, 'credit' => 0],
                ['ledger_id' => $this->ledger($credit)->id, 'debit' => 0, 'credit' => $amount],
            ],
        ])->assertCreated();

        if ($stock) {
            StockLedger::create(['company_id' => $this->company->id, 'item_id' => $this->item->id, 'godown_id' => $this->godown->id,
                'type' => $stock > 0 ? 'purchase' : 'sale', 'date' => $date, 'quantity' => $stock, 'rate' => 0, 'value' => 0]);
        }
    }

    private function report(string $name, FinancialYear $fy, ?string $from = null, ?string $to = null): TestResponse
    {
        $dates = $from ? "&date_from={$from}T18:30:00.000Z&date_to={$to}T18:29:59.999Z" : '';

        return $this->getJson("/api/v1/reports/{$name}?financial_year_id={$fy->id}{$dates}")->assertOk();
    }

    /** Closing balance of each system ledger that has one: debit positive, credit negative. */
    private function closing(TestResponse $report): array
    {
        $keys = Ledger::whereNotNull('system_key')->pluck('system_key', 'id');

        return collect($report->json('data'))->where('is_group', false)
            ->mapWithKeys(fn ($r) => [$keys[$r['account_id']] ?? $r['name'] => $r['closing_debit'] - $r['closing_credit']])
            ->filter()->sortKeys()->map(floatval(...))->all();
    }

    private function assertBalanceSheet(TestResponse $report, array $rows, float $profit, float $stock): void
    {
        ksort($rows);
        $this->assertEquals($rows, $this->closing($report));
        $this->assertEquals($profit, $report->json('summary.net_profit') * ($report->json('summary.is_profit') ? 1 : -1));
        $this->assertEquals($stock, $report->json('summary.closing_stock'));
        $this->assertEquals(0, $report->json('summary.difference'));
    }

    public function test_the_first_year_is_unchanged(): void
    {
        $this->assertBalanceSheet($this->report('balance-sheet', $this->first), ['cash' => 110000, 'capital_account' => -100000], 20000, 10000);

        $trial = $this->report('trial-balance', $this->first);
        $this->assertEquals(['capital_account' => -100000, 'cash' => 110000, 'purchase_account' => 60000, 'sales_account' => -70000], $this->closing($trial));
        $this->assertEquals(0, $trial->json('summary.difference'));
        $this->assertEquals(20000, $this->report('profit-and-loss', $this->first)->json('summary.net_profit_loss'));
    }

    public function test_the_second_year_opens_with_last_years_balances_and_profit(): void
    {
        $this->assertBalanceSheet($this->report('balance-sheet', $this->second),
            ['cash' => 140000, 'capital_account' => -100000, 'profit_and_loss' => -20000], 20000, 0);

        $trial = $this->report('trial-balance', $this->second);
        $this->assertEquals(['capital_account' => -100000, 'cash' => 140000, 'profit_and_loss' => -20000, 'sales_account' => -30000, 'stock' => 10000], $this->closing($trial));
        $this->assertEquals(0, $trial->json('summary.difference'));

        $profit = $this->report('profit-and-loss', $this->second)->json('summary');
        $this->assertEquals([30000, 0, 10000, 0, 20000], [$profit['total_income'], $profit['total_expense'], $profit['opening_stock'], $profit['closing_stock'], $profit['net_profit_loss']]);
    }

    public function test_custom_dates_count_earlier_entries(): void
    {
        // July of the first year: goods bought, nothing sold
        $dates = ["{$this->y}-06-30", "{$this->y}-07-31"];
        $this->assertBalanceSheet($this->report('balance-sheet', $this->first, ...$dates), ['cash' => 40000, 'capital_account' => -100000], 0, 60000);
        $trial = $this->report('trial-balance', $this->first, ...$dates);
        $this->assertEquals(['capital_account' => -100000, 'cash' => 40000, 'purchase_account' => 60000], $this->closing($trial));
        $this->assertEquals(0, $trial->json('summary.difference'));
        $this->assertEquals(0, $this->report('profit-and-loss', $this->first, ...$dates)->json('summary.net_profit_loss'));

        // Dates in the second year, while the header still shows the first
        $dates = [($this->y + 1).'-06-30', ($this->y + 1).'-07-31'];
        $this->assertBalanceSheet($this->report('balance-sheet', $this->first, ...$dates),
            ['cash' => 140000, 'capital_account' => -100000, 'profit_and_loss' => -20000], 20000, 0);
        $this->assertEquals(0, $this->report('trial-balance', $this->first, ...$dates)->json('summary.difference'));

        // Dates across both years
        $across = $this->report('trial-balance', $this->first, "{$this->y}-06-30", ($this->y + 1).'-07-31');
        $this->assertEquals(0, $across->json('summary.difference'));
        $this->assertBalanceSheet($this->report('balance-sheet', $this->first, "{$this->y}-06-30", ($this->y + 1).'-07-31'),
            ['cash' => 140000, 'capital_account' => -100000, 'profit_and_loss' => -20000], 20000, 0);
    }

    public function test_a_journal_moves_the_profit_to_capital(): void
    {
        $this->report('balance-sheet', $this->second);
        $ledger = $this->ledger('profit_and_loss')->id;
        $balance = fn () => $this->getJson("/api/v1/ledgers/{$ledger}/balance")->json('data');
        $this->travelTo(($this->y + 1).'-07-01');
        $this->assertEquals(['balance' => 20000, 'balance_type' => 'cr'], $balance());

        $this->entry('profit_and_loss', 'capital_account', 20000, ($this->y + 1).'-04-05');

        $this->assertBalanceSheet($this->report('balance-sheet', $this->second), ['cash' => 140000, 'capital_account' => -120000], 20000, 0);
        $this->assertEquals(0, $balance()['balance']);

        // The third year opens with only the second year's profit
        $this->assertBalanceSheet($this->report('balance-sheet', $this->year(2)),
            ['cash' => 140000, 'capital_account' => -120000, 'profit_and_loss' => -20000], 0, 0);
    }

    public function test_correcting_last_year_updates_this_year_and_every_statement_agrees(): void
    {
        $this->artisan('accounting:snapshot-closing-balances', ['financial_year_id' => $this->first->id]); // must not freeze it
        $this->entry('cash', 'sales_account', 5000, ($this->y + 1).'-03-30');

        $sheet = $this->report('balance-sheet', $this->second);
        $this->assertBalanceSheet($sheet, ['cash' => 145000, 'capital_account' => -100000, 'profit_and_loss' => -25000], 20000, 0);

        $trial = $this->report('trial-balance', $this->second);
        foreach ($trial->json('data') as $row) {
            if (! $row['is_group']) {
                $statement = $this->getJson("/api/v1/reports/ledger-transactions?ledger_id={$row['account_id']}&financial_year_id={$this->second->id}")->json();
                $this->assertEquals($row['opening_debit'] - $row['opening_credit'], $statement['ledger']['opening_debit'] - $statement['ledger']['opening_credit'], $row['name']);
                $this->assertEquals($row['closing_debit'] - $row['closing_credit'], $statement['closing_balance'], $row['name']);
            }
        }
    }

    public function test_a_loss_carries_forward_as_a_debit(): void
    {
        $this->entry('purchase_account', 'cash', 50000, "{$this->y}-09-10");

        $this->assertBalanceSheet($this->report('balance-sheet', $this->second),
            ['cash' => 90000, 'capital_account' => -100000, 'profit_and_loss' => 30000], 20000, 0);
    }

    public function test_an_income_ledgers_opening_balance_counts_once_in_its_own_year(): void
    {
        $this->ledger('sales_account')->update(['opening_balance' => 4000, 'opening_type' => 'cr']);
        $this->ledger('cash')->update(['opening_balance' => 104000]);

        $income = fn (...$a) => $this->report('profit-and-loss', ...$a)->json('summary.total_income');
        $this->assertEquals([74000, 30000, 70000], [$income($this->first), $income($this->second), $income($this->first, "{$this->y}-07-31", "{$this->y}-08-31")]);
        $this->assertBalanceSheet($this->report('balance-sheet', $this->second),
            ['cash' => 144000, 'capital_account' => -100000, 'profit_and_loss' => -24000], 20000, 0);
    }

    public function test_mismatched_opening_balances_still_show_as_a_difference(): void
    {
        $this->ledger('capital_account')->update(['opening_balance' => 90000]);

        foreach ([$this->first, $this->second] as $fy) {
            $this->assertEquals(10000, $this->report('balance-sheet', $fy)->json('summary.difference'));
            $this->assertEquals(10000, $this->report('trial-balance', $fy)->json('summary.difference'));
        }
    }

    /** Opening stock of a new item worth 5,000, typed in partway through a year. */
    private function openingStock(string $moment): string
    {
        $item = Item::factory()->create(['company_id' => $this->company->id, 'purchase_price' => 50])->id;
        $this->travelTo($moment);
        $this->postJson('/api/v1/stock-ledger/opening', ['item_id' => $item, 'godown_id' => $this->godown->id, 'quantity' => 100, 'rate' => 50])->assertCreated();

        return $item;
    }

    /** Opening stock, closing stock, profit, balance sheet difference, trial balance difference. */
    private function figures(FinancialYear $fy): array
    {
        $profit = $this->report('profit-and-loss', $fy)->json('summary');

        return [$profit['opening_stock'], $profit['closing_stock'], $profit['net_profit_loss'],
            $this->report('balance-sheet', $fy)->json('summary.difference'), $this->report('trial-balance', $fy)->json('summary.difference')];
    }

    public function test_opening_stock_is_not_profit_and_shows_as_a_difference_until_capital_includes_it(): void
    {
        $item = $this->openingStock("{$this->y}-12-15");

        $this->assertEquals([5000, 15000, 20000, 5000, 5000], $this->figures($this->first));
        $this->assertEquals([15000, 5000, 20000, 5000, 5000], $this->figures($this->second));
        $this->assertEquals(-20000, $this->closing($this->report('balance-sheet', $this->second))['profit_and_loss']);

        // A period before the day it was typed in already holds it
        $july = $this->report('profit-and-loss', $this->first, "{$this->y}-06-30", "{$this->y}-07-31")->json('summary');
        $this->assertEquals([65000, 65000, 0], [$july['opening_stock'], $july['closing_stock'], $july['net_profit_loss']]);

        $this->ledger('capital_account')->update(['opening_balance' => 105000]);
        $this->assertEquals([5000, 15000, 20000, 0, 0], $this->figures($this->first));
        $this->assertEquals([15000, 5000, 20000, 0, 0], $this->figures($this->second));

        // Selling half of it for 4,000 makes 1,500 profit, in the second year only
        $this->entry('cash', 'sales_account', 4000, ($this->y + 1).'-07-10');
        StockLedger::create(['company_id' => $this->company->id, 'item_id' => $item, 'godown_id' => $this->godown->id,
            'type' => 'sale', 'date' => ($this->y + 1).'-07-10', 'quantity' => -50, 'rate' => 80, 'value' => 4000]);
        $this->assertEquals([5000, 15000, 20000, 0, 0], $this->figures($this->first));
        $this->assertEquals([15000, 2500, 21500, 0, 0], $this->figures($this->second));
    }

    public function test_opening_stock_added_in_the_second_year_does_not_change_the_first(): void
    {
        $this->openingStock(($this->y + 1).'-03-31 20:30:00'); // 2 am on 1 April in India

        $this->assertEquals([0, 10000, 20000, 0, 0], $this->figures($this->first));
        $this->assertEquals([15000, 5000, 20000, 5000, 5000], $this->figures($this->second));
        $this->assertEquals(-20000, $this->closing($this->report('trial-balance', $this->second))['profit_and_loss']);
    }

    public function test_without_a_year_opening_stock_is_valued_like_closing_stock(): void
    {
        $item = $this->openingStock("{$this->y}-12-15");
        Item::whereKey($item)->update(['purchase_price' => 60]); // typed in at 50

        $summary = $this->getJson('/api/v1/reports/profit-and-loss')->assertOk()->json('summary');
        $this->assertEquals([6000, 6000, 40000], [$summary['opening_stock'], $summary['closing_stock'], $summary['net_profit_loss']]);
    }

    public function test_the_dashboard_does_not_count_opening_stock_as_profit(): void
    {
        $this->openingStock("{$this->y}-12-15");

        $today = $this->getJson("/api/v1/dashboard/stats?financial_year_id={$this->first->id}")->assertOk()->json('data');
        $this->assertEquals([15000, 15000, 0], [$today['opening_stock'], $today['closing_stock'], $today['pnl']]);
    }

    public function test_a_company_without_the_ledger_gets_it_when_needed(): void
    {
        Ledger::where('system_key', 'profit_and_loss')->forceDelete();
        $this->report('trial-balance', $this->first);
        $this->assertSame(0, Ledger::where('system_key', 'profit_and_loss')->count());

        $this->report('trial-balance', $this->second);
        $this->report('balance-sheet', $this->second);

        $ledger = $this->ledger('profit_and_loss');
        $this->assertSame('Reserves & Surplus', AccountingGroup::find($ledger->group_id)->name);
        $this->assertSame(1, Ledger::where('name', 'Profit & Loss A/c')->count());
    }

    public function test_a_customers_statement_opens_with_last_years_balance(): void
    {
        $this->customer->update(['opening_balance' => 50, 'balance_type' => 'dr']);
        $this->postJson('/api/v1/sales-invoices', ['party_id' => $this->customer->id, 'invoice_date' => "{$this->y}-10-10", 'lines' => [$this->line()]])->assertCreated();

        $statement = $this->getJson("/api/v1/reports/party-ledger?party_id={$this->customer->id}&financial_year_id={$this->second->id}")->json();
        $this->assertEquals([286, 286], [$statement['opening_balance'], $statement['closing_balance']]);
    }
}
