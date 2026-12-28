<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\ItemAlternateUnit;
use App\Models\Party;
use App\Models\PurchaseInvoice;
use App\Models\SalesInvoice;
use App\Models\StockLedger;
use App\Models\Voucher;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use PHPUnit\Framework\Attributes\DataProvider;

class SyncTest extends OfflineTestCase
{
    /** Follow the cursor to the end and return every record per table, plus the page count. */
    private function pullAll(array $params = []): array
    {
        $data = [];
        $pages = 0;

        do {
            $page = $this->getJson('/api/v1/sync/pull?'.http_build_query($params))->assertOk()->json();
            foreach ($page['data'] as $table => $records) {
                $data[$table] = [...($data[$table] ?? []), ...$records];
            }
            $syncedAt ??= $page['synced_at'];
            $this->assertSame($syncedAt, $page['synced_at']);
            $params['cursor'] = $page['next_cursor'];
            $this->assertLessThan(500, ++$pages);
        } while ($page['has_more']);

        return [$data, $pages, $syncedAt];
    }

    private function push(string $table, array $records)
    {
        return $this->postJson('/api/v1/sync/push', ['changes' => [compact('table', 'records')]])->assertOk();
    }

    public function test_pull_pages_through_every_record_exactly_once(): void
    {
        Item::factory()->count(24)->create(['company_id' => $this->company->id]);

        [$whole] = $this->pullAll();
        [$paged, $pages] = $this->pullAll(['limit' => 7]);

        $this->assertGreaterThan(5, $pages);
        $this->assertCount(25, $paged['items']);
        $this->assertSame(array_keys($whole), array_keys($paged));
        foreach ($whole as $table => $records) {
            $this->assertSame(array_column($records, 'id'), array_column($paged[$table], 'id'), $table);
        }
    }

    public function test_pull_does_not_stop_at_2000_records(): void
    {
        $row = Item::factory()->make(['company_id' => $this->company->id])->getAttributes();
        foreach (array_chunk(range(1, 2100), 500) as $chunk) {
            Item::insert(array_map(fn ($n) => [
                ...$row, 'id' => (string) Str::uuid(), 'sku' => "S{$n}", 'created_at' => now(), 'updated_at' => now(),
            ], $chunk));
        }

        [$data] = $this->pullAll();

        $this->assertCount(2101, array_unique(array_column($data['items'], 'id')));
    }

    public function test_record_changed_while_paging_arrives_in_the_next_pull(): void
    {
        $this->travel(-1)->hours();
        Item::factory()->count(5)->create(['company_id' => $this->company->id]);
        $this->travelBack();

        $first = $this->getJson('/api/v1/sync/pull?limit=3')->json();
        $changed = Item::orderBy('id')->first();
        $changed->update(['name' => 'Renamed']);

        [$data] = $this->pullAll(['last_synced_at' => $first['synced_at']]);

        $this->assertContains('Renamed', array_column($data['items'] ?? [], 'name'));
    }

    public function test_later_pull_returns_only_changes_including_deletions(): void
    {
        $this->travel(-1)->hours();
        $deleted = Item::factory()->create(['company_id' => $this->company->id]);
        Item::factory()->create(['company_id' => $this->company->id]);
        $this->travelBack();
        $this->travel(2)->minutes(); // past the overlap that is always re-sent

        [, , $syncedAt] = $this->pullAll();
        $this->travel(5)->minutes();
        $deleted->delete();

        [$data] = $this->pullAll(['last_synced_at' => $syncedAt]);

        $this->assertSame([$deleted->id], array_column($data['items'], 'id'));
        $this->assertNotNull($data['items'][0]['deleted_at']);
        $this->assertArrayNotHasKey('ledgers', $data);
    }

    public function test_pull_includes_stock_balances_and_alternate_units(): void
    {
        ItemAlternateUnit::create(['item_id' => $this->item->id, 'unit' => 'BOX', 'conversion_factor' => 10]);
        $this->postJson('/api/v1/purchase-invoices', [
            'party_id' => $this->vendor->id, 'invoice_date' => now()->toISOString(),
            'lines' => [$this->line(['quantity' => 3, 'unit' => 'BOX', 'conversion_factor' => 10])],
        ])->assertCreated();

        [$data, , $syncedAt] = $this->pullAll();
        $this->assertSame('BOX', $data['item_alternate_units'][0]['unit']);
        $this->assertCount(1, $data['stock_balances']);
        $this->assertEquals(30, $data['stock_balances'][0]['quantity']);

        $this->travel(5)->minutes();
        $this->postJson('/api/v1/sales-invoices', [
            'party_id' => $this->customer->id, 'invoice_date' => now()->toISOString(),
            'lines' => [$this->line(['quantity' => 4])],
        ])->assertCreated();

        [$later] = $this->pullAll(['last_synced_at' => $syncedAt]);
        $this->assertEquals(26, $later['stock_balances'][0]['quantity']);
        $this->assertSame($data['stock_balances'][0]['id'], $later['stock_balances'][0]['id']);
    }

    public function test_pull_never_returns_another_companys_data(): void
    {
        Sanctum::actingAs($this->otherUser);

        [$data] = $this->pullAll(['limit' => 5]);

        $this->assertArrayNotHasKey('items', $data);
        $this->assertArrayNotHasKey('stock_balances', $data);
        $this->assertSame([$this->otherUser->company_id], array_values(array_unique(array_column($data['ledgers'], 'company_id'))));
    }

    public function test_bad_cursor_is_rejected(): void
    {
        $this->getJson('/api/v1/sync/pull?cursor=nonsense')->assertUnprocessable();
    }

    public function test_push_keeps_the_clients_id_and_can_be_repeated(): void
    {
        $party = ['id' => (string) Str::uuid(), 'name' => 'Offline Customer', 'type' => 'customer'];

        $this->push('parties', [$party])->assertJson(['synced_count' => 1, 'failed' => []]);
        $this->push('parties', [['name' => 'Renamed Offline'] + $party])->assertJson(['synced_count' => 1, 'failed' => []]);

        $saved = Party::where('name', 'Renamed Offline')->sole();
        $this->assertSame($party['id'], $saved->id);
        $this->assertNotNull($saved->debtor_ledger_id);
        $this->assertSame(0, Party::where('name', 'Offline Customer')->count());
    }

    public static function postedDocuments(): array
    {
        return [['sales_invoices'], ['sales_invoice_lines'], ['purchase_invoices'], ['purchase_invoice_lines'], ['vouchers'], ['voucher_lines'], ['payment_receipts']];
    }

    #[DataProvider('postedDocuments')]
    public function test_push_refuses_documents_that_need_posting(string $table): void
    {
        $id = (string) Str::uuid();

        $response = $this->push($table, [['id' => $id, 'invoice_number' => 'X-1', 'grand_total' => 500]]);

        $response->assertJsonPath('synced_count', 0)->assertJsonPath('failed.0.id', $id);
        $this->assertStringContainsString('POST /', $response->json('failed.0.error'));
        $this->assertSame(0, SalesInvoice::count() + PurchaseInvoice::count() + Voucher::count() + StockLedger::count());
    }

    public function test_push_reports_unknown_tables(): void
    {
        $this->push('nonsense', [['id' => (string) Str::uuid()]])->assertJsonPath('failed.0.table', 'nonsense');
    }

    public function test_push_cannot_touch_another_companys_record(): void
    {
        Sanctum::actingAs($this->otherUser);

        $this->push('items', [['id' => $this->item->id, 'name' => 'Hijacked']])->assertJsonPath('synced_count', 0);

        $this->assertNotSame('Hijacked', Item::withoutGlobalScopes()->find($this->item->id)->name);
    }
}
